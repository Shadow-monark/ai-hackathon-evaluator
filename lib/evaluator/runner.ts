import crypto from "node:crypto";
import type {
  FacultyReviewRow,
  MasterDatabase,
  StepTrace,
  SubmissionRow,
  TeacherEvaluation,
  TeacherRecommendation,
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
  buildTeacherReport,
  classifyScore,
  computeQaAndTotals,
  runEvaluators,
  synthesizeReport,
} from "@/lib/evaluator/ai-scoring";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";
import {
  appendAuditLog,
  mutateDatabase,
  readConfig,
  syncAssignedEvaluatorsOnSubmission,
} from "@/lib/storage";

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

function upsertFacultyReview(db: MasterDatabase, record: FacultyReviewRow): void {
  const idx = db.facultyReview.findIndex((r) => r.Team_ID === record.Team_ID);
  if (idx >= 0) {
    db.facultyReview[idx] = record;
  } else {
    db.facultyReview.push(record);
  }
}

async function processSingleTeam(
  db: MasterDatabase,
  rawRow: SubmissionRow,
  steps: StepTrace[],
  cfg: Awaited<ReturnType<typeof readConfig>>
): Promise<"live-gemini" | "teacher-and-deterministic"> {
  let engineMode: "live-gemini" | "teacher-and-deterministic" =
    "teacher-and-deterministic";
  const tStart = Date.now();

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

  if (validated.validation_status === "INCOMPLETE") {
    const now = new Date().toISOString();
    const updatedRow: SubmissionRow = syncAssignedEvaluatorsOnSubmission(db, {
      ...validated.submission,
      Evaluation_Status: "Incomplete",
      QA_Status: "MISSING_ITEMS_ALERT",
      QA_Issues: validated.validation_issues_text,
      Last_Updated: now,
    });
    upsertByTeamId(db.submissions, updatedRow);
    upsertFacultyReview(db, {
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

  const processingRow: SubmissionRow = syncAssignedEvaluatorsOnSubmission(db, {
    ...validated.submission,
    Evaluation_Status: "Processing",
    Last_Updated: new Date().toISOString(),
  });
  upsertByTeamId(db.submissions, processingRow);
  steps.push({
    node: `07b - Mark Processing (${rawRow.Team_ID})`,
    status: "ok",
    durationMs: 1,
    detail: `Processing attempt #${processingRow.Processing_Attempts}`,
  });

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

  const repoEvidenceJson = JSON.stringify(repoEvidence);
  const websiteEvidenceJson = JSON.stringify(websiteEvidence);

  steps.push({
    node: `08-11 - GitHub & Live Website Audit (${rawRow.Team_ID})`,
    status:
      accessible || websiteEvidence.load_status === "loaded" ? "ok" : "warn",
    durationMs: Date.now() - tEv,
    detail: `GitHub: ${repoEvidence.repository_access} (${repoEvidence.files_inspected.length} files) | Website HTTP ${websiteEvidence.http_status} (${websiteEvidence.load_status})`,
  });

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

  const tAi = Date.now();
  const evalOut = await runEvaluators({
    submission: processingRow,
    repoEvidence,
    websiteEvidence,
    geminiApiKey: cfg.geminiApiKey,
    geminiModel: cfg.geminiModel,
  });
  engineMode = evalOut.engineMode;

  const now = new Date().toISOString();

  // If Gemini is unconfigured or errored: DO NOT invent fake AI scores!
  // Save real deterministic Deployment/Evidence/CLEAR metrics & route to assigned Teacher Evaluators.
  if (evalOut.status !== "ok") {
    const combinedClear = evalOut.clear.combined_clear;
    const promptScore = Number(((combinedClear / 50) * 20).toFixed(2));
    const feClearJson = JSON.stringify(evalOut.clear.frontend_clear);
    const beClearJson = JSON.stringify(evalOut.clear.backend_clear);
    const reason =
      evalOut.status === "not-configured"
        ? "Gemini API key not configured — deterministic GitHub/Deployment verification complete; awaiting Teacher Evaluator scoring"
        : `Live Gemini AI error (${evalOut.errorDetail ?? "unknown"}); routed to Teacher Evaluator scoring without fabricated AI scores`;

    steps.push({
      node: `14a/14b/14c - Evaluators (${rawRow.Team_ID})`,
      status: evalOut.status === "not-configured" ? "skipped" : "warn",
      durationMs: Date.now() - tAi,
      detail: evalOut.notes.join(" "),
    });

    const updatedSub: SubmissionRow = syncAssignedEvaluatorsOnSubmission(db, {
      ...processingRow,
      Evaluation_Status: "Review Required",
      Deployment_Score: deployment_score,
      Frontend_Score: "",
      Backend_Score: "",
      Evidence_Score: evidence_score,
      Prompt_Engineering_Score: promptScore,
      Total_Score: "",
      Combined_CLEAR: combinedClear,
      Classification: "Awaiting Teacher",
      Confidence: "",
      Frontend_CLEAR_JSON: feClearJson,
      Backend_CLEAR_JSON: beClearJson,
      QA_Status: "REVIEW_REQUIRED",
      QA_Issues: reason,
      AI_Engine_Used:
        evalOut.status === "not-configured" ? "not-configured" : "error",
      Repo_Evidence_JSON: repoEvidenceJson,
      Website_Evidence_JSON: websiteEvidenceJson,
      Last_Updated: now,
    });
    upsertByTeamId(db.submissions, updatedSub);

    upsertByTeamId(db.clearAnalysis, {
      Team_ID: processingRow.Team_ID,
      Frontend_CLEAR_JSON: feClearJson,
      Backend_CLEAR_JSON: beClearJson,
      Combined_CLEAR: combinedClear,
      Prompt_Engineering_Score: promptScore,
      Overall_Assessment: evalOut.clear.overall_assessment,
      Last_Updated: now,
    });

    upsertFacultyReview(db, {
      Team_ID: processingRow.Team_ID,
      AI_Total_Score: "NOT SCORED",
      Faculty_Adjusted_Score: "",
      Review_Reason: reason,
      Evidence_Notes: `Deployment: ${deployment_score}/20 | Evidence: ${evidence_score}/15 | Repo: ${processingRow.GitHub_URL} | Live: ${processingRow.Live_Website_URL}`,
      Reviewer: "",
      Review_Status: "Pending Review",
      Faculty_Comments: "",
      Updated_At: now,
    });

    steps.push({
      node: `18a/18b - Route to Assigned Teachers (${rawRow.Team_ID})`,
      status: "ok",
      durationMs: 1,
      detail:
        "Deterministic GitHub & deployment evidence saved; team ready for Teacher Evaluator scoring",
    });
    return engineMode;
  }

  // Live Gemini succeeded
  steps.push({
    node: `14a/14b/14c - Evaluators (${rawRow.Team_ID})`,
    status: "ok",
    durationMs: Date.now() - tAi,
    detail: `Engine: live-gemini | FE=${evalOut.frontend.frontend_score}/20, BE=${evalOut.backend.backend_score}/25 (${evalOut.backend.backend_status}), CLEAR=${evalOut.clear.combined_clear}/50`,
  });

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

  if (qa.QA_Status !== "PASS") {
    upsertFacultyReview(db, {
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
    upsertByTeamId(
      db.submissions,
      syncAssignedEvaluatorsOnSubmission(db, {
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
        AI_Engine_Used: "live-gemini",
        Repo_Evidence_JSON: repoEvidenceJson,
        Website_Evidence_JSON: websiteEvidenceJson,
        Last_Updated: now,
      })
    );
    steps.push({
      node: `18a/18b - Route to Faculty Review (${rawRow.Team_ID})`,
      status: "warn",
      durationMs: 1,
      detail: `Flagged Review Required: ${qa.QA_Issues}`,
    });
    return engineMode;
  }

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
    engineMode: "live-gemini",
    generatedAt: now,
  };

  const reportUrl = `/api/reports/${encodeURIComponent(processingRow.Team_ID)}?format=html`;
  upsertByTeamId(
    db.submissions,
    syncAssignedEvaluatorsOnSubmission(db, {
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
      AI_Engine_Used: "live-gemini",
      Repo_Evidence_JSON: repoEvidenceJson,
      Website_Evidence_JSON: websiteEvidenceJson,
      Last_Updated: now,
    })
  );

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
  actorId?: string;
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

    let engineMode: "live-gemini" | "teacher-and-deterministic" = cfg.geminiApiKey
      ? "live-gemini"
      : "teacher-and-deterministic";

    for (const row of targetTeams) {
      engineMode = await processSingleTeam(db, row, steps, cfg);
    }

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

    appendAuditLog(db, {
      actorRole: "admin",
      actorId: options?.actorId ?? "admin",
      action: "WORKFLOW_RUN",
      target: options?.teamId ?? "batch",
      outcome: "success",
      detail: `Processed ${targetTeams.length} team(s) using ${engineMode}`,
    });

    return { runLog, database: db };
  });
}

export async function approveFacultyReview(params: {
  teamId: string;
  facultyAdjustedScore: number;
  reviewer: string;
  facultyComments: string;
  actorId?: string;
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
    const classification = classifyScore(score);

    db.submissions[subIdx] = syncAssignedEvaluatorsOnSubmission(db, {
      ...existing,
      Faculty_Adjusted_Score: score,
      Classification: classification,
      Evaluation_Status: "Approved",
      QA_Status: "PASS",
      Last_Updated: now,
    });

    upsertFacultyReview(db, {
      Team_ID: params.teamId,
      AI_Total_Score:
        existing.Total_Score !== "" ? Number(existing.Total_Score) : "NOT SCORED",
      Faculty_Adjusted_Score: score,
      Review_Reason: existing.QA_Issues || "Manual Faculty Review",
      Evidence_Notes: `Repo: ${existing.GitHub_URL} | Live: ${existing.Live_Website_URL}`,
      Reviewer: params.reviewer.trim() || "Faculty Admin",
      Review_Status: "Approved",
      Faculty_Comments: params.facultyComments.trim(),
      Updated_At: now,
    });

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
      engineMode: "teacher-and-deterministic",
      steps: [
        {
          node: "Faculty Sync -> Submissions + Leaderboard",
          status: "ok",
          durationMs: 1,
          detail: `Approved ${params.teamId} with adjusted score ${score}/100 and recomputed Leaderboard`,
        },
      ],
    });

    appendAuditLog(db, {
      actorRole: "admin",
      actorId: params.actorId ?? "admin",
      action: "FACULTY_OVERRIDE_APPROVED",
      target: params.teamId,
      outcome: "success",
      detail: `Adjusted score set to ${score}/100 (${classification}) by ${params.reviewer.trim() || "Faculty Admin"}`,
    });

    return db;
  });
}

/**
 * Records a Teacher Evaluator's rubric assessment, updates team scores, report, and Leaderboard.
 */
export async function submitTeacherEvaluation(params: {
  teamId: string;
  evaluatorId: string;
  evaluatorName: string;
  deploymentScore: number;
  frontendScore: number;
  backendScore: number;
  evidenceScore: number;
  promptScore: number;
  recommendation: TeacherRecommendation;
  strengths: string;
  improvements: string;
  comments: string;
}): Promise<{
  evaluation: TeacherEvaluation;
  database: MasterDatabase;
}> {
  return mutateDatabase(async (db) => {
    const now = new Date().toISOString();
    const assignIdx = db.assignments.findIndex(
      (a) => a.teamId === params.teamId && a.evaluatorId === params.evaluatorId
    );
    if (assignIdx === -1) {
      throw new Error(
        `Team ${params.teamId} is not assigned to evaluator ${params.evaluatorId}`
      );
    }
    const subIdx = db.submissions.findIndex((s) => s.Team_ID === params.teamId);
    if (subIdx === -1) {
      throw new Error(`Submission '${params.teamId}' does not exist`);
    }

    const totalScore = Number(
      (
        params.deploymentScore +
        params.frontendScore +
        params.backendScore +
        params.evidenceScore +
        params.promptScore
      ).toFixed(2)
    );

    const recordId = `${params.teamId}::${params.evaluatorId}`;
    const evaluation: TeacherEvaluation = {
      id: recordId,
      teamId: params.teamId,
      evaluatorId: params.evaluatorId,
      evaluatorName: params.evaluatorName,
      deploymentScore: params.deploymentScore,
      frontendScore: params.frontendScore,
      backendScore: params.backendScore,
      evidenceScore: params.evidenceScore,
      promptScore: params.promptScore,
      totalScore,
      recommendation: params.recommendation,
      strengths: params.strengths,
      improvements: params.improvements,
      comments: params.comments,
      submittedAt: now,
    };

    const existingEvalIdx = db.teacherEvaluations.findIndex(
      (ev) => ev.id === recordId
    );
    if (existingEvalIdx >= 0) {
      db.teacherEvaluations[existingEvalIdx] = evaluation;
    } else {
      db.teacherEvaluations.push(evaluation);
    }

    db.assignments[assignIdx] = {
      ...db.assignments[assignIdx],
      status: "Evaluated",
      updatedAt: now,
    };

    const teamEvals = db.teacherEvaluations.filter(
      (ev) => ev.teamId === params.teamId
    );
    const mean = (vals: number[]) =>
      Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));

    const avgComponents = {
      deployment: mean(teamEvals.map((e) => e.deploymentScore)),
      frontend: mean(teamEvals.map((e) => e.frontendScore)),
      backend: mean(teamEvals.map((e) => e.backendScore)),
      evidence: mean(teamEvals.map((e) => e.evidenceScore)),
      prompt: mean(teamEvals.map((e) => e.promptScore)),
    };
    const avgTotal = mean(teamEvals.map((e) => e.totalScore));
    const classification = classifyScore(avgTotal);

    const existingSub = db.submissions[subIdx];
    const hasFlag = teamEvals.some(
      (e) => e.recommendation === "Flag Plagiarism / Incomplete"
    );
    const needsRevision = teamEvals.some(
      (e) => e.recommendation === "Needs Revision"
    );
    const nextStatus = hasFlag
      ? "Review Required"
      : needsRevision
        ? "Review Required"
        : "Approved";

    const reportUrl = `/api/reports/${encodeURIComponent(params.teamId)}?format=html`;
    const report = buildTeacherReport({
      submission: existingSub,
      evaluations: teamEvals,
      avgTotal,
      classification,
      avgComponents,
    });
    db.reports[params.teamId] = {
      teamId: params.teamId,
      reportTitle: report.reportTitle,
      reportText: report.reportText,
      html: report.html,
      engineMode:
        existingSub.AI_Engine_Used === "live-gemini"
          ? "live-gemini"
          : "teacher-and-deterministic",
      generatedAt: now,
    };

    const updatedSub = syncAssignedEvaluatorsOnSubmission(db, {
      ...existingSub,
      Deployment_Score:
        existingSub.Deployment_Score !== ""
          ? existingSub.Deployment_Score
          : avgComponents.deployment,
      Frontend_Score: avgComponents.frontend,
      Backend_Score: avgComponents.backend,
      Evidence_Score:
        existingSub.Evidence_Score !== ""
          ? existingSub.Evidence_Score
          : avgComponents.evidence,
      Prompt_Engineering_Score: avgComponents.prompt,
      Teacher_Avg_Score: avgTotal,
      Faculty_Adjusted_Score: nextStatus === "Approved" ? avgTotal : "",
      Total_Score:
        existingSub.Total_Score !== "" ? existingSub.Total_Score : avgTotal,
      Classification: classification,
      Evaluation_Status: nextStatus,
      QA_Status: nextStatus === "Approved" ? "PASS" : "REVIEW_REQUIRED",
      QA_Issues:
        nextStatus === "Approved"
          ? ""
          : `Teacher flagged (${params.recommendation}): ${params.comments || "See teacher remarks"}`,
      Google_Docs_URL: reportUrl,
      PDF_Report_URL: reportUrl,
      Last_Updated: now,
    });
    db.submissions[subIdx] = updatedSub;

    upsertFacultyReview(db, {
      Team_ID: params.teamId,
      AI_Total_Score:
        existingSub.AI_Engine_Used === "live-gemini" && existingSub.Total_Score !== ""
          ? Number(existingSub.Total_Score)
          : "NOT SCORED",
      Faculty_Adjusted_Score: avgTotal,
      Review_Reason: `Evaluated by ${teamEvals.map((e) => e.evaluatorName).join(", ")}`,
      Evidence_Notes: `Recommendation: ${params.recommendation} | Repo: ${existingSub.GitHub_URL}`,
      Reviewer: params.evaluatorName,
      Review_Status:
        nextStatus === "Approved" ? "Approved" : "Pending Review",
      Faculty_Comments: params.comments || params.improvements || "Evaluated",
      Updated_At: now,
    });

    const { analytics, leaderboard } = computeAnalyticsAndLeaderboard(
      db.submissions
    );
    db.analytics.push(analytics);
    db.leaderboard = leaderboard;

    db.runLogs.unshift({
      runId: crypto.randomUUID(),
      startedAt: now,
      finishedAt: now,
      trigger: "teacher-eval",
      batchSize: 1,
      processedTeams: [params.teamId],
      engineMode: "teacher-and-deterministic",
      steps: [
        {
          node: `Teacher Evaluation (${params.evaluatorId} -> ${params.teamId})`,
          status: nextStatus === "Approved" ? "ok" : "warn",
          durationMs: 1,
          detail: `${params.evaluatorName} scored ${totalScore}/100 (${params.recommendation}). Avg=${avgTotal}/100`,
        },
      ],
    });

    appendAuditLog(db, {
      actorRole: "evaluator",
      actorId: params.evaluatorId,
      action: "TEACHER_EVALUATION_SUBMITTED",
      target: params.teamId,
      outcome: "success",
      detail: `${params.evaluatorName} scored ${totalScore}/100 (${params.recommendation})`,
    });

    return { evaluation, database: db };
  });
}
