import { NextResponse } from "next/server";
import {
  authenticateStudentPassword,
  discardOtpChallenge,
  issueSessionCookie,
  prepareAdminOtpChallenge,
  prepareEvaluatorOtpChallenge,
  prepareStudentOtpChallenge,
} from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { deliverOtpCode } from "@/lib/security/otp-delivery";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { readConfig, recordAuditEvent } from "@/lib/storage";
import type { OtpChannel, UserRole } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin login blocked" },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "auth-otp-send",
    key: ip,
    maxRequests: 12,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    await recordAuditEvent({
      actorRole: "anonymous",
      actorId: ip,
      action: "RATE_LIMIT_BLOCK",
      target: "auth-login",
      outcome: "denied",
      detail: "Exceeded maximum login/OTP requests",
    });
    return NextResponse.json(
      { ok: false, error: "Too many login or OTP attempts. Please wait before retrying." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const parsed = await parseJsonBody<{
    role?: string;
    mode?: string;
    channel?: string;
    identifier?: string;
    contact?: string;
    name?: string;
    password?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;
  const role: UserRole =
    body.role === "admin"
      ? "admin"
      : body.role === "evaluator"
        ? "evaluator"
        : "student";
  const channel: OtpChannel = body.channel === "phone" ? "phone" : "email";
  const password = String(body.password ?? "");

  if (role === "student" && body.mode === "password") {
    const contactInput = sanitizeText(body.contact ?? body.identifier, 160);
    const pwRes = await authenticateStudentPassword({
      contact: contactInput,
      password,
    });
    if (!pwRes.ok) {
      await recordAuditEvent({
        actorRole: "anonymous",
        actorId: contactInput || ip,
        action: "LOGIN_FAILED",
        target: "student",
        outcome: "denied",
        detail: pwRes.error,
      });
      return NextResponse.json(
        { ok: false, error: pwRes.error },
        { status: pwRes.status }
      );
    }

    await recordAuditEvent({
      actorRole: "student",
      actorId: pwRes.session.verifiedContact || pwRes.session.sub,
      action: "LOGIN_PASSWORD",
      target: "student",
      outcome: "success",
      detail: `Password Sign In for ${pwRes.session.name}`,
    });

    const res = NextResponse.json({
      ok: true,
      step: "authenticated",
      session: {
        id: pwRes.session.sub,
        role: pwRes.session.role,
        name: pwRes.session.name,
        verifiedContact: pwRes.session.verifiedContact,
      },
    });
    await issueSessionCookie(res, req, pwRes.session);
    return res;
  }

  let prep:
    | {
        ok: true;
        challengeId: string;
        code: string;
        channel: OtpChannel;
        destination: string;
        subjectName: string;
      }
    | { ok: false; error: string; status: number };

  if (role === "admin") {
    prep = await prepareAdminOtpChallenge({ password, channel });
  } else if (role === "evaluator") {
    prep = await prepareEvaluatorOtpChallenge({
      identifier: sanitizeText(body.identifier, 160),
      passcode: password,
      channel,
    });
  } else {
    prep = await prepareStudentOtpChallenge({
      name: sanitizeText(body.name, 100),
      channel,
      contact: sanitizeText(body.contact ?? body.identifier, 160),
    });
  }

  if (!prep.ok) {
    await recordAuditEvent({
      actorRole: "anonymous",
      actorId: sanitizeText(body.identifier ?? body.contact, 80) || ip,
      action: "LOGIN_FAILED",
      target: role,
      outcome: "denied",
      detail: prep.error,
    });
    return NextResponse.json(
      { ok: false, error: prep.error },
      { status: prep.status }
    );
  }

  const cfg = await readConfig();
  const delivery = await deliverOtpCode({
    cfg,
    channel: prep.channel,
    destination: prep.destination,
    code: prep.code,
    role,
    subjectName: prep.subjectName,
  });

  if (!delivery.delivered) {
    await discardOtpChallenge(prep.challengeId);
    await recordAuditEvent({
      actorRole: role,
      actorId: prep.destination,
      action: "OTP_DELIVERY_FAILED",
      target: delivery.provider,
      outcome: "error",
      detail: delivery.error || "Failed to dispatch OTP",
    });
    return NextResponse.json(
      { ok: false, error: delivery.error || "Failed to dispatch OTP" },
      { status: delivery.notConfigured ? 503 : 502 }
    );
  }

  await recordAuditEvent({
    actorRole: role,
    actorId: prep.subjectName,
    action: "OTP_SENT",
    target: delivery.destinationMasked,
    outcome: "success",
    detail: `Sent 6-digit OTP via ${delivery.provider} (${prep.channel})`,
  });

  return NextResponse.json({
    ok: true,
    step: "otp_required",
    challengeId: prep.challengeId,
    channel: prep.channel,
    provider: delivery.provider,
    destinationMasked: delivery.destinationMasked,
  });
}
