import crypto from "node:crypto";
import path from "node:path";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { EvaluatorAccount, SessionPayload, UserRole } from "@/lib/types";
import { createJsonStore } from "@/lib/atomic-fs";
import {
  hashSecret,
  signToken,
  timingSafeEqualStrings,
  verifySecret,
  verifyToken,
} from "@/lib/security/crypto";
import { assertSameOrigin } from "@/lib/security/validate";

export const SESSION_COOKIE = "hackeval_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 8;

const DATA_DIR = path.join(process.cwd(), "data");
const AUTH_PATH = path.join(DATA_DIR, "auth.json");

export interface StoredEvaluator extends EvaluatorAccount {
  passcodeHash: string;
  tokenVersion: number;
}

interface AuthStore {
  sessionSecret: string;
  adminInitialized: boolean;
  adminName: string;
  adminPasswordHash: string;
  adminTokenVersion: number;
  evaluators: StoredEvaluator[];
  teamPasscodes: Record<string, { hash: string; version: number }>;
}

function createInitialAuthStore(): AuthStore {
  return {
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    adminInitialized: false,
    adminName: "Super Admin",
    adminPasswordHash: "",
    adminTokenVersion: 1,
    evaluators: [],
    teamPasscodes: {},
  };
}

function normalizeAuthStore(raw: unknown): AuthStore {
  const parsed = (
    typeof raw === "object" && raw !== null ? raw : {}
  ) as Partial<AuthStore>;
  return {
    sessionSecret:
      typeof parsed.sessionSecret === "string" && parsed.sessionSecret.length >= 32
        ? parsed.sessionSecret
        : crypto.randomBytes(32).toString("hex"),
    adminInitialized: Boolean(parsed.adminInitialized),
    adminName:
      typeof parsed.adminName === "string" && parsed.adminName
        ? parsed.adminName
        : "Super Admin",
    adminPasswordHash:
      typeof parsed.adminPasswordHash === "string" ? parsed.adminPasswordHash : "",
    adminTokenVersion:
      typeof parsed.adminTokenVersion === "number" ? parsed.adminTokenVersion : 1,
    evaluators: Array.isArray(parsed.evaluators) ? parsed.evaluators : [],
    teamPasscodes:
      parsed.teamPasscodes && typeof parsed.teamPasscodes === "object"
        ? parsed.teamPasscodes
        : {},
  };
}

const authJsonStore = createJsonStore<AuthStore>(
  AUTH_PATH,
  createInitialAuthStore,
  normalizeAuthStore
);

function getEffectiveSessionSecret(store: AuthStore): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : store.sessionSecret;
}

export async function readAuthStore(): Promise<AuthStore> {
  return authJsonStore.read();
}

async function mutateAuthStore<T>(
  mutator: (store: AuthStore) => Promise<T> | T
): Promise<T> {
  return authJsonStore.mutate(mutator);
}

export function toPublicEvaluator(ev: StoredEvaluator): EvaluatorAccount {
  return {
    id: ev.id,
    name: ev.name,
    email: ev.email,
    department: ev.department,
    specialty: ev.specialty,
    active: ev.active,
    createdAt: ev.createdAt,
    updatedAt: ev.updatedAt,
    lastLoginAt: ev.lastLoginAt,
  };
}

export async function isAdminSetupRequired(): Promise<boolean> {
  if (process.env.ADMIN_PASSWORD?.trim()) return false;
  const store = await readAuthStore();
  return !store.adminInitialized || !store.adminPasswordHash;
}

export async function setupInitialAdmin(params: {
  name: string;
  password: string;
}): Promise<
  | { ok: true; adminName: string; tokenVersion: number }
  | { ok: false; error: string; status: number }
> {
  if (process.env.ADMIN_PASSWORD?.trim()) {
    return {
      ok: false,
      error: "Admin password is already managed by server environment",
      status: 403,
    };
  }
  if (params.password.length < 8) {
    return {
      ok: false,
      error: "Admin password must be at least 8 characters long",
      status: 400,
    };
  }

  return mutateAuthStore((store) => {
    if (store.adminInitialized && store.adminPasswordHash) {
      return {
        ok: false as const,
        error: "Admin account is already initialized",
        status: 403,
      };
    }
    store.adminInitialized = true;
    store.adminName = params.name.trim() || "Super Admin";
    store.adminPasswordHash = hashSecret(params.password);
    store.adminTokenVersion = (store.adminTokenVersion || 0) + 1;
    return {
      ok: true as const,
      adminName: store.adminName,
      tokenVersion: store.adminTokenVersion,
    };
  });
}

export async function verifyAdminLogin(password: string): Promise<{
  ok: boolean;
  session?: SessionPayload;
  error?: string;
}> {
  const store = await readAuthStore();
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  const valid = envPass
    ? timingSafeEqualStrings(password, envPass)
    : store.adminInitialized &&
      Boolean(store.adminPasswordHash) &&
      verifySecret(password, store.adminPasswordHash);

  if (!valid) {
    return { ok: false, error: "Invalid admin credentials" };
  }

  const now = Date.now();
  return {
    ok: true,
    session: {
      sub: "admin",
      role: "admin",
      name: store.adminName || "Super Admin",
      tokenVersion: store.adminTokenVersion || 1,
      iat: now,
      exp: now + SESSION_TTL_MS,
    },
  };
}

export async function verifyEvaluatorLogin(
  identifier: string,
  passcode: string
): Promise<{
  ok: boolean;
  evaluator?: EvaluatorAccount;
  session?: SessionPayload;
  error?: string;
}> {
  const needle = identifier.trim().toLowerCase();
  if (!needle || !passcode) {
    return { ok: false, error: "Evaluator ID/Email and passcode are required" };
  }

  return mutateAuthStore((store) => {
    const idx = store.evaluators.findIndex(
      (ev) =>
        ev.id.toLowerCase() === needle || ev.email.toLowerCase() === needle
    );
    if (idx === -1) {
      return { ok: false, error: "Invalid evaluator credentials" };
    }
    const ev = store.evaluators[idx];
    if (!ev.active) {
      return { ok: false, error: "Evaluator account is deactivated by Admin" };
    }
    if (!verifySecret(passcode, ev.passcodeHash)) {
      return { ok: false, error: "Invalid evaluator credentials" };
    }

    const nowIso = new Date().toISOString();
    ev.lastLoginAt = nowIso;
    ev.updatedAt = nowIso;
    store.evaluators[idx] = ev;

    const now = Date.now();
    return {
      ok: true,
      evaluator: toPublicEvaluator(ev),
      session: {
        sub: ev.id,
        role: "evaluator",
        name: ev.name,
        tokenVersion: ev.tokenVersion,
        iat: now,
        exp: now + SESSION_TTL_MS,
      },
    };
  });
}

export async function listPublicEvaluators(): Promise<EvaluatorAccount[]> {
  const store = await readAuthStore();
  return store.evaluators.map(toPublicEvaluator);
}

export async function getPublicEvaluatorById(
  evaluatorId: string
): Promise<EvaluatorAccount | null> {
  const store = await readAuthStore();
  const ev = store.evaluators.find((e) => e.id === evaluatorId);
  return ev ? toPublicEvaluator(ev) : null;
}

export async function createEvaluatorAccount(params: {
  id: string;
  name: string;
  email: string;
  department: string;
  specialty: string;
  passcode: string;
}): Promise<
  { ok: true; evaluator: EvaluatorAccount } | { ok: false; error: string; status: number }
> {
  if (params.passcode.length < 6) {
    return {
      ok: false,
      error: "Evaluator passcode must be at least 6 characters",
      status: 400,
    };
  }

  return mutateAuthStore((store) => {
    const exists = store.evaluators.some(
      (e) =>
        e.id.toLowerCase() === params.id.toLowerCase() ||
        e.email.toLowerCase() === params.email.toLowerCase()
    );
    if (exists) {
      return {
        ok: false as const,
        error: "An evaluator with that ID or email already exists",
        status: 409,
      };
    }

    const now = new Date().toISOString();
    const record: StoredEvaluator = {
      id: params.id,
      name: params.name,
      email: params.email,
      department: params.department,
      specialty: params.specialty,
      active: true,
      passcodeHash: hashSecret(params.passcode),
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    store.evaluators.push(record);
    return { ok: true as const, evaluator: toPublicEvaluator(record) };
  });
}

export async function updateEvaluatorAccount(params: {
  id: string;
  active?: boolean;
  name?: string;
  department?: string;
  specialty?: string;
  newPasscode?: string;
}): Promise<
  { ok: true; evaluator: EvaluatorAccount } | { ok: false; error: string; status: number }
> {
  return mutateAuthStore((store) => {
    const idx = store.evaluators.findIndex((e) => e.id === params.id);
    if (idx === -1) {
      return { ok: false as const, error: "Evaluator not found", status: 404 };
    }
    const cur = store.evaluators[idx];
    let tokenVersion = cur.tokenVersion;
    let passcodeHash = cur.passcodeHash;

    if (params.newPasscode !== undefined && params.newPasscode.length > 0) {
      if (params.newPasscode.length < 6) {
        return {
          ok: false as const,
          error: "New passcode must be at least 6 characters",
          status: 400,
        };
      }
      passcodeHash = hashSecret(params.newPasscode);
      tokenVersion += 1;
    }

    if (params.active === false && cur.active) {
      tokenVersion += 1;
    }

    const updated: StoredEvaluator = {
      ...cur,
      name: params.name !== undefined ? params.name : cur.name,
      department:
        params.department !== undefined ? params.department : cur.department,
      specialty:
        params.specialty !== undefined ? params.specialty : cur.specialty,
      active: params.active !== undefined ? params.active : cur.active,
      passcodeHash,
      tokenVersion,
      updatedAt: new Date().toISOString(),
    };
    store.evaluators[idx] = updated;
    return { ok: true as const, evaluator: toPublicEvaluator(updated) };
  });
}

export async function deleteEvaluatorAccount(id: string): Promise<boolean> {
  return mutateAuthStore((store) => {
    const before = store.evaluators.length;
    store.evaluators = store.evaluators.filter((e) => e.id !== id);
    return store.evaluators.length < before;
  });
}

export async function registerOrVerifyTeamPasscode(params: {
  teamId: string;
  passcode: string;
  isExistingTeam: boolean;
  isAdminOverride?: boolean;
}): Promise<{ ok: boolean; error?: string; version?: number }> {
  return mutateAuthStore((store) => {
    const existing = store.teamPasscodes[params.teamId];

    if (!params.isExistingTeam && !existing) {
      if (params.passcode.length < 6) {
        return {
          ok: false,
          error: "Team Access Passcode must be at least 6 characters",
        };
      }
      store.teamPasscodes[params.teamId] = {
        hash: hashSecret(params.passcode),
        version: 1,
      };
      return { ok: true, version: 1 };
    }

    if (params.isAdminOverride) {
      const nextVer = (existing?.version ?? 0) + 1;
      if (params.passcode.length >= 6) {
        store.teamPasscodes[params.teamId] = {
          hash: hashSecret(params.passcode),
          version: nextVer,
        };
      }
      return { ok: true, version: store.teamPasscodes[params.teamId]?.version ?? 1 };
    }

    if (!existing) {
      if (params.passcode.length < 6) {
        return { ok: false, error: "Valid Team Access Passcode required" };
      }
      store.teamPasscodes[params.teamId] = {
        hash: hashSecret(params.passcode),
        version: 1,
      };
      return { ok: true, version: 1 };
    }

    if (!verifySecret(params.passcode, existing.hash)) {
      return {
        ok: false,
        error: "Incorrect Team Access Passcode for existing Team_ID",
      };
    }

    return { ok: true, version: existing.version };
  });
}

export async function verifyTeamPasscodeOnly(
  teamId: string,
  passcode: string
): Promise<{ ok: boolean; version?: number }> {
  const store = await readAuthStore();
  const existing = store.teamPasscodes[teamId];
  if (!existing) return { ok: false };
  if (!verifySecret(passcode, existing.hash)) return { ok: false };
  return { ok: true, version: existing.version };
}

export async function clearTeamPasscodesForReset(): Promise<void> {
  await mutateAuthStore((store) => {
    store.teamPasscodes = {};
  });
}

export async function createStudentSessionPayload(
  teamId: string,
  teamName: string,
  version: number
): Promise<SessionPayload> {
  const now = Date.now();
  return {
    sub: teamId,
    role: "student",
    name: teamName || teamId,
    tokenVersion: version,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
}

export async function issueSessionCookie(
  res: NextResponse,
  req: Request,
  payload: SessionPayload
): Promise<void> {
  const store = await readAuthStore();
  const secret = getEffectiveSessionSecret(store);
  const token = signToken(payload, secret);
  const proto =
    req.headers.get("x-forwarded-proto") ??
    new URL(req.url).protocol.replace(":", "");
  const isHttps = proto === "https";

  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(res: NextResponse, req: Request): void {
  const proto =
    req.headers.get("x-forwarded-proto") ??
    new URL(req.url).protocol.replace(":", "");
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: proto === "https",
    path: "/",
    maxAge: 0,
  });
}

async function validateSessionToken(rawToken: string | undefined): Promise<SessionPayload | null> {
  if (!rawToken) return null;
  const store = await readAuthStore();
  const payload = verifyToken<SessionPayload>(
    rawToken,
    getEffectiveSessionSecret(store)
  );
  if (!payload) return null;

  if (payload.role === "admin") {
    if (payload.sub !== "admin") return null;
    if (payload.tokenVersion !== (store.adminTokenVersion || 1)) return null;
    return payload;
  }

  if (payload.role === "evaluator") {
    const ev = store.evaluators.find((e) => e.id === payload.sub);
    if (!ev || !ev.active) return null;
    if (payload.tokenVersion !== ev.tokenVersion) return null;
    return payload;
  }

  if (payload.role === "student") {
    const rec = store.teamPasscodes[payload.sub];
    if (!rec || rec.version !== payload.tokenVersion) return null;
    return payload;
  }

  return null;
}

/**
 * Reads and verifies the current session cookie inside Next.js Server Components or API routes.
 */
export async function getServerSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return validateSessionToken(token);
}

/**
 * Enforces CSRF origin check + role-based session auth on API routes.
 */
export async function requireApiAuth(
  req: Request,
  allowedRoles: UserRole[]
): Promise<
  | { ok: true; session: SessionPayload }
  | { ok: false; response: NextResponse }
> {
  if (req.method !== "GET" && req.method !== "HEAD" && !assertSameOrigin(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Cross-origin request blocked (CSRF policy)" },
        { status: 403 }
      ),
    };
  }

  const session = await getServerSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Authentication required" },
        { status: 401 }
      ),
    };
  }

  if (!allowedRoles.includes(session.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Forbidden: insufficient role permissions" },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session };
}
