import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  filterPendingBatch,
  validateSubmission,
} from "@/lib/evaluator/validation";
import { computeDeterministicScores } from "@/lib/evaluator/evidence";
import {
  buildGeminiCandidateModels,
  computeQaAndTotals,
  runEvaluators,
} from "@/lib/evaluator/ai-scoring";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";
import {
  createEmptyDatabase,
  findStudentOwnedTeams,
  toPublicLeaderboard,
  toStudentSafeSubmission,
} from "@/lib/storage";
import type {
  BackendEvalResult,
  ClearAnalysisResult,
  FrontendEvalResult,
  RepoEvidence,
  SubmissionRow,
} from "@/lib/types";

function makeSubmission(overrides: Partial<SubmissionRow> = {}): SubmissionRow {
  return {
    Team_ID: "TEAM-200",
    Team_Name: "Test Warriors",
    Project_Title: "Test Project",
    Student_Names: "Alice, Bob",
    Problem_Statement: "Students struggle to track deadlines across courses.",
    GitHub_URL: "https://github.com/octocat/Hello-World",
    Live_Website_URL: "https://example.com",
    Frontend_Prompt:
      "Create a responsive React dashboard with accessible error summaries and clear table filters.",
    Backend_Prompt:
      "Build REST endpoints with JSON schema validation, Postgres persistence, and error handling.",
    Submission_ID: "TEAM-200_v1",
    Submission_Version: "1",
    Evaluation_Status: "Pending",
    Processing_Attempts: 0,
    QA_Status: "",
    QA_Issues: "",
    Last_Updated: "2026-11-29T00:00:00.000Z",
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
    ...overrides,
  };
}

function makeRepoEvidence(overrides: Partial<RepoEvidence> = {}): RepoEvidence {
  return {
    repository_access: "accessible",
    default_branch: "main",
    readme_summary:
      "Full stack AI hackathon submission with API routes and frontend components.",
    files_inspected: ["app/page.tsx", "app/api/health/route.ts", "README.md"],
    frontend_evidence: ["app/page.tsx", "components/Dashboard.tsx"],
    backend_evidence: ["app/api/health/route.ts", "lib/schema.ts"],
    inspection_limitations: [
      "Bounded file tree and README inspection; student code never executed",
    ],
    ...overrides,
  };
}

describe("validation, batching & zero fake data guarantees", () => {
  it("initializes an empty zero-fake-data database", () => {
    const db = createEmptyDatabase();
    expect(db.submissions).toEqual([]);
    expect(db.leaderboard).toEqual([]);
    expect(toPublicLeaderboard(db)).toEqual([]);
  });

  it("never fabricates Gemini AI scores when apiKey is missing", async () => {
    const out = await runEvaluators({
      submission: makeSubmission(),
      repoEvidence: makeRepoEvidence(),
      websiteEvidence: {
        submitted_url: "https://example.com",
        http_status: 200,
        load_status: "loaded",
        page_title: "Example",
        visible_text_excerpt: "Valid live content",
        button_count: 1,
        form_count: 1,
        navigation_items: ["Home"],
        console_errors: [],
        limitations: [],
      },
      geminiApiKey: "",
    });
    expect(out.status).toBe("not-configured");
    expect(out.engineMode).toBe("deterministic");
  });

  it("orders Gemini candidate fallback models cleanly without duplicates", () => {
    expect(buildGeminiCandidateModels("")).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-3.8-flash",
      "gemini-flash-latest",
    ]);
    expect(buildGeminiCandidateModels("models/gemini-2.5-flash")).toEqual([
      "gemini-2.5-flash",
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-3.8-flash",
      "gemini-flash-latest",
    ]);
    expect(buildGeminiCandidateModels("gemini-3.5-flash-lite")).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-3.8-flash",
      "gemini-flash-latest",
    ]);
  });

  it("filters only pending statuses and caps batch at 5", () => {
    const rows = [
      makeSubmission({ Team_ID: "T1", Evaluation_Status: "" }),
      makeSubmission({ Team_ID: "T2", Evaluation_Status: "Evaluated" }),
      makeSubmission({ Team_ID: "T3", Evaluation_Status: "Pending" }),
      makeSubmission({ Team_ID: "T4", Evaluation_Status: "Retry Pending" }),
      makeSubmission({ Team_ID: "T5", Evaluation_Status: "Pending" }),
      makeSubmission({ Team_ID: "T6", Evaluation_Status: "Pending" }),
      makeSubmission({ Team_ID: "T7", Evaluation_Status: "Pending" }),
    ];
    const batch = filterPendingBatch(rows, 5);
    expect(batch.map((b) => b.Team_ID)).toEqual(["T1", "T3", "T4", "T5", "T6"]);
  });

  it("rejects incomplete submission missing Problem_Statement or invalid URLs", () => {
    const res = validateSubmission(
      makeSubmission({
        Problem_Statement: "",
        GitHub_URL: "https://gitlab.com/foo/bar",
        Live_Website_URL: "ftp://example.com",
      }),
      true
    );
    expect(res.validation_status).toBe("INCOMPLETE");
    expect(res.issues.length).toBeGreaterThanOrEqual(3);
    expect(res.submission.Processing_Attempts).toBe(1);
  });

  it("validates complete 9-field submission and extracts owner/repo", () => {
    const res = validateSubmission(makeSubmission(), true);
    expect(res.validation_status).toBe("VALID");
    expect(res.gh_owner).toBe("octocat");
    expect(res.gh_repo).toBe("Hello-World");
    expect(res.total_tokens).toBeGreaterThan(0);
  });

  it("hides internal Gemini API key configuration notices from student-facing submissions", () => {
    const unconfiguredSub = makeSubmission({
      Evaluation_Status: "Review Required",
      QA_Status: "REVIEW_REQUIRED",
      AI_Engine_Used: "not-configured",
      QA_Issues:
        "Gemini API key not configured — deterministic GitHub/Deployment verification complete; awaiting Admin Review or Gemini key",
    });
    const safe = toStudentSafeSubmission(unconfiguredSub);
    expect(safe.QA_Issues).not.toMatch(/gemini api key/i);
    expect(safe.QA_Issues).toContain("Automated GitHub & live deployment checks are complete");

    const approvedSub = makeSubmission({
      Evaluation_Status: "Approved",
      QA_Status: "PASS",
      QA_Issues: "stale internal note",
    });
    expect(toStudentSafeSubmission(approvedSub).QA_Issues).toBe("");

    const incompleteSub = makeSubmission({
      Evaluation_Status: "Incomplete",
      QA_Status: "MISSING_ITEMS_ALERT",
      QA_Issues: "Missing GitHub URL",
    });
    expect(toStudentSafeSubmission(incompleteSub).QA_Issues).toBe("Missing GitHub URL");
  });

  it("restores all teams owned by a returning student case-insensitively", () => {
    const db = createEmptyDatabase();
    db.submissions.push(
      makeSubmission({
        Team_ID: "TEAM-A",
        Owner_Contact: "Riya@gmail.com",
        QA_Issues: "Gemini API key not configured — pending",
      }),
      makeSubmission({
        Team_ID: "TEAM-B",
        Owner_Contact: "other@gmail.com",
      })
    );
    const teams = findStudentOwnedTeams(db, "riya@gmail.com");
    expect(teams).toHaveLength(1);
    expect(teams[0].submission.Team_ID).toBe("TEAM-A");
    expect(teams[0].submission.QA_Issues).not.toMatch(/gemini api key/i);
    expect(findStudentOwnedTeams(db, "")).toEqual([]);
  });
});

describe("deterministic scores, QA, and analytics", () => {
  it("computes deployment /20 and screenshot-free evidence /15 accurately", () => {
    const scores = computeDeterministicScores(makeRepoEvidence(), true, {
      submitted_url: "https://example.com",
      http_status: 200,
      load_status: "loaded",
      page_title: "Example",
      visible_text_excerpt:
        "This domain is for use in illustrative examples in documents and testing apps.",
      button_count: 1,
      form_count: 0,
      navigation_items: ["Home"],
      console_errors: [],
      limitations: [],
    });
    expect(scores.deployment_score).toBe(20);
    expect(scores.evidence_score).toBe(15);
  });

  it("flags REVIEW_REQUIRED when confidence < 0.6 or backend score contradicts mock_or_static", () => {
    const fe: FrontendEvalResult = {
      frontend_score: 15,
      criteria: [{ name: "All", score: 15, max: 20, justification: "ok" }],
      strengths: [],
      weaknesses: [],
      recommendations: [],
      evidence: [],
      limitations: [],
      confidence: 0.4,
    };
    const be: BackendEvalResult = {
      backend_score: 18,
      backend_status: "mock_or_static",
      criteria: [{ name: "All", score: 18, max: 25, justification: "ok" }],
      strengths: [],
      weaknesses: [],
      recommendations: [],
      evidence: [],
      limitations: [],
      confidence: 0.5,
    };
    const cl: ClearAnalysisResult = {
      frontend_clear: {
        C: { score: 4, justification: "" },
        L: { score: 4, justification: "" },
        E: { score: 4, justification: "" },
        A: { score: 4, justification: "" },
        R: { score: 4, justification: "" },
        total: 20,
        max: 25,
        strongest: "C",
        weakest: "R",
        improvements: [],
      },
      backend_clear: {
        C: { score: 4, justification: "" },
        L: { score: 4, justification: "" },
        E: { score: 4, justification: "" },
        A: { score: 4, justification: "" },
        R: { score: 4, justification: "" },
        total: 20,
        max: 25,
        strongest: "C",
        weakest: "R",
        improvements: [],
      },
      combined_clear: 40,
      max_combined_clear: 50,
      overall_assessment: "Good",
    };
    const qa = computeQaAndTotals({
      submission: makeSubmission(),
      deployment_score: 20,
      evidence_score: 15,
      total_tokens: 50,
      fe,
      be,
      cl,
    });
    expect(qa.QA_Status).toBe("REVIEW_REQUIRED");
    expect(qa.QA_Issues).toContain("Backend status vs score contradiction");
    expect(qa.QA_Issues).toContain("Low confidence");
  });

  it("ranks leaderboard using Faculty_Adjusted_Score priority and tie-breakers", () => {
    const t1 = makeSubmission({
      Team_ID: "A1",
      Evaluation_Status: "Evaluated",
      Total_Score: 80,
      Prompt_Engineering_Score: 14,
      Combined_CLEAR: 35,
      Deployment_Score: 15,
    });
    const t2 = makeSubmission({
      Team_ID: "A2",
      Evaluation_Status: "Approved",
      Total_Score: 60,
      Faculty_Adjusted_Score: 92,
      Prompt_Engineering_Score: 16,
      Combined_CLEAR: 40,
      Deployment_Score: 10,
    });
    const { analytics, leaderboard } = computeAnalyticsAndLeaderboard([t1, t2]);
    expect(leaderboard[0].Team_ID).toBe("A2");
    expect(leaderboard[0].Final_Score).toBe(92);
    expect(analytics.Avg_Total_Score).toBe(86);
    expect(analytics.Deployment_Pass_Rate_Pct).toBe(100);
  });
});

describe("fixed n8n workflow JSON integrity", () => {
  it("removes screenshot nodes, uses valid gemini model, and passes Code node syntax", () => {
    const fixedPath = path.join(
      process.cwd(),
      "workflow",
      "ai-hackathon-evaluator.fixed.json"
    );
    const fixedText = fs.readFileSync(fixedPath, "utf8");
    const fixed = JSON.parse(fixedText) as {
      nodes: Array<{
        name: string;
        type: string;
        onError?: string;
        parameters?: {
          jsCode?: string;
          columns?: { schema?: Array<{ id: string }> };
        };
      }>;
    };

    expect(fixed.nodes.length).toBe(38);
    expect(fixed.nodes.some((n) => /13a|13b|Screenshot/i.test(n.name))).toBe(false);
    expect(fixedText).not.toContain("Frontend_Screenshot_Links");
    expect(fixedText).not.toContain("Backend_Screenshot_Links");
    expect(fixedText).not.toContain("gemini-3.8-flash");

    for (const target of [
      "07b - Mark Processing",
      "07a - Mark Incomplete",
      "23 - Update Master Sheet Evaluated",
      "18b - Mark Review Required",
    ]) {
      const node = fixed.nodes.find((n) => n.name === target);
      expect(node).toBeDefined();
      const ids = node?.parameters?.columns?.schema?.map((s) => s.id) ?? [];
      expect(ids).toContain("Problem_Statement");
    }

    const clearNode = fixed.nodes.find((n) => n.name === "14c - CLEAR Evaluator");
    expect(clearNode?.onError).toBe("continueRegularOutput");

    const htmlNode = fixed.nodes.find(
      (n) => n.name === "19 - Build Styled HTML & Text"
    );
    expect(htmlNode?.parameters?.jsCode).toContain("esc(");

    for (const codeNode of fixed.nodes.filter(
      (n) => n.type === "n8n-nodes-base.code"
    )) {
      expect(() => new Function(codeNode.parameters?.jsCode ?? "")).not.toThrow();
    }
  });
});
