import { NextResponse } from "next/server";
import {
  issueSessionCookie,
  registerStudentAccount,
} from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { recordAuditEvent } from "@/lib/storage";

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
  }>(req);
  if (!parsed.ok) return parsed.response;

  const name = sanitizeText(parsed.data.name, 100);
  const contact = sanitizeText(
    parsed.data.contact ?? parsed.data.email ?? parsed.data.phone,
    160
  );
  const password = String(parsed.data.password ?? "");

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
