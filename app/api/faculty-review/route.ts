import { NextResponse } from "next/server";
import { approveFacultyReview } from "@/lib/evaluator/runner";

export async function POST(req: Request) {
  let body: {
    teamId?: string;
    facultyAdjustedScore?: number | string;
    reviewer?: string;
    facultyComments?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const teamId = String(body.teamId ?? "").trim();
  const score = Number(body.facultyAdjustedScore);
  if (!teamId || !Number.isFinite(score) || score < 0 || score > 100) {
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
      reviewer: String(body.reviewer ?? "Faculty Admin"),
      facultyComments: String(body.facultyComments ?? ""),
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
