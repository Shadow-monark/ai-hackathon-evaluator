import { NextResponse } from "next/server";
import {
  clearTeamPasscodesForReset,
  listPublicEvaluators,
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

  const [database, cfg, evaluators] = await Promise.all([
    readDatabase(),
    readConfig(),
    listPublicEvaluators(),
  ]);

  return NextResponse.json({
    ok: true,
    database,
    evaluators,
    config: toPublicConfigStatus(cfg),
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action === "clear-database") {
    await clearTeamPasscodesForReset();
    const database = await clearAllDatabase(auth.session.sub);
    const [cfg, evaluators] = await Promise.all([
      readConfig(),
      listPublicEvaluators(),
    ]);
    return NextResponse.json({
      ok: true,
      database,
      evaluators,
      config: toPublicConfigStatus(cfg),
    });
  }

  return NextResponse.json(
    { ok: false, error: "Unsupported database action" },
    { status: 400 }
  );
}
