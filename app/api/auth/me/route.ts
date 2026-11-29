import { NextResponse } from "next/server";
import { getServerSession, isAdminSetupRequired } from "@/lib/security/auth";

export async function GET() {
  const [session, setupRequired] = await Promise.all([
    getServerSession(),
    isAdminSetupRequired(),
  ]);
  return NextResponse.json({
    ok: true,
    setupRequired,
    authenticated: Boolean(session),
    session: session
      ? { id: session.sub, role: session.role, name: session.name }
      : null,
  });
}
