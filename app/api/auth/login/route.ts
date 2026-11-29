import { NextResponse } from "next/server";
import {
  issueSessionCookie,
  verifyAdminLogin,
  verifyEvaluatorLogin,
} from "@/lib/security/auth";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { recordAuditEvent } from "@/lib/storage";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin login blocked" },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "auth-login",
    key: ip,
    maxRequests: 10,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    await recordAuditEvent({
      actorRole: "anonymous",
      actorId: ip,
      action: "RATE_LIMIT_BLOCK",
      target: "auth-login",
      outcome: "denied",
      detail: "Exceeded maximum login attempts",
    });
    return NextResponse.json(
      { ok: false, error: "Too many login attempts. Please wait before retrying." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: { role?: string; identifier?: string; password?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const role = body.role === "evaluator" ? "evaluator" : "admin";
  const password = String(body.password ?? "");

  if (role === "admin") {
    const auth = await verifyAdminLogin(password);
    if (!auth.ok || !auth.session) {
      await recordAuditEvent({
        actorRole: "anonymous",
        actorId: ip,
        action: "LOGIN_FAILED",
        target: "admin",
        outcome: "denied",
        detail: auth.error || "Invalid admin login attempt",
      });
      return NextResponse.json(
        { ok: false, error: auth.error || "Invalid credentials" },
        { status: 401 }
      );
    }

    await recordAuditEvent({
      actorRole: "admin",
      actorId: "admin",
      action: "LOGIN_SUCCESS",
      target: "admin",
      outcome: "success",
      detail: "Super Admin authenticated",
    });

    const res = NextResponse.json({
      ok: true,
      session: { id: auth.session.sub, role: auth.session.role, name: auth.session.name },
    });
    await issueSessionCookie(res, req, auth.session);
    return res;
  }

  const identifier = sanitizeText(body.identifier, 160);
  const evAuth = await verifyEvaluatorLogin(identifier, password);
  if (!evAuth.ok || !evAuth.session || !evAuth.evaluator) {
    await recordAuditEvent({
      actorRole: "anonymous",
      actorId: identifier || ip,
      action: "LOGIN_FAILED",
      target: "evaluator",
      outcome: "denied",
      detail: evAuth.error || "Invalid evaluator login attempt",
    });
    return NextResponse.json(
      { ok: false, error: evAuth.error || "Invalid credentials" },
      { status: 401 }
    );
  }

  await recordAuditEvent({
    actorRole: "evaluator",
    actorId: evAuth.evaluator.id,
    action: "LOGIN_SUCCESS",
    target: evAuth.evaluator.id,
    outcome: "success",
    detail: `Evaluator ${evAuth.evaluator.name} signed in`,
  });

  const res = NextResponse.json({
    ok: true,
    session: {
      id: evAuth.session.sub,
      role: evAuth.session.role,
      name: evAuth.session.name,
    },
    evaluator: evAuth.evaluator,
  });
  await issueSessionCookie(res, req, evAuth.session);
  return res;
}
