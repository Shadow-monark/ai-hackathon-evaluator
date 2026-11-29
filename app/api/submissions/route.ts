import { NextResponse } from "next/server";
import { validateSubmission } from "@/lib/evaluator/validation";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";
import {
  appendAuditLog,
  mutateDatabase,
  readConfig,
  readDatabase,
  syncAssignedEvaluatorsOnSubmission,
  toPublicLeaderboard,
} from "@/lib/storage";
import {
  createStudentSessionPayload,
  getServerSession,
  issueSessionCookie,
  registerOrVerifyTeamPasscode,
  requireApiAuth,
} from "@/lib/security/auth";
import { assertSafeExternalUrl, safeExternalFetch } from "@/lib/security/network";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { assertSameOrigin } from "@/lib/security/validate";
import type { SubmissionInput, SubmissionRow } from "@/lib/types";

export async function GET() {
  const db = await readDatabase();
  return NextResponse.json({
    ok: true,
    leaderboard: toPublicLeaderboard(db),
    submittedCount: db.submissions.length,
  });
}

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Cross-origin submission blocked" },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "student-submit",
    key: ip,
    maxRequests: 15,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many submissions from your connection. Try again soon." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let payload: Partial<SubmissionInput> & {
    teamPasscode?: string;
    allowIncomplete?: boolean;
  };
  try {
    payload = (await req.json()) as typeof payload;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const session = await getServerSession();
  if (payload.allowIncomplete && session?.role !== "admin") {
    return NextResponse.json(
      { ok: false, error: "Incomplete submission bypass is forbidden" },
      { status: 403 }
    );
  }

  const teamId = String(payload.Team_ID ?? "").trim();
  if (!teamId) {
    return NextResponse.json(
      {
        ok: false,
        error: "Team_ID is required to queue a submission",
        issues: ["Missing mandatory field: Team_ID"],
      },
      { status: 400 }
    );
  }

  const check = validateSubmission(payload, false);
  if (check.validation_status === "INCOMPLETE" && !payload.allowIncomplete) {
    return NextResponse.json(
      {
        ok: false,
        error: "Validation failed",
        validation_status: check.validation_status,
        issues: check.issues,
      },
      { status: 422 }
    );
  }

  if (check.submission.Live_Website_URL && !payload.allowIncomplete) {
    try {
      await assertSafeExternalUrl(check.submission.Live_Website_URL, {
        allowLocalhost: false,
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: "Invalid Live_Website_URL",
          issues: [
            err instanceof Error
              ? err.message
              : "Live_Website_URL rejected by SSRF policy",
          ],
        },
        { status: 422 }
      );
    }
  }

  const currentDb = await readDatabase();
  const isExistingTeam = currentDb.submissions.some(
    (s) => s.Team_ID === teamId
  );
  const passcode = String(payload.teamPasscode ?? "").trim();
  const isAuthorizedSession =
    session?.role === "admin" ||
    (session?.role === "student" && session.sub === teamId);

  const passcodeCheck = await registerOrVerifyTeamPasscode({
    teamId,
    passcode,
    isExistingTeam,
    isAdminOverride: isAuthorizedSession && !passcode,
  });

  if (!passcodeCheck.ok) {
    await mutateDatabase((db) => {
      appendAuditLog(db, {
        actorRole: session?.role ?? "anonymous",
        actorId: teamId,
        action: isExistingTeam ? "TEAM_RESUBMIT_DENIED" : "TEAM_SUBMIT_DENIED",
        target: teamId,
        outcome: "denied",
        detail: passcodeCheck.error || "Team passcode check failed",
      });
    });
    return NextResponse.json(
      {
        ok: false,
        error: passcodeCheck.error || "Team passcode verification failed",
      },
      { status: isExistingTeam ? 403 : 422 }
    );
  }

  const now = new Date().toISOString();
  const saved = await mutateDatabase(async (db) => {
    const existingIdx = db.submissions.findIndex((s) => s.Team_ID === teamId);
    const prev = existingIdx >= 0 ? db.submissions[existingIdx] : null;
    const version = prev ? String(Number(prev.Submission_Version || 1) + 1) : "1";

    const row: SubmissionRow = syncAssignedEvaluatorsOnSubmission(db, {
      ...check.submission,
      Team_ID: teamId,
      Submission_Version: version,
      Submission_ID: `${teamId}_v${version}`,
      Evaluation_Status: "Pending",
      Processing_Attempts: prev ? prev.Processing_Attempts : 0,
      QA_Status: "",
      QA_Issues: "",
      Last_Updated: now,
      Deployment_Score: "",
      Frontend_Score: "",
      Backend_Score: "",
      Evidence_Score: "",
      Prompt_Engineering_Score: "",
      Total_Score: "",
      Combined_CLEAR: "",
      Classification: "",
      Confidence: "",
      Frontend_CLEAR_JSON: "",
      Backend_CLEAR_JSON: "",
      Google_Docs_URL: "",
      PDF_Report_URL: "",
      Faculty_Adjusted_Score: "",
      AI_Engine_Used: "",
      Teacher_Avg_Score: "",
    });

    if (existingIdx >= 0) {
      db.submissions[existingIdx] = row;
    } else {
      db.submissions.unshift(row);
    }

    const { analytics, leaderboard } = computeAnalyticsAndLeaderboard(
      db.submissions
    );
    db.analytics.push(analytics);
    db.leaderboard = leaderboard;

    appendAuditLog(db, {
      actorRole: session?.role ?? "student",
      actorId: teamId,
      action: prev ? "TEAM_RESUBMITTED" : "TEAM_SUBMITTED",
      target: row.Submission_ID,
      outcome: "success",
      detail: `${row.Team_Name} queued ${row.Project_Title}`,
    });

    return row;
  });

  // Forward to SSRF-validated n8n webhook if configured
  let n8nForwarded = false;
  let n8nWarning = "";
  const cfg = await readConfig();
  if (cfg.n8nWebhookUrl) {
    try {
      const res = await safeExternalFetch(
        cfg.n8nWebhookUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(saved),
        },
        7000,
        { allowLocalhost: true, maxRedirects: 1 }
      );
      n8nForwarded = res.ok;
      if (!res.ok) {
        n8nWarning = `n8n webhook returned HTTP ${res.status}`;
      }
    } catch (err) {
      n8nWarning = `n8n webhook unreachable: ${err instanceof Error ? err.message : "error"}`;
    }
  }

  const res = NextResponse.json(
    {
      ok: true,
      submission: saved,
      validation_status: check.validation_status,
      issues: check.issues,
      estimatedTokens: check.total_tokens,
      n8nForwarded,
      n8nWarning,
    },
    { status: 201 }
  );

  // Set student cookie if caller isn't already logged in as Admin/Evaluator
  if (!session || session.role === "student") {
    const studentSession = await createStudentSessionPayload(
      saved.Team_ID,
      saved.Team_Name,
      passcodeCheck.version ?? 1
    );
    await issueSessionCookie(res, req, studentSession);
  }

  return res;
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  let body: { teamId?: string };
  try {
    body = (await req.json()) as { teamId?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const teamId = String(body.teamId ?? "").trim();
  if (!teamId) {
    return NextResponse.json({ ok: false, error: "teamId required" }, { status: 400 });
  }

  const updated = await mutateDatabase((db) => {
    const idx = db.submissions.findIndex((s) => s.Team_ID === teamId);
    if (idx === -1) return null;
    db.submissions[idx] = {
      ...db.submissions[idx],
      Evaluation_Status: "Retry Pending",
      Last_Updated: new Date().toISOString(),
    };
    const { analytics, leaderboard } = computeAnalyticsAndLeaderboard(db.submissions);
    db.analytics.push(analytics);
    db.leaderboard = leaderboard;
    appendAuditLog(db, {
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "SUBMISSION_REQUEUED",
      target: teamId,
      outcome: "success",
      detail: `Admin marked ${teamId} as Retry Pending`,
    });
    return db.submissions[idx];
  });

  if (!updated) {
    return NextResponse.json({ ok: false, error: "Team not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, submission: updated });
}
