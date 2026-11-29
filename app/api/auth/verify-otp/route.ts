import { NextResponse } from "next/server";
import { issueSessionCookie, verifyOtpChallenge } from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { recordAuditEvent } from "@/lib/storage";
import type { UserRole } from "@/lib/types";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin OTP check blocked" },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "auth-otp-verify",
    key: ip,
    maxRequests: 15,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many OTP verification attempts. Wait before retrying." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const parsed = await parseJsonBody<{
    challengeId?: string;
    code?: string;
    expectedRole?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const expectedRole: UserRole | undefined =
    parsed.data.expectedRole === "admin" ||
    parsed.data.expectedRole === "evaluator" ||
    parsed.data.expectedRole === "student"
      ? parsed.data.expectedRole
      : undefined;

  const result = await verifyOtpChallenge({
    challengeId: sanitizeText(parsed.data.challengeId, 80),
    code: sanitizeText(parsed.data.code, 12),
    expectedRole,
  });

  if (!result.ok) {
    await recordAuditEvent({
      actorRole: expectedRole ?? "anonymous",
      actorId: ip,
      action: "OTP_FAILED",
      target: expectedRole ?? "auth",
      outcome: "denied",
      detail: result.error,
    });
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status }
    );
  }

  await recordAuditEvent({
    actorRole: result.session.role,
    actorId: result.session.sub,
    action: "LOGIN_OTP_VERIFIED",
    target: result.session.role,
    outcome: "success",
    detail: `Verified OTP for ${result.session.name}`,
  });

  const res = NextResponse.json({
    ok: true,
    session: {
      id: result.session.sub,
      role: result.session.role,
      name: result.session.name,
      verifiedContact: result.session.verifiedContact,
    },
    ...(result.evaluator ? { evaluator: result.evaluator } : {}),
  });
  await issueSessionCookie(res, req, result.session);
  return res;
}
