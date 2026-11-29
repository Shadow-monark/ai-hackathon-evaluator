import { NextResponse } from "next/server";
import {
  discardOtpChallenge,
  issueSessionCookie,
  prepareStudentSignupOtpChallenge,
  registerStudentAccount,
} from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { deliverOtpCode } from "@/lib/security/otp-delivery";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { readConfig, recordAuditEvent } from "@/lib/storage";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin registration blocked" },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "student-register",
    key: ip,
    maxRequests: 12,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many sign-up attempts. Please wait before retrying." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const parsed = await parseJsonBody<{
    name?: string;
    contact?: string;
    email?: string;
    phone?: string;
    password?: string;
    verifyWithOtp?: boolean;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const name = sanitizeText(parsed.data.name, 100);
  const contact = sanitizeText(
    parsed.data.contact ?? parsed.data.email ?? parsed.data.phone,
    160
  );
  const password = String(parsed.data.password ?? "");
  const cfg = await readConfig();
  const isEmailContact = contact.includes("@");
  const emailDeliveryReady = Boolean(
    cfg.agentmailApiKey || (cfg.smtpUser && cfg.smtpPass)
  );
  const phoneDeliveryReady = Boolean(
    cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber
  );

  const allowDevOtp =
    !process.env.VERCEL && process.env.OTP_ALLOW_CONSOLE_FALLBACK === "true";

  // When email/phone OTP verification is requested, verify ownership via OTP before saving account
  const shouldVerifyOtp = Boolean(
    parsed.data.verifyWithOtp &&
      (allowDevOtp ||
        (isEmailContact && emailDeliveryReady) ||
        (!isEmailContact && phoneDeliveryReady))
  );

  if (shouldVerifyOtp) {
    const prep = await prepareStudentSignupOtpChallenge({
      name,
      contact,
      password,
    });
    if (!prep.ok) {
      await recordAuditEvent({
        actorRole: "anonymous",
        actorId: contact || ip,
        action: "STUDENT_REGISTER_FAILED",
        target: "student",
        outcome: "denied",
        detail: prep.error,
      });
      return NextResponse.json(
        { ok: false, error: prep.error },
        { status: prep.status }
      );
    }

    const delivery = await deliverOtpCode({
      cfg,
      channel: prep.channel,
      destination: prep.destination,
      code: prep.code,
      role: "student",
      subjectName: prep.subjectName,
    });

    if (!delivery.delivered) {
      await discardOtpChallenge(prep.challengeId);
      await recordAuditEvent({
        actorRole: "student",
        actorId: prep.destination,
        action: "OTP_DELIVERY_FAILED",
        target: delivery.provider,
        outcome: "error",
        detail: delivery.error || "Failed to send verification OTP",
      });
      return NextResponse.json(
        { ok: false, error: delivery.error || "Failed to send verification OTP" },
        { status: delivery.notConfigured ? 503 : 502 }
      );
    }

    await recordAuditEvent({
      actorRole: "student",
      actorId: prep.subjectName,
      action: "SIGNUP_OTP_SENT",
      target: delivery.destinationMasked,
      outcome: "success",
      detail: `Sent Sign Up verification OTP via ${delivery.provider}`,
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

  const result = await registerStudentAccount({ name, contact, password });
  if (!result.ok) {
    await recordAuditEvent({
      actorRole: "anonymous",
      actorId: contact || ip,
      action: "STUDENT_REGISTER_FAILED",
      target: "student",
      outcome: "denied",
      detail: result.error,
    });
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status }
    );
  }

  await recordAuditEvent({
    actorRole: "student",
    actorId: result.session.verifiedContact || result.session.sub,
    action: "STUDENT_REGISTERED",
    target: "student",
    outcome: "success",
    detail: `First-time Sign Up for ${result.session.name}`,
  });

  const res = NextResponse.json(
    {
      ok: true,
      step: "authenticated",
      session: {
        id: result.session.sub,
        role: result.session.role,
        name: result.session.name,
        verifiedContact: result.session.verifiedContact,
      },
    },
    { status: 201 }
  );
  await issueSessionCookie(res, req, result.session);
  return res;
}
