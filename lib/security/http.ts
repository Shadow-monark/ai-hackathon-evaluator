import { NextResponse } from "next/server";

/**
 * Shared JSON request body parser for API route handlers (eliminates duplicated try/catch boilerplate).
 */
export async function parseJsonBody<T>(
  req: Request
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  try {
    const data = (await req.json()) as T;
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "JSON object payload expected" },
          { status: 400 }
        ),
      };
    }
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Invalid JSON payload" },
        { status: 400 }
      ),
    };
  }
}
