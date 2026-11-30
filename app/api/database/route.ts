import { NextResponse } from "next/server";
import {
  clearTeamPasscodesForReset,
  listRegisteredStudentsForAdmin,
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

  const [database, cfg, students] = await Promise.all([
    readDatabase(),
    readConfig(),
    listRegisteredStudentsForAdmin(),
  ]);

  return NextResponse.json({
    ok: true,
    database,
    config: toPublicConfigStatus(cfg),
    students,
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action === "clear-database") {
    await clearTeamPasscodesForReset();
    const [database, cfg, students] = await Promise.all([
      clearAllDatabase(auth.session.sub),
      readConfig(),
      listRegisteredStudentsForAdmin(),
    ]);
    return NextResponse.json({
      ok: true,
      database,
      config: toPublicConfigStatus(cfg),
      students,
    });
  }

  return NextResponse.json(
    { ok: false, error: "Unsupported database action" },
    { status: 400 }
  );
}
