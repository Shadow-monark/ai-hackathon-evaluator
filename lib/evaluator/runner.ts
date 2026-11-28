import crypto from "node:crypto";
import type {
  FacultyReviewRow,
  MasterDatabase,
  StepTrace,
  SubmissionRow,
  WorkflowRunLog,
} from "@/lib/types";
import {
  filterPendingBatch,
  validateSubmission,
} from "@/lib/evaluator/validation";
import {
  auditLiveWebsite,
  collectGitHubEvidence,
  computeDeterministicScores,
} from "@/lib/evaluator/evidence";
import {
  computeQaAndTotals,
  runEvaluators,
  synthesizeReport,
} from "@/lib/evaluator/ai-scoring";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";
import { mutateDatabase, readConfig } from "@/lib/storage";

function upsertByTeamId<T extends { Team_ID: string }>(
  list: T[],
  record: T
): void {
  const idx = list.findIndex((item) => item.Team_ID === record.Team_ID);
  if (idx >= 0) {
    list[idx] = record;
  } else {
    list.push(record);
  }
}

async function processSingleTeam(
  db: MasterDatabase,
  rawRow: SubmissionRow,
  steps: StepTrace[],
  cfg: Awaited<ReturnType<typeof readConfig>>
): Promise<"live-gemini" | "built-in-rubric"> {
  let engineMode: "live-gemini" | "built-in-rubric" = "built-in-rubric";
  const tStart = Date.now();

  // 05 - Validate Submission
  const validated = validateSubmission(rawRow, true);
  steps.push({
    node: `05 - Validate Submission (${rawRow.Team_ID})`,
    status: validated.validation_status === "VALID" ? "ok" : "warn",
    durationMs: Date.now() - tStart,
    detail:
      validated.validation_status === "VALID"
        ? `Valid (estimated ${validated.total_tokens} prompt tokens)`
        : validated.validation_issues_text,
  });

  // 06 - IF Valid -> false branch (07a / 07a2)
  if (validated.validation_status === "INCOMPLETE") {
    const now = new Date().toISOString();
    const updatedRow: SubmissionRow = {
      ...validated.submission,
      Evaluation_Status: "Incomplete",
      QA_Status: "MISSING_ITEMS_ALERT",
      QA_Issues: validated.validation_issues_text,
      Last_Updated: now,
    };
    upsertByTeamId(db.submissions, updatedRow);
    db.facultyReview.push({
      Team_ID: updatedRow.Team_ID,
      AI_Total_Score: "NOT SCORED",
      Faculty_Adjusted_Score: "",
      Review_Reason: validated.validation_issues_text,
      Evidence_Notes: `Incomplete Submission — Scoring Blocked | Team: ${updatedRow.Team_Name} | Project: ${updatedRow.Project_Title}`,
      Reviewer: "",
      Review_Status: "Missing Items Alert",
      Faculty_Comments: "",
      Updated_At: now,
    });
    steps.push({
      node: `07a/07a2 - Mark Incomplete & Log Missing Alert (${rawRow.Team_ID})`,
      status: "warn",
      durationMs: 1,
      detail: "Blocked scoring and logged Missing Items Alert to Faculty Review",
    });
    return engineMode;
  }

  // 07b - Mark Processing
  const processingRow: SubmissionRow = {
    ...validated.submission,
    Evaluation_Status: "Processing",
    Last_Updated: new Date().toISOString(),
  };
  upsertByTeamId(db.submissions, processingRow);
  steps.push({
    node: `07b - Mark Processing (${rawRow.Team_ID})`,
    status: "ok",
    durationMs: 1,
    detail: `Processing attempt #${processingRow.Processing_Attempts}`,
  });

  // 08/09/10 GitHub + 11 Website Audit
  const tEv = Date.now();
  const [{ accessible, evidence: repoEvidence }, websiteEvidence] =
    await Promise.all([
      collectGitHubEvidence(
        validated.gh_owner,
        validated.gh_repo,
        cfg.githubToken
      ),
      auditLiveWebsite(processingRow.Live_Website_URL, cfg.browserlessToken),
    ]);

  steps.push({
    node: `08-11 - GitHub & Live Website Audit (${rawRow.Team_ID})`,
    status: accessible || websiteEvidence.load_status === "loaded" ? "ok" : "warn",
    durationMs: Date.now() - tEv,
    detail: `GitHub: ${repoEvidence.repository_access} (${repoEvidence.files_inspected.length} files) | Website HTTP ${websiteEvidence.http_status} (${websiteEvidence.load_status})`,
  });

  // 12 - Build Evidence JSON
  const { deployment_score, evidence_score } = computeDeterministicScores(
    repoEvidence,
    accessible,
    websiteEvidence
  );
  steps.push({
    node: `12 - Build Evidence JSON (${rawRow.Team_ID})`,
    status: "ok",
    durationMs: 1,
    detail: `Deployment=${deployment_score}/20, Evidence=${evidence_score}/15`,
  });

  // 14a/14b/14c - Evaluators
  const tAi = Date.now();
  const evalOut = await runEvaluators({
    submission: processingRow,
    repoEvidence,
    websiteEvidence,
    geminiApiKey: cfg.geminiApiKey,
    geminiModel: cfg.geminiModel,
  });
  engineMode = evalOut.engineMode;
  steps.push({
    node: `14a/14b/14c - Evaluators (${rawRow.Team_ID})`,
    status: "ok",
    durationMs: Date.now() - tAi,
    detail: `Engine: ${evalOut.engineMode} | FE=${evalOut.frontend.frontend_score}/20, BE=${evalOut.backend.backend_score}/25 (${evalOut.backend.backend_status}), CLEAR=${evalOut.clear.combined_clear}/50`,
  });

  // 16 - Score Calculator & QA Check
  const qa = computeQaAndTotals({
    submission: processingRow,
    deployment_score,
    evidence_score,
    total_tokens: validated.total_tokens,
    fe: evalOut.frontend,
    be: evalOut.backend,
    cl: evalOut.clear,
  });
  steps.push({
    node: `16 - Score Calculator & QA Check (${rawRow.Team_ID})`,
    status: qa.QA_Status === "PASS" ? "ok" : "warn",
    durationMs: 1,
    detail: `Total=${qa.Total_Score}/100 (${qa.Classification}) | Confidence=${qa.Confidence} | QA=${qa.QA_Status}${qa.QA_Issues ? ` (${qa.QA_Issues})` : ""}`,
  });

  const now = new Date().toISOString();

  // 17 - IF QA Pass -> false branch (18a / 18b)
  if (qa.QA_Status !== "PASS") {
    db.facultyReview.push({
      Team_ID: processingRow.Team_ID,
      AI_Total_Score: qa.Total_Score,
      Faculty_Adjusted_Score: "",
      Review_Reason: qa.QA_Issues || `Low confidence: ${qa.Confidence}`,
      Evidence_Notes: `Classification: ${qa.Classification} | Confidence: ${qa.Confidence} | Repo: ${processingRow.GitHub_URL} | Live: ${processingRow.Live_Website_URL}`,
      Reviewer: "",
      Review_Status: "Pending Review",
      Faculty_Comments: "",
      Updated_At: now,
    });
    upsertByTeamId(db.submissions, {
      ...processingRow,
      Evaluation_Status: "Review Required",
      Deployment_Score: qa.Deployment_Score,
      Frontend_Score: qa.Frontend_Score,
      Backend_Score: qa.Backend_Score,
      Evidence_Score: qa.Evidence_Score,
      Prompt_Engineering_Score: qa.Prompt_Engineering_Score,
      Total_Score: qa.Total_Score,
      Combined_CLEAR: qa.Combined_CLEAR,
      Classification: qa.Classification,
      Confidence: qa.Confidence,
      Frontend_CLEAR_JSON: qa.Frontend_CLEAR_JSON,
      Backend_CLEAR_JSON: qa.Backend_CLEAR_JSON,
      QA_Status: qa.QA_Status,
      QA_Issues: qa.QA_Issues,
      Last_Updated: now,
    });
    steps.push({
      node: `18a/18b - Route to Faculty Review (${rawRow.Team_ID})`,
      status: "warn",
      durationMs: 1,
      detail: `Flagged Review Required: ${qa.QA_Issues}`,
    });
    return engineMode;
  }

  // 18c / 19 / 20-22 Report Synthesis & Persistence
  const tRep = Date.now();
  const report = await synthesizeReport({
    submission: processingRow,
    qa,
    fe: evalOut.frontend,
    be: evalOut.backend,
    cl: evalOut.clear,
    geminiApiKey: cfg.geminiApiKey,
    geminiModel: cfg.geminiModel,
  });
  db.reports[processingRow.Team_ID] = {
    teamId: processingRow.Team_ID,
    reportTitle: report.reportTitle,
    reportText: report.reportText,
    html: report.html,
    engineMode,
    generatedAt: now,
  };

  const reportUrl = `/api/reports/${encodeURIComponent(processingRow.Team_ID)}?format=html`;
  upsertByTeamId(db.submissions, {
    ...processingRow,
    Deployment_Score: qa.Deployment_Score,
    Frontend_Score: qa.Frontend_Score,
    Backend_Score: qa.Backend_Score,
    Evidence_Score: qa.Evidence_Score,
    Prompt_Engineering_Score: qa.Prompt_Engineering_Score,
    Total_Score: qa.Total_Score,
    Combined_CLEAR: qa.Combined_CLEAR,
    Classification: qa.Classification,
    Confidence: qa.Confidence,
    Frontend_CLEAR_JSON: qa.Frontend_CLEAR_JSON,
    Backend_CLEAR_JSON: qa.Backend_CLEAR_JSON,
    QA_Status: "PASS",
    QA_Issues: "",
    Evaluation_Status: "Evaluated",
    Google_Docs_URL: reportUrl,
    PDF_Report_URL: reportUrl,
    Last_Updated: now,
  });

  upsertByTeamId(db.aiEvaluations, {
    Team_ID: processingRow.Team_ID,
    Submission_ID: processingRow.Submission_ID,
    Total_Score: qa.Total_Score,
    Frontend_Score: qa.Frontend_Score,
    Backend_Score: qa.Backend_Score,
    Deployment_Score: qa.Deployment_Score,
    Evidence_Score: qa.Evidence_Score,
    Prompt_Engineering_Score: qa.Prompt_Engineering_Score,
    Confidence: qa.Confidence,
    QA_Status: "PASS",
    Full_Evaluation_JSON: qa.full_evaluation_payload,
    Last_Updated: now,
  });

  upsertByTeamId(db.clearAnalysis, {
    Team_ID: processingRow.Team_ID,
    Frontend_CLEAR_JSON: qa.Frontend_CLEAR_JSON,
    Backend_CLEAR_JSON: qa.Backend_CLEAR_JSON,
    Combined_CLEAR: qa.Combined_CLEAR,
    Prompt_Engineering_Score: qa.Prompt_Engineering_Score,
    Overall_Assessment: qa.Overall_Assessment,
    Last_Updated: now,
  });

  steps.push({
    node: `18c-23a2 - Generate Report & Update Tabs (${rawRow.Team_ID})`,
    status: "ok",
    durationMs: Date.now() - tRep,
    detail: `Saved report ${report.reportTitle} and updated Submissions, AI Evaluations & CLEAR Analysis`,
  });

  return engineMode;
}

export async function runWorkflowBatch(options?: {
  teamId?: string;
}): Promise<{ runLog: WorkflowRunLog; database: MasterDatabase }> {
  const cfg = await readConfig();
  const startedAt = new Date().toISOString();

  return mutateDatabase(async (db) => {
    const steps: StepTrace[] = [];
    const targetTeams = options?.teamId
      ? db.submissions.filter((s) => s.Team_ID === options.teamId)
      : filterPendingBatch(db.submissions, 5);

    steps.push({
      node: options?.teamId
        ? "03 - Target Single Team"
        : "03 - Filter Pending Batch",
      status: targetTeams.length > 0 ? "ok" : "skipped",
      durationMs: 1,
      detail:
        targetTeams.length > 0
          ? `Selected ${targetTeams.length} team(s): ${targetTeams.map((t) => t.Team_ID).join(", ")}`
          : "No Pending or Retry Pending submissions found",
    });

    let engineMode: "live-gemini" | "built-in-rubric" = cfg.geminiApiKey
      ? "live-gemini"
      : "built-in-rubric";

    for (const row of targetTeams) {
      engineMode = await processSingleTeam(db, row, steps, cfg);
    }

    // 24-27 Compute Analytics & Sort Leaderboard
    const tStats = Date.now();
    const { analytics, leaderboard } = computeAnalyticsAndLeaderboard(
      db.submissions
    );
    db.analytics.push(analytics);
    if (db.analytics.length > 30) {
      db.analytics = db.analytics.slice(-30);
    }
    db.leaderboard = leaderboard;

    steps.push({
      node: "24-27 - Compute Analytics & Update Leaderboard",
      status: "ok",
      durationMs: Date.now() - tStats,
      detail: `Submitted=${analytics.Total_Submitted}, Evaluated=${analytics.Total_Evaluated}, ReviewReq=${analytics.Total_Review_Required}, Avg=${analytics.Avg_Total_Score}`,
    });

    const runLog: WorkflowRunLog = {
      runId: crypto.randomUUID(),
      startedAt,
      finishedAt: new Date().toISOString(),
      trigger: options?.teamId ? "single-team" : "manual-batch",
      batchSize: targetTeams.length,
      processedTeams: targetTeams.map((t) => t.Team_ID),
      engineMode,
      steps,
    };
    db.runLogs.unshift(runLog);
    if (db.runLogs.length > 20) {
      db.runLogs = db.runLogs.slice(0, 20);
    }

    return { runLog, database: db };
  });
}

export async function approveFacultyReview(params: {
  teamId: string;
  facultyAdjustedScore: number;
  reviewer: string;
  facultyComments: string;
}): Promise<MasterDatabase> {
  return mutateDatabase(async (db) => {
    const now = new Date().toISOString();
    const subIdx = db.submissions.findIndex(
      (s) => s.Team_ID === params.teamId
    );
    if (subIdx === -1) {
      throw new Error(`Team '${params.teamId}' not found in Submissions`);
    }

    const existing = db.submissions[subIdx];
    const score = Math.max(0, Math.min(100, Number(params.facultyAdjustedScore)));
    let classification = "Poor";
    if (score >= 90) classification = "Excellent";
    else if (score >= 80) classification = "Very Good";
    else if (score >= 70) classification = "Good";
    else if (score >= 60) classification = "Satisfactory";
    else if (score >= 50) classification = "Needs Improvement";

    db.submissions[subIdx] = {
      ...existing,
      Faculty_Adjusted_Score: score,
      Classification: classification,
      Evaluation_Status: "Approved",
      QA_Status: "PASS",
      Last_Updated: now,
    };

    const reviewIdx = db.facultyReview.findIndex(
      (r) => r.Team_ID === params.teamId
    );
    const updatedReview: FacultyReviewRow = {
      Team_ID: params.teamId,
      AI_Total_Score:
        existing.Total_Score !== "" ? Number(existing.Total_Score) : "NOT SCORED",
      Faculty_Adjusted_Score: score,
      Review_Reason:
        reviewIdx >= 0
          ? db.facultyReview[reviewIdx].Review_Reason
          : existing.QA_Issues || "Manual Faculty Review",
      Evidence_Notes:
        reviewIdx >= 0
          ? db.facultyReview[reviewIdx].Evidence_Notes
          : `Repo: ${existing.GitHub_URL} | Live: ${existing.Live_Website_URL}`,
      Reviewer: params.reviewer.trim() || "Faculty Admin",
      Review_Status: "Approved",
      Faculty_Comments: params.facultyComments.trim(),
      Updated_At: now,
    };
    if (reviewIdx >= 0) {
      db.facultyReview[reviewIdx] = updatedReview;
    } else {
      db.facultyReview.push(updatedReview);
    }

    const { analytics, leaderboard } = computeAnalyticsAndLeaderboard(
      db.submissions
    );
    db.analytics.push(analytics);
    db.leaderboard = leaderboard;

    db.runLogs.unshift({
      runId: crypto.randomUUID(),
      startedAt: now,
      finishedAt: now,
      trigger: "faculty-sync",
      batchSize: 1,
      processedTeams: [params.teamId],
      engineMode: "built-in-rubric",
      steps: [
        {
          node: "Faculty Sync -> Submissions + Leaderboard",
          status: "ok",
          durationMs: 1,
          detail: `Approved ${params.teamId} with adjusted score ${score}/100 and recomputed Leaderboard`,
        },
      ],
    });

    return db;
  });
}
