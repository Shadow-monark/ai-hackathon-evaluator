import { NextResponse } from "next/server";
import { getServerSession, isAdminSetupRequired } from "@/lib/security/auth";
import type { UserRole } from "@/lib/types";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const roleParam = url.searchParams.get("role");
  const preferredRole: UserRole | undefined =
    roleParam === "admin" || roleParam === "student" ? roleParam : undefined;

  const [adminSession, studentSession, setupRequired] = await Promise.all([
    getServerSession("admin"),
    getServerSession("student"),
    isAdminSetupRequired(),
  ]);

  const activeSession =
    preferredRole === "admin"
      ? adminSession
      : preferredRole === "student"
        ? studentSession
        : adminSession ?? studentSession;

  return NextResponse.json({
    ok: true,
    setupRequired,
    authenticated: Boolean(activeSession),
    session: activeSession
      ? { id: activeSession.sub, role: activeSession.role, name: activeSession.name }
      : null,
    adminAuthenticated: Boolean(adminSession),
    studentAuthenticated: Boolean(studentSession),
  });
}
