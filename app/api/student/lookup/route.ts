import { NextResponse } from "next/server";
import {
  createStudentSessionPayload,
  getServerSession,
  issueSessionCookie,
  verifyTeamPasscodeOnly,
} from "@/lib/security/auth";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin, sanitizeText } from "@/lib/security/validate";
import { readDatabase, recordAuditEvent } from "@/lib/storage";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin lookup blocked" },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "student-lookup",
    key: ip,
    maxRequests: 20,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many lookup requests. Please wait." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: { teamId?: string; teamPasscode?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const teamId = sanitizeText(body.teamId, 32);
  const teamPasscode = String(body.teamPasscode ?? "").trim();
  if (!teamId) {
    return NextResponse.json(
      { ok: false, error: "Team ID is required" },
      { status: 400 }
    );
  }

  const session = await getServerSession();
  const sessionMatchesTeam =
    session?.role === "admin" ||
    (session?.role === "student" && session.sub === teamId);

  let verifiedVersion = session?.tokenVersion ?? 1;
  if (!sessionMatchesTeam) {
    const passCheck = await verifyTeamPasscodeOnly(teamId, teamPasscode);
    if (!passCheck.ok) {
      await recordAuditEvent({
        actorRole: "anonymous",
        actorId: ip,
        action: "TEAM_LOOKUP_DENIED",
        target: teamId,
        outcome: "denied",
        detail: "Invalid Team ID or Team Access Passcode",
      });
      return NextResponse.json(
        { ok: false, error: "Invalid Team ID or Team Access Passcode" },
        { status: 401 }
      );
    }
    verifiedVersion = passCheck.version ?? 1;
  }

  const db = await readDatabase();
  const submission = db.submissions.find((s) => s.Team_ID === teamId);
  if (!submission) {
    return NextResponse.json(
      { ok: false, error: "Team submission not found" },
      { status: 404 }
    );
  }

  const teacherFeedback = db.teacherEvaluations
    .filter((ev) => ev.teamId === teamId)
    .map((ev) => ({
      evaluatorName: ev.evaluatorName,
      totalScore: ev.totalScore,
      recommendation: ev.recommendation,
      strengths: ev.strengths,
      improvements: ev.improvements,
      comments: ev.comments,
      submittedAt: ev.submittedAt,
    }));

  const assignedTeachers = db.assignments
    .filter((a) => a.teamId === teamId)
    .map((a) => ({
      evaluatorName: a.evaluatorName,
      status: a.status,
    }));

  const res = NextResponse.json({
    ok: true,
    submission,
    assignedTeachers,
    teacherFeedback,
    hasReport: Boolean(db.reports[teamId]),
  });

  if (!sessionMatchesTeam) {
    const studentSession = await createStudentSessionPayload(
      submission.Team_ID,
      submission.Team_Name,
      verifiedVersion
    );
    await issueSessionCookie(res, req, studentSession);
  }

  return res;
}
