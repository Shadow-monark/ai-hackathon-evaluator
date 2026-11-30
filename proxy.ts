import { NextResponse, type NextRequest } from "next/server";

const ADMIN_SESSION_COOKIE = "hackeval_admin_session";
const STUDENT_SESSION_COOKIE = "hackeval_student_session";
const LEGACY_SESSION_COOKIE = "hackeval_session";

function decodeSessionRole(rawToken: string | undefined): string | null {
  if (!rawToken) return null;
  const dotIdx = rawToken.indexOf(".");
  if (dotIdx <= 0) return null;
  try {
    const b64 = rawToken.slice(0, dotIdx).replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded)) as { role?: unknown; exp?: unknown };
    if (
      typeof parsed.exp === "number" &&
      parsed.exp > Date.now() &&
      typeof parsed.role === "string"
    ) {
      return parsed.role;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Next.js 16 edge gate: keeps Student and Admin portals independent while locking Admin APIs.
 * Full cryptographic HMAC + live AuthStore validation runs inside every route handler & SSR page.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const adminCookieRole = decodeSessionRole(
    request.cookies.get(ADMIN_SESSION_COOKIE)?.value
  );
  const studentCookieRole = decodeSessionRole(
    request.cookies.get(STUDENT_SESSION_COOKIE)?.value
  );
  const legacyRole = decodeSessionRole(
    request.cookies.get(LEGACY_SESSION_COOKIE)?.value
  );

  const hasAdminCookieRole = adminCookieRole
    ? adminCookieRole === "admin"
    : legacyRole === "admin";

  // Admin portal (/admin) renders its own independent login/setup gate even when a student cookie exists.
  if (pathname.startsWith("/admin")) {
    return NextResponse.next();
  }

  // Block unauthenticated or non-admin API calls early before reaching handlers
  if (
    pathname.startsWith("/api/admin") ||
    pathname === "/api/database" ||
    pathname.startsWith("/api/config") ||
    pathname.startsWith("/api/workflow") ||
    pathname === "/api/workflow-json" ||
    pathname === "/api/faculty-review"
  ) {
    if (!hasAdminCookieRole) {
      if (adminCookieRole || studentCookieRole || legacyRole) {
        return NextResponse.json(
          { ok: false, error: "Forbidden: Admin access only" },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { ok: false, error: "Authentication required" },
        { status: 401 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/api/admin/:path*",
    "/api/database",
    "/api/config/:path*",
    "/api/workflow/:path*",
    "/api/workflow-json",
    "/api/faculty-review",
  ],
};
