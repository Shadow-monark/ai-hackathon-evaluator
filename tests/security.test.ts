import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  hashSecret,
  signToken,
  timingSafeEqualStrings,
  verifySecret,
  verifyToken,
} from "@/lib/security/crypto";
import {
  authenticateStudentPassword,
  listRegisteredStudentsForAdmin,
  prepareAdminOtpChallenge,
  prepareStudentOtpChallenge,
  prepareStudentSignupOtpChallenge,
  registerStudentAccount,
  setupInitialAdmin,
  verifyOtpChallenge,
} from "@/lib/security/auth";
import {
  assertSafeExternalUrl,
  isPrivateOrReservedIp,
} from "@/lib/security/network";
import {
  checkRateLimit,
  resetRateLimitsForTest,
} from "@/lib/security/rate-limit";
import {
  assertSameOrigin,
  clampFiniteScore,
  escapeCsvCell,
  isSafeHttpUrlString,
  isValidPhoneNumber,
  isValidTeamId,
  maskContact,
  normalizePhoneNumber,
} from "@/lib/security/validate";
import { getStorageBackendMode, resolveDataDir } from "@/lib/atomic-fs";
import { deliverOtpCode, normalizeSmtpPassword } from "@/lib/security/otp-delivery";
import { proxy } from "@/proxy";

describe("GRAVITAS Security: cryptography & signed sessions", () => {
  it("hashes and verifies secrets with per-secret random salts", () => {
    const h1 = hashSecret("SuperStrong#2026");
    const h2 = hashSecret("SuperStrong#2026");
    expect(h1).not.toBe(h2);
    expect(verifySecret("SuperStrong#2026", h1)).toBe(true);
    expect(verifySecret("WrongPassword", h1)).toBe(false);
    expect(verifySecret("SuperStrong#2026", "malformed")).toBe(false);
  });

  it("compares strings in constant time across equal and unequal lengths", () => {
    expect(timingSafeEqualStrings("secret-abc", "secret-abc")).toBe(true);
    expect(timingSafeEqualStrings("secret-abc", "secret")).toBe(false);
  });

  it("rejects tampered and expired HMAC tokens", () => {
    const secret = "0123456789abcdef0123456789abcdef";
    const token = signToken(
      { sub: "stu:riya@gmail.com", role: "student", exp: Date.now() + 60_000 },
      secret
    );
    expect(verifyToken(token, secret)?.exp).toBeGreaterThan(Date.now());

    // Tamper signature
    const tampered = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
    expect(verifyToken(tampered, secret)).toBeNull();

    // Tamper payload
    const [, sig] = token.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: "admin", role: "admin", exp: Date.now() + 60_000 })
    ).toString("base64url");
    expect(verifyToken(`${forgedPayload}.${sig}`, secret)).toBeNull();

    // Expired token
    const expired = signToken({ sub: "admin", exp: Date.now() - 1000 }, secret);
    expect(verifyToken(expired, secret)).toBeNull();
  });
});

describe("GRAVITAS Security: SSRF, XSS, CSV injection, CSRF & rate limiting", () => {
  beforeEach(() => {
    resetRateLimitsForTest();
  });

  it("blocks private, loopback, link-local, metadata, and IPv4-mapped IPs", () => {
    const unsafeIps = [
      "127.0.0.1",
      "127.0.1.1",
      "10.0.0.1",
      "172.16.5.4",
      "192.168.1.100",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fe80::1",
      "fc00::1",
      "::ffff:127.0.0.1",
    ];
    for (const ip of unsafeIps) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isPrivateOrReservedIp("1.1.1.1")).toBe(false);
  });

  it("rejects SSRF target URLs and dangerous schemes", async () => {
    const maliciousUrls = [
      "http://127.0.0.1:3000/api/database",
      "http://localhost:5678/webhook/test",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/secret",
      "http://192.168.0.10/admin",
      "http://[::1]/",
      "http://user:pass@example.com",
      "javascript:alert(1)",
      "file:///etc/passwd",
    ];
    for (const url of maliciousUrls) {
      await expect(
        assertSafeExternalUrl(url, { skipDnsLookup: true })
      ).rejects.toThrow();
    }

    // Valid public IP passes
    const valid = await assertSafeExternalUrl("https://93.184.216.34/app", {
      skipDnsLookup: true,
    });
    expect(valid.hostname).toBe("93.184.216.34");
  });

  it("neutralizes dangerous URL schemes & CSV formula injection payloads", () => {
    expect(isSafeHttpUrlString("https://github.com/octocat/Hello-World")).toBe(true);
    expect(isSafeHttpUrlString("javascript:alert(document.cookie)")).toBe(false);
    expect(isSafeHttpUrlString("data:text/html,<script>alert(1)</script>")).toBe(false);

    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe('"\'=CMD|\' /C calc\'!A0"');
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe('"\'+SUM(A1:A2)"');
    expect(escapeCsvCell("-1+1")).toBe('"\'-1+1"');
    expect(escapeCsvCell("@IMPORTXML()")).toBe('"\'@IMPORTXML()"');
    expect(escapeCsvCell("Normal Team")).toBe('"Normal Team"');
  });

  it("enforces same-origin CSRF checks and ID/score sanitization", () => {
    const validReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    expect(assertSameOrigin(validReq)).toBe(true);

    const csrfReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://attacker.evil.example",
      },
    });
    expect(assertSameOrigin(csrfReq)).toBe(false);

    expect(isValidTeamId("TEAM-101")).toBe(true);
    expect(isValidTeamId("../admin")).toBe(false);
    expect(isValidTeamId("TEAM<script>")).toBe(false);

    expect(clampFiniteScore(20, 0, 20)).toBe(20);
    expect(clampFiniteScore(25, 0, 20)).toBeNull();
    expect(clampFiniteScore(-1, 0, 20)).toBeNull();
    expect(clampFiniteScore("NaN", 0, 20)).toBeNull();
  });

  it("rate-limits repeated requests in a sliding window", () => {
    for (let i = 0; i < 3; i += 1) {
      const res = checkRateLimit({
        scope: "login",
        key: "1.2.3.4",
        maxRequests: 3,
        windowMs: 60_000,
      });
      expect(res.allowed).toBe(true);
    }
    const blocked = checkRateLimit({
      scope: "login",
      key: "1.2.3.4",
      maxRequests: 3,
      windowMs: 60_000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it("validates, normalizes, and masks Gmail and phone contacts cleanly", () => {
    expect(normalizePhoneNumber("+91 98765-43210")).toBe("+919876543210");
    expect(isValidPhoneNumber("+91 98765 43210")).toBe(true);
    expect(isValidPhoneNumber("12345")).toBe(false);
    expect(maskContact("student@gmail.com")).toBe("st***@gmail.com");
    expect(maskContact("+919876543210")).toBe("+91****210");
  });
});

describe("GRAVITAS Security: OTP 2FA & Edge Proxy Student Isolation", () => {
  const authPath = path.join(process.cwd(), "data", "auth.json");
  let originalAuthRaw: string | null = null;

  beforeAll(() => {
    if (fs.existsSync(authPath)) {
      originalAuthRaw = fs.readFileSync(authPath, "utf-8");
    }
  });

  afterAll(() => {
    if (originalAuthRaw !== null) {
      fs.mkdirSync(path.dirname(authPath), { recursive: true });
      fs.writeFileSync(authPath, originalAuthRaw, "utf-8");
    } else if (fs.existsSync(authPath)) {
      fs.rmSync(authPath, { force: true });
    }
  });

  beforeEach(() => {
    fs.mkdirSync(path.dirname(authPath), { recursive: true });
    if (fs.existsSync(authPath)) {
      fs.rmSync(authPath, { force: true });
    }
  });

  it("verifies single-use OTP, blocks replay, rejects cross-role forgery, and burns challenge after 5 bad guesses", async () => {
    const stuChallenge = await prepareStudentOtpChallenge({
      name: "Aarav",
      channel: "email",
      contact: "aarav@gmail.com",
    });
    expect(stuChallenge.ok).toBe(true);
    if (!stuChallenge.ok) return;

    // Cross-role replay blocked with 403
    const crossRole = await verifyOtpChallenge({
      challengeId: stuChallenge.challengeId,
      code: stuChallenge.code,
      expectedRole: "admin",
    });
    expect(crossRole.ok).toBe(false);
    if (!crossRole.ok) {
      expect(crossRole.status).toBe(403);
    }

    // Valid verification creates student session bound to verifiedContact
    const verified = await verifyOtpChallenge({
      challengeId: stuChallenge.challengeId,
      code: stuChallenge.code,
      expectedRole: "student",
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.session.role).toBe("student");
      expect(verified.session.verifiedContact).toBe("aarav@gmail.com");
    }

    // Single-use replay rejected
    const replay = await verifyOtpChallenge({
      challengeId: stuChallenge.challengeId,
      code: stuChallenge.code,
      expectedRole: "student",
    });
    expect(replay.ok).toBe(false);

    // Brute-force lockout after 5 wrong guesses burns challenge even for real code
    const setup = await setupInitialAdmin({
      name: "Root Admin",
      email: "admin@gmail.com",
      phone: "+919876543210",
      password: "AdminStrong#2026",
    });
    expect(setup.ok).toBe(true);

    const adminCh = await prepareAdminOtpChallenge({
      password: "AdminStrong#2026",
      channel: "phone",
    });
    expect(adminCh.ok).toBe(true);
    if (!adminCh.ok) return;

    for (let i = 0; i < 5; i += 1) {
      const bad = await verifyOtpChallenge({
        challengeId: adminCh.challengeId,
        code: "000000",
        expectedRole: "admin",
      });
      expect(bad.ok).toBe(false);
    }
    const postLockout = await verifyOtpChallenge({
      challengeId: adminCh.challengeId,
      code: adminCh.code,
      expectedRole: "admin",
    });
    expect(postLockout.ok).toBe(false);
  });

  it("keeps /admin accessible independently and blocks student session cookies from protected staff APIs at edge proxy", () => {
    const secret = "proxy-test-secret-0123456789abcdef";
    const studentToken = signToken(
      {
        sub: "stu:riya@gmail.com",
        name: "Riya",
        role: "student",
        verifiedContact: "riya@gmail.com",
        exp: Date.now() + 60_000,
      },
      secret
    );
    const adminToken = signToken(
      {
        sub: "admin",
        name: "Organizer",
        role: "admin",
        exp: Date.now() + 60_000,
      },
      secret
    );

    // A student cookie in the same browser must NOT redirect /admin back to /
    const studentAdminPage = new NextRequest("http://localhost:3000/admin", {
      headers: { cookie: `hackeval_student_session=${studentToken}` },
    });
    const resAdminPage = proxy(studentAdminPage);
    expect(resAdminPage.status).toBe(200);

    // Student sessions must still be blocked with 403 on all admin APIs
    const studentAdminApi = new NextRequest("http://localhost:3000/api/database", {
      headers: { cookie: `hackeval_student_session=${studentToken}` },
    });
    expect(proxy(studentAdminApi).status).toBe(403);

    const studentExportApi = new NextRequest("http://localhost:3000/api/admin/export?format=xlsx", {
      headers: { cookie: `hackeval_student_session=${studentToken}` },
    });
    expect(proxy(studentExportApi).status).toBe(403);

    // Forged student token placed inside hackeval_admin_session must also be rejected with 403
    const spoofedAdminCookie = new NextRequest("http://localhost:3000/api/database", {
      headers: {
        cookie: `hackeval_admin_session=${studentToken}; hackeval_session=${adminToken}`,
      },
    });
    expect(proxy(spoofedAdminCookie).status).toBe(403);

    const unauthApi = new NextRequest("http://localhost:3000/api/config/test", {
      method: "POST",
    });
    expect(proxy(unauthApi).status).toBe(401);

    // Admin cookie works even when student cookie is simultaneously present in the same browser
    const dualSessionAdmin = new NextRequest("http://localhost:3000/api/admin/export?format=xlsx", {
      headers: {
        cookie: `hackeval_student_session=${studentToken}; hackeval_admin_session=${adminToken}`,
      },
    });
    expect(proxy(dualSessionAdmin).status).toBe(200);

    const adminOnAdmin = new NextRequest("http://localhost:3000/admin", {
      headers: { cookie: `hackeval_admin_session=${adminToken}` },
    });
    expect(proxy(adminOnAdmin).status).toBe(200);
  });

  it("supports custom data volume directories and Upstash Redis backend detection", () => {
    const prevDir = process.env.HACKEVAL_DATA_DIR;
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      expect(getStorageBackendMode()).toBe("filesystem");

      process.env.HACKEVAL_DATA_DIR = "/tmp/hackeval-volume";
      expect(resolveDataDir()).toBe(path.resolve("/tmp/hackeval-volume"));

      process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "token-123";
      expect(getStorageBackendMode()).toBe("upstash-redis");
    } finally {
      if (prevDir === undefined) delete process.env.HACKEVAL_DATA_DIR;
      else process.env.HACKEVAL_DATA_DIR = prevDir;
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
    }
  });

  it("never fakes OTP delivery success in production/Vercel when AgentMail, SMTP or Twilio is missing", async () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevVercel = env.VERCEL;
    const prevAllow = env.OTP_ALLOW_CONSOLE_FALLBACK;
    const emptyCfg = {
      geminiApiKey: "",
      geminiModel: "gemini-2.5-flash",
      githubToken: "",
      browserlessToken: "",
      n8nWebhookUrl: "",
      agentmailApiKey: "",
      agentmailInboxId: "",
      smtpHost: "smtp.gmail.com",
      smtpPort: 465,
      smtpUser: "",
      smtpPass: "",
      twilioAccountSid: "",
      twilioAuthToken: "",
      twilioFromNumber: "",
    };

    try {
      env.NODE_ENV = "production";
      delete env.VERCEL;
      delete env.OTP_ALLOW_CONSOLE_FALLBACK;

      const emailFail = await deliverOtpCode({
        cfg: emptyCfg,
        channel: "email",
        destination: "student@gmail.com",
        code: "123456",
        role: "student",
        subjectName: "Aarav",
      });
      expect(emailFail.delivered).toBe(false);
      expect(emailFail.notConfigured).toBe(true);
      expect(emailFail.provider).toBe("agentmail");

      const smsFail = await deliverOtpCode({
        cfg: emptyCfg,
        channel: "phone",
        destination: "+919876543210",
        code: "123456",
        role: "student",
        subjectName: "Aarav",
      });
      expect(smsFail.delivered).toBe(false);
      expect(smsFail.notConfigured).toBe(true);
      expect(smsFail.provider).toBe("twilio-sms");

      // Even if OTP_ALLOW_CONSOLE_FALLBACK=true is set, Vercel runtime MUST stay fail-closed
      env.VERCEL = "1";
      env.OTP_ALLOW_CONSOLE_FALLBACK = "true";
      const vercelFail = await deliverOtpCode({
        cfg: emptyCfg,
        channel: "email",
        destination: "admin@gmail.com",
        code: "654321",
        role: "admin",
        subjectName: "Admin",
      });
      expect(vercelFail.delivered).toBe(false);
      expect(vercelFail.notConfigured).toBe(true);

      // Local test opt-in works only outside Vercel
      delete env.VERCEL;
      const localConsoleOk = await deliverOtpCode({
        cfg: emptyCfg,
        channel: "email",
        destination: "dev@gmail.com",
        code: "654321",
        role: "student",
        subjectName: "Dev",
      });
      expect(localConsoleOk.delivered).toBe(true);
      expect(localConsoleOk.provider).toBe("server-console");
    } finally {
      env.NODE_ENV = prevNodeEnv;
      if (prevVercel === undefined) delete env.VERCEL;
      else env.VERCEL = prevVercel;
      if (prevAllow === undefined) delete env.OTP_ALLOW_CONSOLE_FALLBACK;
      else env.OTP_ALLOW_CONSOLE_FALLBACK = prevAllow;
    }

    expect(
      normalizeSmtpPassword("smtp.gmail.com", "abcd efgh ijkl mnop")
    ).toBe("abcdefghijklmnop");
    expect(
      normalizeSmtpPassword("smtp.custom.org", "pass with space")
    ).toBe("pass with space");
  });

  it("registers first-time student accounts, blocks duplicates, and authenticates passwords securely", async () => {
    const reg = await registerStudentAccount({
      name: "Kabir Verma",
      contact: "kabir@gmail.com",
      password: "StudentPass#1",
    });
    expect(reg.ok).toBe(true);
    if (reg.ok) {
      expect(reg.session.role).toBe("student");
      expect(reg.session.verifiedContact).toBe("kabir@gmail.com");
    }

    const dup = await registerStudentAccount({
      name: "Kabir Duplicate",
      contact: "KABIR@gmail.com",
      password: "AnotherPass#2",
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.status).toBe(409);

    const badPw = await authenticateStudentPassword({
      contact: "kabir@gmail.com",
      password: "WrongPassword",
    });
    expect(badPw.ok).toBe(false);
    if (!badPw.ok) expect(badPw.status).toBe(401);

    const goodPw = await authenticateStudentPassword({
      contact: "kabir@gmail.com",
      password: "StudentPass#1",
    });
    expect(goodPw.ok).toBe(true);
    if (goodPw.ok) {
      expect(goodPw.session.sub).toBe("stu:kabir@gmail.com");
    }

    // OTP Sign In without passing name reuses saved student profile name
    const otpWithoutName = await prepareStudentOtpChallenge({
      channel: "email",
      contact: "kabir@gmail.com",
    });
    expect(otpWithoutName.ok).toBe(true);
    if (otpWithoutName.ok) {
      expect(otpWithoutName.subjectName).toBe("Kabir Verma");
    }

    // Sign Up with Email OTP creates the verified student account only after valid OTP
    const otpSignup = await prepareStudentSignupOtpChallenge({
      name: "Meera Nair",
      contact: "meera@gmail.com",
      password: "MeeraPass#1",
    });
    expect(otpSignup.ok).toBe(true);
    if (otpSignup.ok) {
      const preVerifyAuth = await authenticateStudentPassword({
        contact: "meera@gmail.com",
        password: "MeeraPass#1",
      });
      expect(preVerifyAuth.ok).toBe(false);

      const verified = await verifyOtpChallenge({
        challengeId: otpSignup.challengeId,
        code: otpSignup.code,
        expectedRole: "student",
      });
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.session.name).toBe("Meera Nair");
      }

      const postVerifyAuth = await authenticateStudentPassword({
        contact: "meera@gmail.com",
        password: "MeeraPass#1",
      });
      expect(postVerifyAuth.ok).toBe(true);
    }

    const adminStudents = await listRegisteredStudentsForAdmin();
    expect(adminStudents.length).toBe(2);
    for (const s of adminStudents) {
      expect(s.hasPassword).toBe(true);
      expect("passwordHash" in (s as unknown as Record<string, unknown>)).toBe(false);
    }
  });
});
