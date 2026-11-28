import { NextResponse } from "next/server";
import { validateSubmission } from "@/lib/evaluator/validation";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";
import { mutateDatabase, readConfig } from "@/lib/storage";
import type { SubmissionInput, SubmissionRow } from "@/lib/types";

export async function POST(req: Request) {
  let payload: Partial<SubmissionInput> & { allowIncomplete?: boolean };
  try {
    payload = (await req.json()) as Partial<SubmissionInput> & {
      allowIncomplete?: boolean;
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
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

  const now = new Date().toISOString();
  const saved = await mutateDatabase(async (db) => {
    const existingIdx = db.submissions.findIndex((s) => s.Team_ID === teamId);
    const prev = existingIdx >= 0 ? db.submissions[existingIdx] : null;
    const version =
      String(payload.Submission_Version ?? "").trim() ||
      (prev ? String(Number(prev.Submission_Version || 1) + 1) : "1");

    const row: SubmissionRow = {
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
    return row;
  });

  // Optional forwarding to n8n webhook if configured
  let n8nForwarded = false;
  let n8nWarning = "";
  const cfg = await readConfig();
  if (cfg.n8nWebhookUrl) {
    try {
      const res = await fetch(cfg.n8nWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(saved),
      });
      n8nForwarded = res.ok;
      if (!res.ok) {
        n8nWarning = `n8n webhook returned HTTP ${res.status}`;
      }
    } catch (err) {
      n8nWarning = `n8n webhook unreachable: ${err instanceof Error ? err.message : "error"}`;
    }
  }

  return NextResponse.json(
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
}

export async function PATCH(req: Request) {
  let body: { teamId?: string; status?: string };
  try {
    body = (await req.json()) as { teamId?: string; status?: string };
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
    return db.submissions[idx];
  });

  if (!updated) {
    return NextResponse.json({ ok: false, error: "Team not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, submission: updated });
}
