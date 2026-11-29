import { NextResponse } from "next/server";
import {
  clearTeamPasscodesForReset,
  requireApiAuth,
} from "@/lib/security/auth";
import {
  clearAllDatabase,
  readConfig,
  readDatabase,
  toPublicConfigStatus,
} from "@/lib/storage";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const [database, cfg] = await Promise.all([readDatabase(), readConfig()]);

  return NextResponse.json({
    ok: true,
    database,
    config: toPublicConfigStatus(cfg),
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action === "clear-database") {
    await clearTeamPasscodesForReset();
    const [database, cfg] = await Promise.all([
      clearAllDatabase(auth.session.sub),
      readConfig(),
    ]);
    return NextResponse.json({
      ok: true,
      database,
      config: toPublicConfigStatus(cfg),
    });
  }

  return NextResponse.json(
    { ok: false, error: "Unsupported database action" },
    { status: 400 }
  );
}
