import { NextResponse } from "next/server";
import { submitTeacherEvaluation } from "@/lib/evaluator/runner";
import {
  getPublicEvaluatorById,
  requireApiAuth,
} from "@/lib/security/auth";
import {
  clampFiniteScore,
  isValidTeamId,
  sanitizeText,
} from "@/lib/security/validate";
import { appendAuditLog, mutateDatabase, readDatabase } from "@/lib/storage";
import type { TeacherRecommendation } from "@/lib/types";

const ALLOWED_RECOMMENDATIONS = new Set<TeacherRecommendation>([
  "Approve",
  "Needs Revision",
  "Flag Plagiarism / Incomplete",
]);

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(req, ["evaluator"]);
  if (!auth.ok) return auth.response;

  let body: { teamId?: string };
  try {
    body = (await req.json()) as { teamId?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const teamId = sanitizeText(body.teamId, 32);
  if (!isValidTeamId(teamId)) {
    return NextResponse.json(
      { ok: false, error: "Valid teamId required" },
      { status: 400 }
    );
  }

  const outcome = await mutateDatabase((db) => {
    const idx = db.assignments.findIndex(
      (a) => a.teamId === teamId && a.evaluatorId === auth.session.sub
    );
    if (idx === -1) {
      appendAuditLog(db, {
        actorRole: "evaluator",
        actorId: auth.session.sub,
        action: "EVALUATOR_IDOR_DENIED",
        target: teamId,
        outcome: "denied",
        detail: `Evaluator ${auth.session.sub} attempted to access unassigned team ${teamId}`,
      });
      return null;
    }
    if (db.assignments[idx].status === "Assigned") {
      db.assignments[idx] = {
        ...db.assignments[idx],
        status: "In Progress",
        updatedAt: new Date().toISOString(),
      };
    }
    return db.assignments[idx];
  });

  if (!outcome) {
    return NextResponse.json(
      { ok: false, error: "Forbidden: this team is not assigned to you" },
      { status: 403 }
    );
  }
  return NextResponse.json({ ok: true, assignment: outcome });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["evaluator"]);
  if (!auth.ok) return auth.response;

  const evaluator = await getPublicEvaluatorById(auth.session.sub);
  if (!evaluator || !evaluator.active) {
    return NextResponse.json(
      { ok: false, error: "Evaluator account inactive" },
      { status: 403 }
    );
  }

  let body: {
    teamId?: string;
    deploymentScore?: number | string;
    frontendScore?: number | string;
    backendScore?: number | string;
    evidenceScore?: number | string;
    promptScore?: number | string;
    recommendation?: string;
    strengths?: string;
    improvements?: string;
    comments?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const teamId = sanitizeText(body.teamId, 32);
  if (!isValidTeamId(teamId)) {
    return NextResponse.json(
      { ok: false, error: "Valid teamId required" },
      { status: 400 }
    );
  }

  // Verify assignment BEFORE accepting score input (IDOR guard)
  const dbCheck = await readDatabase();
  const isAssigned = dbCheck.assignments.some(
    (a) => a.teamId === teamId && a.evaluatorId === evaluator.id
  );
  if (!isAssigned) {
    await mutateDatabase((db) => {
      appendAuditLog(db, {
        actorRole: "evaluator",
        actorId: evaluator.id,
        action: "EVALUATOR_IDOR_DENIED",
        target: teamId,
        outcome: "denied",
        detail: `Evaluator ${evaluator.id} attempted to grade unassigned team ${teamId}`,
      });
    });
    return NextResponse.json(
      { ok: false, error: "Forbidden: team is not assigned to you" },
      { status: 403 }
    );
  }

  const deploymentScore = clampFiniteScore(body.deploymentScore, 0, 20);
  const frontendScore = clampFiniteScore(body.frontendScore, 0, 20);
  const backendScore = clampFiniteScore(body.backendScore, 0, 25);
  const evidenceScore = clampFiniteScore(body.evidenceScore, 0, 15);
  const promptScore = clampFiniteScore(body.promptScore, 0, 20);

  if (
    deploymentScore === null ||
    frontendScore === null ||
    backendScore === null ||
    evidenceScore === null ||
    promptScore === null
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "All 5 rubric scores must be valid numbers within bounds: Deploy(0-20), FE(0-20), BE(0-25), Evidence(0-15), Prompt(0-20)",
      },
      { status: 422 }
    );
  }

  const rec = String(body.recommendation ?? "").trim() as TeacherRecommendation;
  if (!ALLOWED_RECOMMENDATIONS.has(rec)) {
    return NextResponse.json(
      { ok: false, error: "Invalid evaluation recommendation option" },
      { status: 422 }
    );
  }

  try {
    const result = await submitTeacherEvaluation({
      teamId,
      evaluatorId: evaluator.id,
      evaluatorName: evaluator.name,
      deploymentScore,
      frontendScore,
      backendScore,
      evidenceScore,
      promptScore,
      recommendation: rec,
      strengths: sanitizeText(body.strengths, 1500),
      improvements: sanitizeText(body.improvements, 1500),
      comments: sanitizeText(body.comments, 1500),
    });

    const assignments = result.database.assignments.filter(
      (a) => a.evaluatorId === evaluator.id
    );
    const allowedIds = new Set(assignments.map((a) => a.teamId));

    return NextResponse.json({
      ok: true,
      evaluation: result.evaluation,
      workspace: {
        evaluator,
        assignments,
        teams: result.database.submissions.filter((s) =>
          allowedIds.has(s.Team_ID)
        ),
        myEvaluations: result.database.teacherEvaluations.filter(
          (ev) => ev.evaluatorId === evaluator.id && allowedIds.has(ev.teamId)
        ),
        availableReportTeamIds: result.database.submissions
          .filter(
            (s) =>
              allowedIds.has(s.Team_ID) && Boolean(result.database.reports[s.Team_ID])
          )
          .map((s) => s.Team_ID),
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to save evaluation",
      },
      { status: 400 }
    );
  }
}
