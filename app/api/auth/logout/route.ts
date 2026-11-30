import { NextResponse } from "next/server";
import { clearSessionCookie, getServerSession } from "@/lib/security/auth";
import { assertSameOrigin } from "@/lib/security/validate";
import { recordAuditEvent } from "@/lib/storage";
import type { UserRole } from "@/lib/types";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin logout blocked" },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as { role?: unknown };
  let targetRole: UserRole | undefined =
    body.role === "admin" || body.role === "student" ? body.role : undefined;

  if (!targetRole) {
    const referer = req.headers.get("referer");
    if (referer) {
      try {
        targetRole = new URL(referer).pathname.startsWith("/admin")
          ? "admin"
          : "student";
      } catch {
        targetRole = undefined;
      }
    }
  }

  const session = await getServerSession(targetRole);
  if (session) {
    await recordAuditEvent({
      actorRole: session.role,
      actorId: session.sub,
      action: "LOGOUT",
      target: session.sub,
      outcome: "success",
      detail: `Signed out (${session.role})`,
    });
  }

  const res = NextResponse.json({ ok: true, role: targetRole ?? null });
  clearSessionCookie(res, req, targetRole);
  return res;
}
