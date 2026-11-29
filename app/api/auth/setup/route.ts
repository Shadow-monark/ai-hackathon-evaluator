import { NextResponse } from "next/server";
import {
  issueSessionCookie,
  setupInitialAdmin,
} from "@/lib/security/auth";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { recordAuditEvent } from "@/lib/storage";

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

  let body: { name?: string; password?: string };
  try {
    body = (await req.json()) as { name?: string; password?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const name = sanitizeText(body.name || "Super Admin", 80);
  const password = String(body.password ?? "");

  const result = await setupInitialAdmin({ name, password });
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

  await recordAuditEvent({
    actorRole: "admin",
    actorId: "admin",
    action: "ADMIN_SETUP",
    target: "admin",
    outcome: "success",
    detail: `Initialized Super Admin account (${result.adminName})`,
  });

  const res = NextResponse.json({
    ok: true,
    session: { id: "admin", role: "admin", name: result.adminName },
  });
  const now = Date.now();
  await issueSessionCookie(res, req, {
    sub: "admin",
    role: "admin",
    name: result.adminName,
    tokenVersion: result.tokenVersion,
    iat: now,
    exp: now + 1000 * 60 * 60 * 8,
  });
  return res;
}
