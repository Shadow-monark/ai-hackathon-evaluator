import { NextResponse } from "next/server";
import { validateSubmission } from "@/lib/evaluator/validation";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";
import { runWorkflowBatch } from "@/lib/evaluator/runner";
import {
  appendAuditLog,
  mutateDatabase,
  readConfig,
  readDatabase,
  toPublicLeaderboard,
  toStudentSafeSubmission,
} from "@/lib/storage";
import {
  registerOrVerifyTeamPasscode,
  requireApiAuth,
} from "@/lib/security/auth";
import { parseJsonBody } from "@/lib/security/http";
import { assertSafeExternalUrl, safeExternalFetch } from "@/lib/security/network";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import type { SubmissionInput, SubmissionRow } from "@/lib/types";

export const maxDuration = 60;

export async function GET() {
  const db = await readDatabase();
  return NextResponse.json({
    ok: true,
    leaderboard: toPublicLeaderboard(db),
    submittedCount: db.submissions.length,
  });
}

export async function POST(req: Request) {
  // Require OTP-verified Student session (or Admin) before accepting submissions
  const auth = await requireApiAuth(req, ["student", "admin"]);
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    scope: "student-submit",
    key: `${auth.session.sub}:${ip}`,
    maxRequests: 15,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many submissions. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const parsed = await parseJsonBody<
    Partial<SubmissionInput> & { teamPasscode?: string; allowIncomplete?: boolean }
  >(req);
  if (!parsed.ok) return parsed.response;

  const payload = parsed.data;
  if (payload.allowIncomplete && auth.session.role !== "admin") {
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
  const prevTeam = currentDb.submissions.find((s) => s.Team_ID === teamId) ?? null;
  const callerContact = auth.session.verifiedContact || auth.session.sub;
  const callerContactNorm = callerContact.trim().toLowerCase();
  const prevOwnerNorm = (prevTeam?.Owner_Contact || "").trim().toLowerCase();

  if (
    prevTeam &&
    auth.session.role !== "admin" &&
    prevOwnerNorm &&
    prevOwnerNorm !== callerContactNorm
  ) {
    await mutateDatabase((db) => {
      appendAuditLog(db, {
        actorRole: auth.session.role,
        actorId: callerContact,
        action: "TEAM_HIJACK_BLOCKED",
        target: teamId,
        outcome: "denied",
        detail: `Verified contact ${callerContact} attempted to overwrite ${teamId}`,
      });
    });
    return NextResponse.json(
      {
        ok: false,
        error: "Forbidden: this Team ID belongs to another verified student account",
      },
      { status: 403 }
    );
  }

  const passcode = String(payload.teamPasscode ?? "").trim();
  const isVerifiedOwner =
    Boolean(prevTeam) &&
    auth.session.role === "student" &&
    Boolean(prevOwnerNorm) &&
    prevOwnerNorm === callerContactNorm;

  if (passcode) {
    const passcodeCheck = await registerOrVerifyTeamPasscode({
      teamId,
      passcode,
      isExistingTeam: Boolean(prevTeam),
      isAdminOverride: auth.session.role === "admin" || isVerifiedOwner,
    });
    if (!passcodeCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: passcodeCheck.error || "Team passcode verification failed",
        },
        { status: prevTeam ? 403 : 422 }
      );
    }
  } else if (prevTeam && auth.session.role !== "admin" && !isVerifiedOwner) {
    return NextResponse.json(
      {
        ok: false,
        error: "Team Access Passcode is required for existing teams",
      },
      { status: 403 }
    );
  }

  const now = new Date().toISOString();
  const saved = await mutateDatabase(async (db) => {
    const existingIdx = db.submissions.findIndex((s) => s.Team_ID === teamId);
    const prev = existingIdx >= 0 ? db.submissions[existingIdx] : null;
    const version = prev ? String(Number(prev.Submission_Version || 1) + 1) : "1";

    const row: SubmissionRow = {
      ...check.submission,
      Team_ID: teamId,
      Submission_Version: version,
      Submission_ID: `${teamId}_v${version}`,
      Owner_Contact: prev?.Owner_Contact || callerContact,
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
    };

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
      actorRole: auth.session.role,
      actorId: callerContact,
      action: prev ? "TEAM_RESUBMITTED" : "TEAM_SUBMITTED",
      target: row.Submission_ID,
      outcome: "success",
      detail: `${row.Team_Name} queued ${row.Project_Title}`,
    });

    return row;
  });

  // Run automated GitHub & live deployment audit (plus Gemini AI if configured) immediately on valid submit
  let latestSubmission = saved;
  let hasReport = false;
  let evaluatedNow = false;
  if (!payload.allowIncomplete) {
    try {
      const batch = await runWorkflowBatch({
        teamId: saved.Team_ID,
        actorId: callerContact,
      });
      const updatedRow = batch.database.submissions.find(
        (s) => s.Team_ID === saved.Team_ID
      );
      if (updatedRow) {
        latestSubmission = updatedRow;
        evaluatedNow = true;
      }
      hasReport = Boolean(batch.database.reports[saved.Team_ID]);
    } catch {
      // Non-fatal: submission stays saved as Pending so Admin can retry anytime
    }
  }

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
          body: JSON.stringify(latestSubmission),
        },
        7000,
        { allowLocalhost: true, maxRedirects: 1 }
      );
      n8nForwarded = res.ok;
      if (!res.ok) n8nWarning = `n8n webhook returned HTTP ${res.status}`;
    } catch (err) {
      n8nWarning = `n8n webhook unreachable: ${err instanceof Error ? err.message : "error"}`;
    }
  }

  return NextResponse.json(
    {
      ok: true,
      submission:
        auth.session.role === "admin"
          ? latestSubmission
          : toStudentSafeSubmission(latestSubmission),
      hasReport,
      evaluatedNow,
      validation_status: check.validation_status,
      issues: check.issues,
      estimatedTokens: check.total_tokens,
      n8nForwarded,
      n8nWarning,
    },
    { status: 201 }
  );
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody<{ teamId?: string }>(req);
  if (!parsed.ok) return parsed.response;

  const teamId = String(parsed.data.teamId ?? "").trim();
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
