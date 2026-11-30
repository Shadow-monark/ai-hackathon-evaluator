import crypto from "node:crypto";
import path from "node:path";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type {
  AdminStudentView,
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

export const ADMIN_SESSION_COOKIE = "hackeval_admin_session";
export const STUDENT_SESSION_COOKIE = "hackeval_student_session";
export const LEGACY_SESSION_COOKIE = "hackeval_session";
export const SESSION_COOKIE = STUDENT_SESSION_COOKIE;
const SESSION_TTL_MS = 1000 * 60 * 60 * 8;
const OTP_TTL_MS = 1000 * 60 * 5;
const MAX_OTP_ATTEMPTS = 5;

export type { AdminStudentView };

const DATA_DIR = resolveDataDir();
const AUTH_PATH = path.join(DATA_DIR, "auth.json");

interface StoredStudent {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  emailVerified?: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

interface PendingStudentRegistration {
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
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
  pendingRegistration?: PendingStudentRegistration;
}

interface AuthStore {
  sessionSecret: string;
  adminInitialized: boolean;
  adminName: string;
  adminEmail: string;
  adminPhone: string;
  adminPasswordHash: string;
  adminTokenVersion: number;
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
    pendingRegistration?: PendingStudentRegistration;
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
    ...(params.pendingRegistration
      ? { pendingRegistration: params.pendingRegistration }
      : {}),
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

export async function prepareStudentOtpChallenge(params: {
  name?: string;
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
    const existingStu = store.students.find(
      (s) =>
        (params.channel === "email" && s.email === destination) ||
        (params.channel === "phone" &&
          s.phone &&
          normalizePhoneNumber(s.phone) === destination)
    );
    const derivedName =
      params.channel === "email"
        ? destination.split("@")[0] || destination
        : destination;
    const cleanName =
      existingStu?.name || params.name?.trim() || derivedName;
    const subjectId = existingStu?.id || `stu:${destination}`;
    const tokenVersion = existingStu?.tokenVersion ?? 1;
    const { challengeId, code } = createOtpChallengeInStore(store, {
      role: "student",
      subjectId,
      subjectName: cleanName,
      channel: params.channel,
      destination,
      tokenVersion,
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

export async function prepareStudentSignupOtpChallenge(params: {
  name: string;
  contact: string;
  password: string;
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

  const channel: OtpChannel = isEmailInput ? "email" : "phone";
  const destination = email || phone;
  const passwordHash = hashSecret(params.password);

  return authJsonStore.mutate((store) => {
    const existing = store.students.find(
      (s) =>
        (email && s.email === email) ||
        (phone && s.phone && normalizePhoneNumber(s.phone) === phone)
    );
    if (existing && existing.passwordHash) {
      return {
        ok: false as const,
        error: "Account already exists for this Email/Phone. Please use Sign In instead.",
        status: 409,
      };
    }

    const subjectId = existing?.id || `stu:${destination}`;
    const tokenVersion = existing?.tokenVersion ?? 1;
    const { challengeId, code } = createOtpChallengeInStore(store, {
      role: "student",
      subjectId,
      subjectName: cleanName,
      channel,
      destination,
      tokenVersion,
      pendingRegistration: {
        name: cleanName,
        email,
        phone,
        passwordHash,
      },
    });

    return {
      ok: true as const,
      challengeId,
      code,
      channel,
      destination,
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
    const existingIdx = store.students.findIndex(
      (s) =>
        (email && s.email === email) ||
        (phone && s.phone && normalizePhoneNumber(s.phone) === phone)
    );
    if (existingIdx >= 0 && store.students[existingIdx].passwordHash) {
      return {
        ok: false as const,
        error: "Account already exists for this Email/Phone. Please use Sign In instead.",
        status: 409,
      };
    }

    const nowIso = new Date().toISOString();
    let record: StoredStudent;
    if (existingIdx >= 0) {
      record = {
        ...store.students[existingIdx],
        name: cleanName,
        email: email || store.students[existingIdx].email,
        phone: phone || store.students[existingIdx].phone,
        passwordHash: hashSecret(params.password),
        updatedAt: nowIso,
        lastLoginAt: nowIso,
      };
      store.students[existingIdx] = record;
    } else {
      record = {
        id: studentId,
        name: cleanName,
        email,
        phone,
        passwordHash: hashSecret(params.password),
        emailVerified: false,
        tokenVersion: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastLoginAt: nowIso,
      };
      store.students.push(record);
    }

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
    if (!stu) {
      return {
        ok: false as const,
        error: "Invalid Email/Phone or Password (new users: use Sign Up)",
        status: 401,
      };
    }
    if (!stu.passwordHash) {
      return {
        ok: false as const,
        error: "This account uses Email OTP — sign in with Email OTP or set a password via Sign Up.",
        status: 401,
      };
    }
    if (!verifySecret(params.password, stu.passwordHash)) {
      return {
        ok: false as const,
        error: "Invalid Email/Phone or Password (new users: use Sign Up)",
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

    // Consume single-use challenge immediately and commit verified student registration/login if applicable
    delete store.otpChallenges[id];

    let sessionName = ch.subjectName;
    let sessionVersion = ch.tokenVersion;

    if (ch.role === "student") {
      const nowIso = new Date().toISOString();
      const idx = store.students.findIndex(
        (s) =>
          s.id === ch.subjectId ||
          (ch.channel === "email" && s.email === ch.destination) ||
          (ch.channel === "phone" &&
            s.phone &&
            normalizePhoneNumber(s.phone) === ch.destination)
      );
      if (ch.pendingRegistration) {
        const reg = ch.pendingRegistration;
        if (idx >= 0) {
          const prev = store.students[idx];
          store.students[idx] = {
            ...prev,
            name: reg.name,
            email: reg.email || prev.email,
            phone: reg.phone || prev.phone,
            passwordHash: reg.passwordHash,
            emailVerified: ch.channel === "email" || prev.emailVerified,
            updatedAt: nowIso,
            lastLoginAt: nowIso,
          };
          sessionVersion = store.students[idx].tokenVersion;
        } else {
          store.students.push({
            id: ch.subjectId,
            name: reg.name,
            email: reg.email,
            phone: reg.phone,
            passwordHash: reg.passwordHash,
            emailVerified: ch.channel === "email",
            tokenVersion: ch.tokenVersion,
            createdAt: nowIso,
            updatedAt: nowIso,
            lastLoginAt: nowIso,
          });
        }
        sessionName = reg.name;
      } else if (idx >= 0) {
        store.students[idx].lastLoginAt = nowIso;
        store.students[idx].updatedAt = nowIso;
        if (ch.channel === "email") {
          store.students[idx].emailVerified = true;
        }
        sessionName = store.students[idx].name;
        sessionVersion = store.students[idx].tokenVersion;
      } else {
        store.students.push({
          id: ch.subjectId,
          name: ch.subjectName,
          email: ch.channel === "email" ? ch.destination : "",
          phone: ch.channel === "phone" ? ch.destination : "",
          passwordHash: "",
          emailVerified: ch.channel === "email",
          tokenVersion: ch.tokenVersion,
          createdAt: nowIso,
          updatedAt: nowIso,
          lastLoginAt: nowIso,
        });
      }
    }

    return {
      ok: true as const,
      session: {
        sub: ch.subjectId,
        role: ch.role,
        name: sessionName,
        verifiedContact: ch.destination,
        tokenVersion: sessionVersion,
        iat: now,
        exp: now + SESSION_TTL_MS,
      },
    };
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

export async function listRegisteredStudentsForAdmin(): Promise<AdminStudentView[]> {
  const store = await authJsonStore.read();
  return [...store.students]
    .sort((a, b) => (b.lastLoginAt || b.createdAt).localeCompare(a.lastLoginAt || a.createdAt))
    .map((s) => ({
      id: s.id,
      name: s.name,
      email: s.email,
      phone: s.phone,
      emailVerified: Boolean(s.emailVerified),
      hasPassword: Boolean(s.passwordHash),
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      lastLoginAt: s.lastLoginAt,
    }));
}

export function getSessionCookieNameForRole(role: UserRole): string {
  return role === "admin" ? ADMIN_SESSION_COOKIE : STUDENT_SESSION_COOKIE;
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
  const cookieName = getSessionCookieNameForRole(payload.role);

  res.cookies.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: proto === "https",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(
  res: NextResponse,
  req: Request,
  role?: UserRole
): void {
  const proto = resolveRequestProto(req);
  const baseOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: proto === "https",
    path: "/",
    maxAge: 0,
  };

  if (role === "admin") {
    res.cookies.set(ADMIN_SESSION_COOKIE, "", baseOpts);
    return;
  }
  if (role === "student") {
    res.cookies.set(STUDENT_SESSION_COOKIE, "", baseOpts);
    res.cookies.set(LEGACY_SESSION_COOKIE, "", baseOpts);
    return;
  }

  res.cookies.set(ADMIN_SESSION_COOKIE, "", baseOpts);
  res.cookies.set(STUDENT_SESSION_COOKIE, "", baseOpts);
  res.cookies.set(LEGACY_SESSION_COOKIE, "", baseOpts);
}

async function validateSessionToken(
  rawToken: string | undefined,
  expectedRole?: UserRole
): Promise<SessionPayload | null> {
  if (!rawToken) return null;
  const store = await authJsonStore.read();
  const payload = verifyToken<SessionPayload>(
    rawToken,
    getEffectiveSessionSecret(store)
  );
  if (!payload) return null;
  if (expectedRole && payload.role !== expectedRole) return null;

  if (payload.role === "admin") {
    if (payload.sub !== "admin") return null;
    if (payload.tokenVersion !== (store.adminTokenVersion || 1)) return null;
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

function getPreferredRoleFromReferer(req: Request): UserRole | undefined {
  const referer = req.headers.get("referer");
  if (!referer) return undefined;
  try {
    const pathname = new URL(referer).pathname;
    if (pathname.startsWith("/admin")) return "admin";
    return "student";
  } catch {
    return undefined;
  }
}

export async function getServerSession(
  preferredRole?: UserRole
): Promise<SessionPayload | null> {
  const cookieStore = await cookies();

  if (preferredRole === "admin") {
    const adminSess = await validateSessionToken(
      cookieStore.get(ADMIN_SESSION_COOKIE)?.value,
      "admin"
    );
    if (adminSess) return adminSess;
    return validateSessionToken(
      cookieStore.get(LEGACY_SESSION_COOKIE)?.value,
      "admin"
    );
  }

  if (preferredRole === "student") {
    const studentSess = await validateSessionToken(
      cookieStore.get(STUDENT_SESSION_COOKIE)?.value,
      "student"
    );
    if (studentSess) return studentSess;
    return validateSessionToken(
      cookieStore.get(LEGACY_SESSION_COOKIE)?.value,
      "student"
    );
  }

  const adminSess = await validateSessionToken(
    cookieStore.get(ADMIN_SESSION_COOKIE)?.value,
    "admin"
  );
  if (adminSess) return adminSess;

  const studentSess = await validateSessionToken(
    cookieStore.get(STUDENT_SESSION_COOKIE)?.value,
    "student"
  );
  if (studentSess) return studentSess;

  return validateSessionToken(cookieStore.get(LEGACY_SESSION_COOKIE)?.value);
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

  let session: SessionPayload | null = null;
  if (allowedRoles.length === 1) {
    session = await getServerSession(allowedRoles[0]);
  } else {
    const refererRole = getPreferredRoleFromReferer(req);
    const order: UserRole[] =
      refererRole === "admin" ? ["admin", "student"] : ["student", "admin"];
    for (const candidate of order) {
      if (!allowedRoles.includes(candidate)) continue;
      const found = await getServerSession(candidate);
      if (found) {
        session = found;
        break;
      }
    }
  }

  if (!session) {
    // If an admin-only endpoint is called while only a student session exists, return 403
    if (allowedRoles.length === 1 && allowedRoles[0] === "admin") {
      const studentSess = await getServerSession("student");
      if (studentSess) {
        return {
          ok: false,
          response: NextResponse.json(
            { ok: false, error: "Forbidden: insufficient role permissions" },
            { status: 403 }
          ),
        };
      }
    }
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
