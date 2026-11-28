import { NextResponse } from "next/server";
import { runWorkflowBatch } from "@/lib/evaluator/runner";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { teamId?: string };
  try {
    const result = await runWorkflowBatch(
      body.teamId ? { teamId: String(body.teamId).trim() } : undefined
    );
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
