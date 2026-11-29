import { beforeEach, describe, expect, it } from "vitest";
import {
  hashSecret,
  signToken,
  timingSafeEqualStrings,
  verifySecret,
  verifyToken,
} from "@/lib/security/crypto";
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
  isValidTeamId,
} from "@/lib/security/validate";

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
      { sub: "EV-101", role: "evaluator", exp: Date.now() + 60_000 },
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
});
