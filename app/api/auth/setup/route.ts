import { NextResponse } from "next/server";
import { issueSessionCookie, setupInitialAdmin } from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { recordAuditEvent, writeConfig } from "@/lib/storage";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin setup request blocked" },
      { status: 403 }
    );
  }

  const rl = checkRateLimit({
    scope: "admin-setup",
    key: getClientIp(req),
    maxRequests: 10,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many setup attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const parsed = await parseJsonBody<{
    name?: string;
    email?: string;
    phone?: string;
    password?: string;
    smtpUser?: string;
    smtpPass?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const name = sanitizeText(parsed.data.name || "Super Admin", 80);
  const email = sanitizeText(parsed.data.email || "", 160);
  const phone = sanitizeText(parsed.data.phone || "", 32);
  const password = String(parsed.data.password ?? "");

  const result = await setupInitialAdmin({ name, email, phone, password });
  if (!result.ok) {
    await recordAuditEvent({
      actorRole: "anonymous",
      actorId: getClientIp(req),
      action: "ADMIN_SETUP",
      target: "admin",
      outcome: "denied",
      detail: result.error,
    });
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status }
    );
  }

  const smtpUser = sanitizeText(parsed.data.smtpUser ?? "", 160);
  const smtpPass = sanitizeText(parsed.data.smtpPass ?? "", 160);
  if (smtpUser || smtpPass) {
    await writeConfig({
      ...(smtpUser ? { smtpUser } : {}),
      ...(smtpPass ? { smtpPass } : {}),
    });
  }

  await recordAuditEvent({
    actorRole: "admin",
    actorId: "admin",
    action: "ADMIN_SETUP",
    target: "admin",
    outcome: "success",
    detail: `Initialized Super Admin (${result.adminName})`,
  });

  const res = NextResponse.json({
    ok: true,
    session: {
      id: "admin",
      role: "admin",
      name: result.adminName,
      verifiedContact: email || phone,
    },
  });
  const now = Date.now();
  await issueSessionCookie(res, req, {
    sub: "admin",
    role: "admin",
    name: result.adminName,
    verifiedContact: email || phone,
    tokenVersion: result.tokenVersion,
    iat: now,
    exp: now + 1000 * 60 * 60 * 8,
  });
  return res;
}
