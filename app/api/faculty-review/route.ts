import { NextResponse } from "next/server";
import { approveFacultyReview } from "@/lib/evaluator/runner";
import { requireApiAuth } from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import {
  clampFiniteScore,
  isValidTeamId,
  sanitizeText,
} from "@/lib/security/validate";

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody<{
    teamId?: string;
    facultyAdjustedScore?: number | string;
    reviewer?: string;
    facultyComments?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;
  const teamId = sanitizeText(body.teamId, 32);
  const score = clampFiniteScore(body.facultyAdjustedScore, 0, 100);
  if (!isValidTeamId(teamId) || score === null) {
    return NextResponse.json(
      {
        ok: false,
        error: "Valid teamId and facultyAdjustedScore (0-100) are required",
      },
      { status: 400 }
    );
  }

  try {
    const database = await approveFacultyReview({
      teamId,
      facultyAdjustedScore: score,
      reviewer: sanitizeText(body.reviewer || auth.session.name || "Faculty Admin", 100),
      facultyComments: sanitizeText(body.facultyComments ?? "", 1500),
      actorId: auth.session.sub,
    });
    return NextResponse.json({ ok: true, database });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Review approval failed",
      },
      { status: 404 }
    );
  }
}
