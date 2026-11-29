import { NextResponse } from "next/server";
import {
  getPublicEvaluatorById,
  requireApiAuth,
} from "@/lib/security/auth";
import { readDatabase } from "@/lib/storage";
import type { EvaluatorWorkspacePayload } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ["evaluator"]);
  if (!auth.ok) return auth.response;

  const [evaluator, db] = await Promise.all([
    getPublicEvaluatorById(auth.session.sub),
    readDatabase(),
  ]);
  if (!evaluator || !evaluator.active) {
    return NextResponse.json(
      { ok: false, error: "Evaluator account inactive or removed" },
      { status: 403 }
    );
  }

  // IDOR protection: strictly filter teams, assignments, evaluations & reports to this evaluator ONLY
  const assignments = db.assignments.filter(
    (a) => a.evaluatorId === evaluator.id
  );
  const allowedTeamIds = new Set(assignments.map((a) => a.teamId));
  const teams = db.submissions.filter((s) => allowedTeamIds.has(s.Team_ID));
  const myEvaluations = db.teacherEvaluations.filter(
    (ev) => ev.evaluatorId === evaluator.id && allowedTeamIds.has(ev.teamId)
  );
  const availableReportTeamIds = teams
    .filter((t) => Boolean(db.reports[t.Team_ID]))
    .map((t) => t.Team_ID);

  const workspace: EvaluatorWorkspacePayload = {
    evaluator,
    assignments,
    teams,
    myEvaluations,
    availableReportTeamIds,
  };

  return NextResponse.json({ ok: true, workspace });
}
