import { NextResponse } from "next/server";
import { clearSessionCookie, getServerSession } from "@/lib/security/auth";
import { assertSameOrigin } from "@/lib/security/validate";
import { recordAuditEvent } from "@/lib/storage";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin logout blocked" },
      { status: 403 }
    );
  }

  const session = await getServerSession();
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

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, req);
  return res;
}
