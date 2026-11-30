import { NextResponse } from "next/server";
import {
  requireApiAuth,
  verifyTeamPasscodeOnly,
} from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { sanitizeText } from "@/lib/security/validate";
import {
  findStudentOwnedTeams,
  isSubmissionOwnedByContact,
  readDatabase,
  recordAuditEvent,
  toStudentSafeSubmission,
} from "@/lib/storage";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ["student", "admin"]);
  if (!auth.ok) return auth.response;

  const db = await readDatabase();
  const callerContact = auth.session.verifiedContact || auth.session.sub;

  const teams =
    auth.session.role === "admin"
      ? db.submissions.map((sub) => ({
          submission: sub,
          hasReport: Boolean(db.reports[sub.Team_ID]),
        }))
      : findStudentOwnedTeams(db, callerContact);

  return NextResponse.json({
    ok: true,
    teams,
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["student", "admin"]);
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "student-lookup",
    key: `${auth.session.sub}:${ip}`,
    maxRequests: 20,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many lookup requests. Please wait." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const parsed = await parseJsonBody<{
    teamId?: string;
    teamPasscode?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const teamId = sanitizeText(parsed.data.teamId, 32);
  const teamPasscode = String(parsed.data.teamPasscode ?? "").trim();
  if (!teamId) {
    return NextResponse.json(
      { ok: false, error: "Team ID is required" },
      { status: 400 }
    );
  }

  const db = await readDatabase();
  const submission = db.submissions.find((s) => s.Team_ID === teamId);
  if (!submission) {
    return NextResponse.json(
      { ok: false, error: "Team submission not found" },
      { status: 404 }
    );
  }

  const callerContact = auth.session.verifiedContact || auth.session.sub;
  const isOwner =
    auth.session.role === "admin" ||
    isSubmissionOwnedByContact(submission, callerContact);

  if (!isOwner) {
    const passCheck = teamPasscode
      ? await verifyTeamPasscodeOnly(teamId, teamPasscode)
      : { ok: false };
    if (!passCheck.ok) {
      await recordAuditEvent({
        actorRole: auth.session.role,
        actorId: callerContact,
        action: "TEAM_LOOKUP_DENIED",
        target: teamId,
        outcome: "denied",
        detail: "Unauthorized lookup or incorrect Team Access Passcode",
      });
      return NextResponse.json(
        { ok: false, error: "Invalid Team ID owner or Team Access Passcode" },
        { status: 403 }
      );
    }
  }

  return NextResponse.json({
    ok: true,
    submission:
      auth.session.role === "admin"
        ? submission
        : toStudentSafeSubmission(submission),
    hasReport: Boolean(db.reports[teamId]),
  });
}
