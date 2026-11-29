import { NextResponse } from "next/server";
import { runWorkflowBatch } from "@/lib/evaluator/runner";
import { requireApiAuth } from "@/lib/security/auth";
import { isValidTeamId, sanitizeText } from "@/lib/security/validate";

export const maxDuration = 60;

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => ({}))) as { teamId?: string };
  const teamId = body.teamId ? sanitizeText(body.teamId, 32) : undefined;
  if (teamId && !isValidTeamId(teamId)) {
    return NextResponse.json(
      { ok: false, error: "Invalid teamId parameter" },
      { status: 400 }
    );
  }

  try {
    const result = await runWorkflowBatch({
      teamId,
      actorId: auth.session.sub,
    });
    return NextResponse.json({
      ok: true,
      runLog: result.runLog,
      database: result.database,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Workflow execution failed",
      },
      { status: 500 }
    );
  }
}
