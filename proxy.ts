import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "hackeval_session";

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

function buildPublicUrl(request: NextRequest, targetPath: string): URL {
  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = fwdHost || request.headers.get("host")?.trim();
  if (host) {
    const fwdProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = fwdProto || request.nextUrl.protocol.replace(":", "") || "https";
    return new URL(targetPath, `${proto}://${host}`);
  }
  return new URL(targetPath, request.url);
}

/**
 * Next.js 16 edge gate: isolates students from staff portals (/admin, /evaluator) and protected APIs.
 * Full cryptographic HMAC + live AuthStore validation runs inside every route handler & SSR page.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const role = decodeSessionRole(request.cookies.get(SESSION_COOKIE)?.value);

  // Never let an authenticated student navigate into Admin or Teacher staff portals
  if (pathname.startsWith("/admin") || pathname.startsWith("/evaluator")) {
    if (role === "student") {
      return NextResponse.redirect(buildPublicUrl(request, "/"));
    }
    if (pathname.startsWith("/admin") && role === "evaluator") {
      return NextResponse.redirect(buildPublicUrl(request, "/evaluator"));
    }
    return NextResponse.next();
  }

  // Block unauthenticated or non-authorized role API calls early before reaching handlers
  if (
    pathname.startsWith("/api/admin") ||
    pathname === "/api/database" ||
    pathname.startsWith("/api/config") ||
    pathname.startsWith("/api/workflow") ||
    pathname === "/api/faculty-review"
  ) {
    if (!role) {
      return NextResponse.json(
        { ok: false, error: "Authentication required" },
        { status: 401 }
      );
    }
    if (role !== "admin") {
      return NextResponse.json(
        { ok: false, error: "Forbidden: Admin access only" },
        { status: 403 }
      );
    }
  }

  if (pathname.startsWith("/api/evaluator")) {
    if (!role) {
      return NextResponse.json(
        { ok: false, error: "Authentication required" },
        { status: 401 }
      );
    }
    if (role !== "evaluator") {
      return NextResponse.json(
        { ok: false, error: "Forbidden: Evaluator access only" },
        { status: 403 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/evaluator/:path*",
    "/api/admin/:path*",
    "/api/evaluator/:path*",
    "/api/database",
    "/api/config/:path*",
    "/api/workflow/:path*",
    "/api/workflow-json",
    "/api/faculty-review",
  ],
};
