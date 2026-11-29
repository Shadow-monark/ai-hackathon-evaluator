import crypto from "node:crypto";
import path from "node:path";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type {
  EvaluatorAccount,
  OtpChannel,
  SessionPayload,
  UserRole,
} from "@/lib/types";
import { createJsonStore, resolveDataDir } from "@/lib/atomic-fs";
import {
  hashSecret,
  signToken,
  timingSafeEqualStrings,
  verifySecret,
  verifyToken,
} from "@/lib/security/crypto";
import {
  assertSameOrigin,
  isValidEmail,
  isValidPhoneNumber,
  normalizePhoneNumber,
} from "@/lib/security/validate";

export const SESSION_COOKIE = "hackeval_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 8;
const OTP_TTL_MS = 1000 * 60 * 5;
const MAX_OTP_ATTEMPTS = 5;

const DATA_DIR = resolveDataDir();
const AUTH_PATH = path.join(DATA_DIR, "auth.json");

interface StoredEvaluator extends EvaluatorAccount {
  passcodeHash: string;
  tokenVersion: number;
}

interface StoredStudent {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

interface StoredOtpChallenge {
  id: string;
  role: UserRole;
  subjectId: string;
  subjectName: string;
  channel: OtpChannel;
  destination: string;
  otpHash: string;
  tokenVersion: number;
  attempts: number;
  createdAt: number;
  expiresAt: number;
}

interface AuthStore {
  sessionSecret: string;
  adminInitialized: boolean;
  adminName: string;
  adminEmail: string;
  adminPhone: string;
  adminPasswordHash: string;
  adminTokenVersion: number;
  evaluators: StoredEvaluator[];
  students: StoredStudent[];
  otpChallenges: Record<string, StoredOtpChallenge>;
  teamPasscodes: Record<string, { hash: string; version: number }>;
}

function createInitialAuthStore(): AuthStore {
  return {
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    adminInitialized: false,
    adminName: "Super Admin",
    adminEmail: "",
    adminPhone: "",
    adminPasswordHash: "",
    adminTokenVersion: 1,
    evaluators: [],
    students: [],
    otpChallenges: {},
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
    adminEmail: typeof parsed.adminEmail === "string" ? parsed.adminEmail : "",
    adminPhone: typeof parsed.adminPhone === "string" ? parsed.adminPhone : "",
    adminPasswordHash:
      typeof parsed.adminPasswordHash === "string" ? parsed.adminPasswordHash : "",
    adminTokenVersion:
      typeof parsed.adminTokenVersion === "number" ? parsed.adminTokenVersion : 1,
    evaluators: Array.isArray(parsed.evaluators) ? parsed.evaluators : [],
    students: Array.isArray(parsed.students) ? parsed.students : [],
    otpChallenges:
      parsed.otpChallenges && typeof parsed.otpChallenges === "object"
        ? parsed.otpChallenges
        : {},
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

function pruneExpiredOtps(store: AuthStore, now: number): void {
  for (const [id, ch] of Object.entries(store.otpChallenges)) {
    if (!ch || ch.expiresAt <= now) {
      delete store.otpChallenges[id];
    }
  }
}

function toPublicEvaluator(ev: StoredEvaluator): EvaluatorAccount {
  return {
    id: ev.id,
    name: ev.name,
    email: ev.email,
    phone: ev.phone ?? "",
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
  const store = await authJsonStore.read();
  return !store.adminInitialized || !store.adminPasswordHash;
}

export async function setupInitialAdmin(params: {
  name: string;
  email: string;
  phone: string;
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
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPhone = normalizePhoneNumber(params.phone);
  if (!cleanEmail && !cleanPhone) {
    return {
      ok: false,
      error: "At least one Admin Gmail/Email or Phone Number is required for OTP verification",
      status: 400,
    };
  }
  if (cleanEmail && !isValidEmail(cleanEmail)) {
    return { ok: false, error: "Invalid Admin Email format", status: 400 };
  }
  if (cleanPhone && !isValidPhoneNumber(cleanPhone)) {
    return {
      ok: false,
      error: "Invalid Phone Number (use digits with country code, e.g. +919876543210)",
      status: 400,
    };
  }
  if (params.password.length < 8) {
    return {
      ok: false,
      error: "Admin password must be at least 8 characters long",
      status: 400,
    };
  }

  return authJsonStore.mutate((store) => {
    if (store.adminInitialized && store.adminPasswordHash) {
      return {
        ok: false as const,
        error: "Admin account is already initialized",
        status: 403,
      };
    }
    store.adminInitialized = true;
    store.adminName = params.name.trim() || "Super Admin";
    store.adminEmail = cleanEmail;
    store.adminPhone = cleanPhone;
    store.adminPasswordHash = hashSecret(params.password);
    store.adminTokenVersion = (store.adminTokenVersion || 0) + 1;
    return {
      ok: true as const,
      adminName: store.adminName,
      tokenVersion: store.adminTokenVersion,
    };
  });
}

function createOtpChallengeInStore(
  store: AuthStore,
  params: {
    role: UserRole;
    subjectId: string;
    subjectName: string;
    channel: OtpChannel;
    destination: string;
    tokenVersion: number;
  }
): { challengeId: string; code: string } {
  const now = Date.now();
  pruneExpiredOtps(store, now);
  for (const [id, existing] of Object.entries(store.otpChallenges)) {
    if (
      existing.role === params.role &&
      existing.subjectId === params.subjectId
    ) {
      delete store.otpChallenges[id];
    }
  }
  const challengeId = crypto.randomUUID();
  const code = String(crypto.randomInt(100000, 1000000));
  store.otpChallenges[challengeId] = {
    id: challengeId,
    role: params.role,
    subjectId: params.subjectId,
    subjectName: params.subjectName,
    channel: params.channel,
    destination: params.destination,
    otpHash: hashSecret(code),
    tokenVersion: params.tokenVersion,
    attempts: 0,
    createdAt: now,
    expiresAt: now + OTP_TTL_MS,
  };
  return { challengeId, code };
}

export async function prepareAdminOtpChallenge(params: {
  password: string;
  channel: OtpChannel;
}): Promise<
  | {
      ok: true;
      challengeId: string;
      code: string;
      channel: OtpChannel;
      destination: string;
      subjectName: string;
    }
  | { ok: false; error: string; status: number }
> {
  return authJsonStore.mutate((store) => {
    const envPass = process.env.ADMIN_PASSWORD?.trim();
    const valid = envPass
      ? timingSafeEqualStrings(params.password, envPass)
      : store.adminInitialized &&
        Boolean(store.adminPasswordHash) &&
        verifySecret(params.password, store.adminPasswordHash);

    if (!valid) {
      return { ok: false as const, error: "Invalid admin credentials", status: 401 };
    }

    const regEmail = (process.env.ADMIN_EMAIL?.trim() || store.adminEmail).toLowerCase();
    const regPhone = normalizePhoneNumber(
      process.env.ADMIN_PHONE?.trim() || store.adminPhone
    );

    const destination =
      params.channel === "email" ? regEmail : regPhone;

    if (!destination) {
      return {
        ok: false as const,
        error: `Admin ${params.channel === "email" ? "Gmail/Email" : "Phone Number"} is not registered. Choose the registered channel.`,
        status: 400,
      };
    }

    const { challengeId, code } = createOtpChallengeInStore(store, {
      role: "admin",
      subjectId: "admin",
      subjectName: store.adminName || "Super Admin",
      channel: params.channel,
      destination,
      tokenVersion: store.adminTokenVersion || 1,
    });

    return {
      ok: true as const,
      challengeId,
      code,
      channel: params.channel,
      destination,
      subjectName: store.adminName || "Super Admin",
    };
  });
}

export async function prepareEvaluatorOtpChallenge(params: {
  identifier: string;
  passcode: string;
  channel: OtpChannel;
}): Promise<
  | {
      ok: true;
      challengeId: string;
      code: string;
      channel: OtpChannel;
      destination: string;
      subjectId: string;
      subjectName: string;
    }
  | { ok: false; error: string; status: number }
> {
  const rawNeedle = params.identifier.trim();
  const needle = rawNeedle.toLowerCase();
  const phoneNeedle = normalizePhoneNumber(rawNeedle);

  if (!needle || !params.passcode) {
    return {
      ok: false,
      error: "Evaluator ID/Email/Phone and passcode are required",
      status: 400,
    };
  }

  return authJsonStore.mutate((store) => {
    const ev = store.evaluators.find(
      (e) =>
        e.id.toLowerCase() === needle ||
        e.email.toLowerCase() === needle ||
        (e.phone && normalizePhoneNumber(e.phone) === phoneNeedle)
    );
    if (!ev || !verifySecret(params.passcode, ev.passcodeHash)) {
      return { ok: false as const, error: "Invalid evaluator credentials", status: 401 };
    }
    if (!ev.active) {
      return {
        ok: false as const,
        error: "Evaluator account is deactivated by Admin",
        status: 403,
      };
    }

    const destination =
      params.channel === "email"
        ? ev.email.toLowerCase()
        : normalizePhoneNumber(ev.phone);
    if (!destination) {
      return {
        ok: false as const,
        error: `No ${params.channel === "email" ? "Email" : "Phone Number"} registered on this evaluator profile`,
        status: 400,
      };
    }

    const { challengeId, code } = createOtpChallengeInStore(store, {
      role: "evaluator",
      subjectId: ev.id,
      subjectName: ev.name,
      channel: params.channel,
      destination,
      tokenVersion: ev.tokenVersion,
    });

    return {
      ok: true as const,
      challengeId,
      code,
      channel: params.channel,
      destination,
      subjectId: ev.id,
      subjectName: ev.name,
    };
  });
}

export async function prepareStudentOtpChallenge(params: {
  name: string;
  channel: OtpChannel;
  contact: string;
}): Promise<
  | {
      ok: true;
      challengeId: string;
      code: string;
      channel: OtpChannel;
      destination: string;
      subjectId: string;
      subjectName: string;
    }
  | { ok: false; error: string; status: number }
> {
  const destination =
    params.channel === "email"
      ? params.contact.trim().toLowerCase()
      : normalizePhoneNumber(params.contact);

  if (params.channel === "email" && !isValidEmail(destination)) {
    return { ok: false, error: "Enter a valid Gmail or email address", status: 422 };
  }
  if (params.channel === "phone" && !isValidPhoneNumber(destination)) {
    return {
      ok: false,
      error: "Enter a valid mobile number with country code (e.g. +919876543210)",
      status: 422,
    };
  }

  return authJsonStore.mutate((store) => {
    const cleanName = params.name.trim() || destination;
    const subjectId = `stu:${destination}`;
    const { challengeId, code } = createOtpChallengeInStore(store, {
      role: "student",
      subjectId,
      subjectName: cleanName,
      channel: params.channel,
      destination,
      tokenVersion: 1,
    });

    return {
      ok: true as const,
      challengeId,
      code,
      channel: params.channel,
      destination,
      subjectId,
      subjectName: cleanName,
    };
  });
}

export async function discardOtpChallenge(challengeId: string): Promise<void> {
  await authJsonStore.mutate((store) => {
    delete store.otpChallenges[challengeId];
  });
}

export async function registerStudentAccount(params: {
  name: string;
  contact: string;
  password: string;
}): Promise<
  | { ok: true; session: SessionPayload }
  | { ok: false; error: string; status: number }
> {
  const cleanName = params.name.trim();
  const rawContact = params.contact.trim();
  const isEmailInput = rawContact.includes("@");
  const email = isEmailInput ? rawContact.toLowerCase() : "";
  const phone = isEmailInput ? "" : normalizePhoneNumber(rawContact);

  if (!cleanName || cleanName.length < 2) {
    return { ok: false, error: "Full name must be at least 2 characters", status: 400 };
  }
  if (isEmailInput && !isValidEmail(email)) {
    return { ok: false, error: "Enter a valid Gmail or email address", status: 422 };
  }
  if (!isEmailInput && !isValidPhoneNumber(phone)) {
    return {
      ok: false,
      error: "Enter a valid Gmail or mobile number with country code (e.g. +919876543210)",
      status: 422,
    };
  }
  if (params.password.length < 6) {
    return {
      ok: false,
      error: "Password must be at least 6 characters",
      status: 400,
    };
  }

  const verifiedContact = email || phone;
  const studentId = `stu:${verifiedContact}`;

  return authJsonStore.mutate((store) => {
    const duplicate = store.students.some(
      (s) =>
        (email && s.email === email) ||
        (phone && s.phone && normalizePhoneNumber(s.phone) === phone)
    );
    if (duplicate) {
      return {
        ok: false as const,
        error: "Account already exists for this Email/Phone. Please use Sign In instead.",
        status: 409,
      };
    }

    const nowIso = new Date().toISOString();
    const record: StoredStudent = {
      id: studentId,
      name: cleanName,
      email,
      phone,
      passwordHash: hashSecret(params.password),
      tokenVersion: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso,
    };
    store.students.push(record);

    const nowMs = Date.now();
    return {
      ok: true as const,
      session: {
        sub: record.id,
        role: "student" as const,
        name: record.name,
        verifiedContact,
        tokenVersion: record.tokenVersion,
        iat: nowMs,
        exp: nowMs + SESSION_TTL_MS,
      },
    };
  });
}

export async function authenticateStudentPassword(params: {
  contact: string;
  password: string;
}): Promise<
  | { ok: true; session: SessionPayload }
  | { ok: false; error: string; status: number }
> {
  const raw = params.contact.trim();
  const lower = raw.toLowerCase();
  const phoneNorm = normalizePhoneNumber(raw);

  if (!raw || !params.password) {
    return {
      ok: false,
      error: "Email or Mobile Number and Password are required",
      status: 400,
    };
  }

  return authJsonStore.mutate((store) => {
    const stu = store.students.find(
      (s) =>
        (s.email && s.email === lower) ||
        (s.phone && normalizePhoneNumber(s.phone) === phoneNorm)
    );
    if (!stu || !verifySecret(params.password, stu.passwordHash)) {
      return {
        ok: false as const,
        error: "Invalid Email/Phone or Password (first-time users: please Sign Up first)",
        status: 401,
      };
    }
    const nowIso = new Date().toISOString();
    stu.lastLoginAt = nowIso;
    stu.updatedAt = nowIso;
    const nowMs = Date.now();
    return {
      ok: true as const,
      session: {
        sub: stu.id,
        role: "student" as const,
        name: stu.name,
        verifiedContact: stu.email || stu.phone,
        tokenVersion: stu.tokenVersion,
        iat: nowMs,
        exp: nowMs + SESSION_TTL_MS,
      },
    };
  });
}

export async function verifyOtpChallenge(params: {
  challengeId: string;
  code: string;
  expectedRole?: UserRole;
}): Promise<
  | {
      ok: true;
      session: SessionPayload;
      evaluator?: EvaluatorAccount;
    }
  | { ok: false; error: string; status: number }
> {
  const id = params.challengeId.trim();
  const cleanCode = params.code.trim();
  if (!id || !/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: "Enter a valid 6-digit OTP code", status: 400 };
  }

  return authJsonStore.mutate((store) => {
    const now = Date.now();
    const ch = store.otpChallenges[id];
    if (!ch || ch.expiresAt <= now) {
      delete store.otpChallenges[id];
      return {
        ok: false as const,
        error: "OTP expired or invalid. Please request a new code.",
        status: 401,
      };
    }

    if (params.expectedRole && ch.role !== params.expectedRole) {
      return {
        ok: false as const,
        error: "OTP portal mismatch forbidden",
        status: 403,
      };
    }

    ch.attempts += 1;
    if (ch.attempts > MAX_OTP_ATTEMPTS) {
      delete store.otpChallenges[id];
      return {
        ok: false as const,
        error: "Too many incorrect OTP attempts. Request a new code.",
        status: 429,
      };
    }

    if (!verifySecret(cleanCode, ch.otpHash)) {
      if (ch.attempts >= MAX_OTP_ATTEMPTS) {
        delete store.otpChallenges[id];
      }
      return {
        ok: false as const,
        error: "Incorrect 6-digit OTP code",
        status: 401,
      };
    }

    // Consume single-use challenge immediately
    delete store.otpChallenges[id];

    let evaluatorProfile: EvaluatorAccount | undefined;
    if (ch.role === "evaluator") {
      const evIdx = store.evaluators.findIndex((e) => e.id === ch.subjectId);
      if (evIdx === -1 || !store.evaluators[evIdx].active) {
        return {
          ok: false as const,
          error: "Evaluator account inactive or removed",
          status: 403,
        };
      }
      const nowIso = new Date().toISOString();
      store.evaluators[evIdx].lastLoginAt = nowIso;
      store.evaluators[evIdx].updatedAt = nowIso;
      evaluatorProfile = toPublicEvaluator(store.evaluators[evIdx]);
    }

    return {
      ok: true as const,
      evaluator: evaluatorProfile,
      session: {
        sub: ch.subjectId,
        role: ch.role,
        name: ch.subjectName,
        verifiedContact: ch.destination,
        tokenVersion: ch.tokenVersion,
        iat: now,
        exp: now + SESSION_TTL_MS,
      },
    };
  });
}

export async function listPublicEvaluators(): Promise<EvaluatorAccount[]> {
  const store = await authJsonStore.read();
  return store.evaluators.map(toPublicEvaluator);
}

export async function getPublicEvaluatorById(
  evaluatorId: string
): Promise<EvaluatorAccount | null> {
  const store = await authJsonStore.read();
  const ev = store.evaluators.find((e) => e.id === evaluatorId);
  return ev ? toPublicEvaluator(ev) : null;
}

export async function createEvaluatorAccount(params: {
  id: string;
  name: string;
  email: string;
  phone: string;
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
  const cleanPhone = normalizePhoneNumber(params.phone);
  if (cleanPhone && !isValidPhoneNumber(cleanPhone)) {
    return {
      ok: false,
      error: "Invalid Phone Number (digits with country code)",
      status: 400,
    };
  }

  return authJsonStore.mutate((store) => {
    const exists = store.evaluators.some(
      (e) =>
        e.id.toLowerCase() === params.id.toLowerCase() ||
        e.email.toLowerCase() === params.email.toLowerCase() ||
        (cleanPhone && e.phone && normalizePhoneNumber(e.phone) === cleanPhone)
    );
    if (exists) {
      return {
        ok: false as const,
        error: "An evaluator with that ID, email, or phone already exists",
        status: 409,
      };
    }

    const now = new Date().toISOString();
    const record: StoredEvaluator = {
      id: params.id,
      name: params.name,
      email: params.email,
      phone: cleanPhone,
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
  phone?: string;
  department?: string;
  specialty?: string;
  newPasscode?: string;
}): Promise<
  { ok: true; evaluator: EvaluatorAccount } | { ok: false; error: string; status: number }
> {
  return authJsonStore.mutate((store) => {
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
      phone:
        params.phone !== undefined ? normalizePhoneNumber(params.phone) : cur.phone,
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
  return authJsonStore.mutate((store) => {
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
  return authJsonStore.mutate((store) => {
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
): Promise<{ ok: boolean }> {
  const store = await authJsonStore.read();
  const existing = store.teamPasscodes[teamId];
  if (!existing) return { ok: false };
  return { ok: verifySecret(passcode, existing.hash) };
}

export async function clearTeamPasscodesForReset(): Promise<void> {
  await authJsonStore.mutate((store) => {
    store.teamPasscodes = {};
  });
}

function resolveRequestProto(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded || new URL(req.url).protocol.replace(":", "");
  return proto.toLowerCase();
}

export async function issueSessionCookie(
  res: NextResponse,
  req: Request,
  payload: SessionPayload
): Promise<void> {
  const store = await authJsonStore.read();
  const secret = getEffectiveSessionSecret(store);
  const token = signToken(payload, secret);
  const proto = resolveRequestProto(req);

  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: proto === "https",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(res: NextResponse, req: Request): void {
  const proto = resolveRequestProto(req);
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: proto === "https",
    path: "/",
    maxAge: 0,
  });
}

async function validateSessionToken(
  rawToken: string | undefined
): Promise<SessionPayload | null> {
  if (!rawToken) return null;
  const store = await authJsonStore.read();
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
    if (!payload.sub.startsWith("stu:") || !payload.verifiedContact) return null;
    const regStudent = store.students.find((s) => s.id === payload.sub);
    if (regStudent && payload.tokenVersion !== regStudent.tokenVersion) return null;
    return payload;
  }

  return null;
}

export async function getServerSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  return validateSessionToken(cookieStore.get(SESSION_COOKIE)?.value);
}

/**
 * Enforces CSRF origin check + role-based session auth on protected API routes.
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
