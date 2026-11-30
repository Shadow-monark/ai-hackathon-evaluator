import type {
  BackendEvalResult,
  ClearAnalysisResult,
  ClearBreakdown,
  ClearMetric,
  FrontendEvalResult,
  QaStatus,
  RepoEvidence,
  SubmissionRow,
  WebsiteEvidence,
} from "@/lib/types";

interface QaCheckOutput {
  Deployment_Score: number;
  Frontend_Score: number;
  Backend_Score: number;
  Evidence_Score: number;
  Prompt_Engineering_Score: number;
  Total_Score: number;
  Combined_CLEAR: number;
  Overall_Assessment: string;
  Classification: string;
  Confidence: number;
  QA_Status: QaStatus;
  QA_Issues: string;
  Frontend_CLEAR_JSON: string;
  Backend_CLEAR_JSON: string;
  full_evaluation_payload: string;
}

type EvaluatorRunOutcome =
  | {
      status: "ok";
      engineMode: "live-gemini";
      frontend: FrontendEvalResult;
      backend: BackendEvalResult;
      clear: ClearAnalysisResult;
      notes: string[];
    }
  | {
      status: "not-configured" | "error";
      engineMode: "deterministic" | "live-gemini";
      clear: ClearAnalysisResult;
      errorDetail?: string;
      notes: string[];
    };

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function parseJsonLoose(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  if (!cleaned) return {};
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as Record<
          string,
          unknown
        >;
      } catch {
        return {};
      }
    }
    return {};
  }
}

export function classifyScore(score: number): string {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Very Good";
  if (score >= 70) return "Good";
  if (score >= 60) return "Satisfactory";
  if (score >= 50) return "Needs Improvement";
  return "Poor";
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.8-flash",
  "gemini-flash-latest",
] as const;

export function buildGeminiCandidateModels(preferred?: string): string[] {
  const clean = preferred?.trim().replace(/^models\//, "");
  const list = clean ? [clean, ...GEMINI_FALLBACK_MODELS] : [...GEMINI_FALLBACK_MODELS];
  return Array.from(new Set(list));
}

function extractGeminiPartText(json: unknown): string {
  const data = json as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: unknown; thought?: unknown }>;
      };
    }>;
  };
  const parts = data.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  const nonThought = parts.find(
    (p) => !p.thought && typeof p.text === "string" && p.text.trim().length > 0
  );
  if (nonThought && typeof nonThought.text === "string") {
    return nonThought.text;
  }
  const anyText = parts.find(
    (p) => typeof p.text === "string" && p.text.trim().length > 0
  );
  return anyText && typeof anyText.text === "string" ? anyText.text : "";
}

async function callGeminiSingleModel(params: {
  apiKey: string;
  model: string;
  prompt: string;
  systemInstruction?: string;
  jsonMode?: boolean;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string; retryable: boolean }> {
  const modelPath = params.model.startsWith("models/")
    ? params.model
    : `models/${params.model}`;
  const url = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: params.prompt }] }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: params.maxOutputTokens ?? 4096,
      ...(params.jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  };

  if (params.systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: params.systemInstruction }],
    };
  }

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(params.timeoutMs ?? 10000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      const retryable = res.status === 404 || res.status === 429 || res.status >= 500;
      return {
        ok: false,
        status: res.status,
        message: `Gemini HTTP ${res.status} (${params.model}): ${errText.slice(0, 200)}`,
        retryable,
      };
    }
    const json = await res.json();
    const text = extractGeminiPartText(json);
    if (!text) {
      return {
        ok: false,
        status: 502,
        message: `Gemini returned empty response (${params.model})`,
        retryable: true,
      };
    }
    return { ok: true, text };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : `Gemini request failed (${params.model})`,
      retryable: true,
    };
  }
}

async function callGemini(params: {
  apiKey: string;
  model: string;
  prompt: string;
  systemInstruction?: string;
  jsonMode?: boolean;
  maxOutputTokens?: number;
}): Promise<string> {
  const candidates = buildGeminiCandidateModels(params.model);
  const startedAt = Date.now();
  let lastMessage = "Gemini request failed";

  for (const candidate of candidates) {
    const remainingMs = 24000 - (Date.now() - startedAt);
    if (remainingMs <= 1500) break;

    const attempt = await callGeminiSingleModel({
      ...params,
      model: candidate,
      timeoutMs: Math.min(10000, remainingMs),
    });
    if (attempt.ok) {
      return attempt.text;
    }
    lastMessage = attempt.message;
    if (!attempt.retryable) {
      break;
    }
  }

  throw new Error(lastMessage);
}

function scorePromptMetric(
  prompt: string,
  keywords: RegExp,
  maxScore = 5
): number {
  const clean = prompt.trim();
  if (!clean) return 0;
  let score = 1;
  if (clean.length >= 60) score += 1;
  if (clean.length >= 160) score += 1;
  if (keywords.test(clean)) score += 1;
  if (/(\n|- |1\.|•|acceptance|constraint|schema|endpoint|layout|error)/i.test(clean)) {
    score += 1;
  }
  return clamp(score, 0, maxScore);
}

function buildDeterministicClearBreakdown(
  prompt: string,
  kind: "frontend" | "backend"
): ClearBreakdown {
  const C: ClearMetric = {
    score: scorePromptMetric(
      prompt,
      /(user|persona|goal|problem|dashboard|student|admin|context|workflow)/i
    ),
    justification:
      prompt.length > 80
        ? "Defines project context and target users clearly."
        : "Brief context; specify target users and core use-case.",
  };
  const L: ClearMetric = {
    score: scorePromptMetric(
      prompt,
      /(step|flow|section|route|page|endpoint|pipeline|stage|first|then)/i
    ),
    justification:
      /(step|flow|route|endpoint|section|\n)/i.test(prompt)
        ? "Logical breakdown across screens or endpoints."
        : "Needs clearer step-by-step flow ordering.",
  };
  const E: ClearMetric = {
    score: scorePromptMetric(
      prompt,
      kind === "frontend"
        ? /(tailwind|next|react|table|form|modal|chart|color|responsive|aria|validation)/i
        : /(postgres|sqlite|json|rest|api|auth|jwt|validation|status|http|schema|db)/i
    ),
    justification:
      "Evaluated concrete technical requirements and expected behavior.",
  };
  const A: ClearMetric = {
    score: scorePromptMetric(
      prompt,
      /(must|should|without|never|max|min|timeout|error|fallback|handle|limit)/i
    ),
    justification:
      "Assessed explicit constraints, error boundaries, and guardrails.",
  };
  const R: ClearMetric = {
    score: scorePromptMetric(
      prompt,
      /(output|return|format|status|verify|test|metric|kpi|report|json|score)/i
    ),
    justification:
      "Evaluated output format expectations and verifiable success criteria.",
  };

  const entries: Array<[string, number]> = [
    ["C (Context)", C.score],
    ["L (Logic)", L.score],
    ["E (Explicitness)", E.score],
    ["A (Constraints/Adaptation)", A.score],
    ["R (Results/Verification)", R.score],
  ];
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const total = C.score + L.score + E.score + A.score + R.score;

  const improvements: string[] = [];
  if (E.score < 4) {
    improvements.push(
      kind === "frontend"
        ? "Specify responsive breakpoints, validation rules, and concrete UI components."
        : "Specify exact API routes, data schemas, and error status codes."
    );
  }
  if (A.score < 4) {
    improvements.push("Add explicit edge-case handling and security constraints.");
  }
  if (R.score < 4) {
    improvements.push("Define measurable acceptance checks and response formats.");
  }
  if (!improvements.length) {
    improvements.push("Include concrete sample payloads for edge-case verification.");
  }

  return {
    C,
    L,
    E,
    A,
    R,
    total,
    max: 25,
    strongest: sorted[0][0],
    weakest: sorted[sorted.length - 1][0],
    improvements,
  };
}

function buildDeterministicClearAnalysis(
  fePrompt: string,
  bePrompt: string
): ClearAnalysisResult {
  const frontend_clear = buildDeterministicClearBreakdown(fePrompt, "frontend");
  const backend_clear = buildDeterministicClearBreakdown(bePrompt, "backend");
  const combined_clear = frontend_clear.total + backend_clear.total;
  return {
    frontend_clear,
    backend_clear,
    combined_clear,
    max_combined_clear: 50,
    overall_assessment:
      combined_clear >= 38
        ? "Deterministic CLEAR Pre-Check: Strong prompt clarity and constraints."
        : combined_clear >= 26
          ? "Deterministic CLEAR Pre-Check: Solid prompt structure; refine error and verification specs."
          : "Deterministic CLEAR Pre-Check: High-level prompts; add explicit schemas and constraints.",
  };
}

/**
 * Runs genuine Gemini AI evaluation when `geminiApiKey` is configured.
 * Never fabricates fake AI scores when Gemini is unconfigured or errors out.
 */
export async function runEvaluators(params: {
  submission: SubmissionRow;
  repoEvidence: RepoEvidence;
  websiteEvidence: WebsiteEvidence;
  geminiApiKey?: string;
  geminiModel?: string;
}): Promise<EvaluatorRunOutcome> {
  const { submission, repoEvidence, websiteEvidence } = params;
  const apiKey = params.geminiApiKey?.trim() ?? "";
  const model = params.geminiModel?.trim() || DEFAULT_GEMINI_MODEL;
  const deterministicClear = buildDeterministicClearAnalysis(
    submission.Frontend_Prompt,
    submission.Backend_Prompt
  );

  if (!apiKey) {
    return {
      status: "not-configured",
      engineMode: "deterministic",
      clear: deterministicClear,
      notes: [
        "Gemini API key not configured — deterministic GitHub/Deployment verification completed; awaiting Admin Review or Gemini key.",
      ],
    };
  }

  try {
    const repoStr = JSON.stringify(repoEvidence);
    const webStr = JSON.stringify(websiteEvidence);

    const fePrompt = `Strict evidence-based frontend evaluator. Score 5 criteria 0-4 each (UI Structure, Visual Design, User Experience, Specificity & Completeness, Prompt-to-Evidence Consistency). Do not reward attractive UI if prompt is vague. Return JSON ONLY: {frontend_score (0-20), criteria:[{name,score,max:4,justification}], strengths:[], weaknesses:[], recommendations:[], evidence:[], limitations:[], confidence (0.0-1.0)}.

TEAM: ${submission.Team_ID} ${submission.Team_Name}
FRONTEND PROMPT:
${submission.Frontend_Prompt}
WEBSITE:
${webStr}
REPO:
${repoStr}`;

    const bePrompt = `Strict backend evaluator. Do not assume backend exists from UI alone. Score 5 criteria 0-5 each (Functional Requirements & Business Logic, Data Structure & Persistence, API Specification & Integration, Validation Error Handling & Security, Prompt-to-Implementation Consistency). Return JSON ONLY: {backend_score (0-25), backend_status ('verified'|'partially_verified'|'mock_or_static'|'incomplete'|'unable_to_verify'), criteria:[{name,score,max:5,justification}], strengths:[], weaknesses:[], recommendations:[], evidence:[], limitations:[], confidence (0.0-1.0)}.

TEAM: ${submission.Team_ID}
BACKEND PROMPT:
${submission.Backend_Prompt}
REPO:
${repoStr}
WEBSITE:
${webStr}`;

    const clearSystem =
      "Strict CLEAR prompt evaluator. Score original FRONTEND and BACKEND prompts independently on C, L, E, A, R (0-5 each). Do not reward verbosity. Return JSON ONLY: {frontend_clear:{C:{score,justification},L:{score,justification},E:{score,justification},A:{score,justification},R:{score,justification},total,max:25,strongest,weakest,improvements:[]}, backend_clear:{...same...}, combined_clear (0-50), max_combined_clear:50, overall_assessment:''}.";
    const clearUser = `FRONTEND PROMPT:\n${submission.Frontend_Prompt}\n\nBACKEND PROMPT:\n${submission.Backend_Prompt}`;

    const [feRaw, beRaw, clearRaw] = await Promise.all([
      callGemini({
        apiKey,
        model,
        prompt: fePrompt,
        jsonMode: true,
        maxOutputTokens: 4096,
      }),
      callGemini({
        apiKey,
        model,
        prompt: bePrompt,
        jsonMode: true,
        maxOutputTokens: 4096,
      }),
      callGemini({
        apiKey,
        model,
        systemInstruction: clearSystem,
        prompt: clearUser,
        jsonMode: true,
        maxOutputTokens: 8192,
      }),
    ]);

    const feParsed = parseJsonLoose(feRaw) as unknown as FrontendEvalResult;
    const beParsed = parseJsonLoose(beRaw) as unknown as BackendEvalResult;
    const clearParsed = parseJsonLoose(clearRaw) as unknown as ClearAnalysisResult;

    if (
      typeof feParsed.frontend_score !== "number" ||
      typeof beParsed.backend_score !== "number" ||
      typeof clearParsed.combined_clear !== "number"
    ) {
      return {
        status: "error",
        engineMode: "live-gemini",
        clear: deterministicClear,
        errorDetail: "Live Gemini returned incomplete or invalid JSON schema",
        notes: [
          "Live Gemini returned unexpected schema — routed to Admin Review without fabricating AI scores.",
        ],
      };
    }

    return {
      status: "ok",
      engineMode: "live-gemini",
      frontend: feParsed,
      backend: beParsed,
      clear: clearParsed,
      notes: [`Evaluated live with Gemini (${model})`],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gemini request failed";
    return {
      status: "error",
      engineMode: "live-gemini",
      clear: deterministicClear,
      errorDetail: msg,
      notes: [
        `Live Gemini API failed (${msg}) — routed to Admin Review without fabricating AI scores.`,
      ],
    };
  }
}

/**
 * Exact TypeScript port of n8n node "16 - Score Calculator & QA Check"
 */
export function computeQaAndTotals(params: {
  submission: SubmissionRow;
  deployment_score: number;
  evidence_score: number;
  total_tokens: number;
  fe: FrontendEvalResult;
  be: BackendEvalResult;
  cl: ClearAnalysisResult;
}): QaCheckOutput {
  const { submission, deployment_score, evidence_score, total_tokens, fe, be, cl } =
    params;

  const issues: string[] = [];
  const inRange = (x: unknown, min: number, max: number) =>
    x !== null &&
    x !== undefined &&
    String(x).trim() !== "" &&
    Number.isFinite(Number(x)) &&
    Number(x) >= min &&
    Number(x) <= max;

  if (!inRange(fe.frontend_score, 0, 20)) {
    issues.push("Frontend evaluation unavailable or frontend_score missing");
  }
  if (!inRange(be.backend_score, 0, 25)) {
    issues.push("Backend evaluation unavailable or backend_score missing");
  }
  if (!inRange(cl.combined_clear, 0, 50)) {
    issues.push("combined_clear invalid");
  }

  const feSum = Array.isArray(fe.criteria)
    ? fe.criteria.reduce((a, c) => a + Number(c.score || 0), 0)
    : -1;
  const beSum = Array.isArray(be.criteria)
    ? be.criteria.reduce((a, c) => a + Number(c.score || 0), 0)
    : -1;

  if (inRange(fe.frontend_score, 0, 20) && feSum !== Number(fe.frontend_score)) {
    issues.push("Frontend sum mismatch");
  }
  if (inRange(be.backend_score, 0, 25) && beSum !== Number(be.backend_score)) {
    issues.push("Backend sum mismatch");
  }
  if (
    (be.backend_status === "mock_or_static" ||
      be.backend_status === "unable_to_verify") &&
    Number(be.backend_score) > 15
  ) {
    issues.push("Backend status vs score contradiction");
  }

  const feConf = inRange(fe.confidence, 0, 1) ? Number(fe.confidence) : 0;
  const beConf = inRange(be.confidence, 0, 1) ? Number(be.confidence) : 0;
  const avgConfidence = Number(((feConf + beConf) / 2).toFixed(2));
  if (avgConfidence < 0.6) {
    issues.push(`Low confidence (${avgConfidence})`);
  }

  const feScoreNum = inRange(fe.frontend_score, 0, 20)
    ? Number(fe.frontend_score)
    : 0;
  const beScoreNum = inRange(be.backend_score, 0, 25)
    ? Number(be.backend_score)
    : 0;
  const combinedClearNum = inRange(cl.combined_clear, 0, 50)
    ? Number(cl.combined_clear)
    : 0;
  const prompt_engineering_score = Number(
    ((combinedClearNum / 50) * 20).toFixed(2)
  );
  const total_score = Number(
    (
      Number(deployment_score) +
      feScoreNum +
      beScoreNum +
      Number(evidence_score) +
      prompt_engineering_score
    ).toFixed(2)
  );

  const classification = classifyScore(total_score);
  const qa_status: QaStatus = issues.length === 0 ? "PASS" : "REVIEW_REQUIRED";

  const full_evaluation_payload = JSON.stringify({
    team: {
      Team_ID: submission.Team_ID,
      Team_Name: submission.Team_Name,
      Project_Title: submission.Project_Title,
      Student_Names: submission.Student_Names,
      GitHub_URL: submission.GitHub_URL,
      Live_Website_URL: submission.Live_Website_URL,
      Total_Tokens: total_tokens,
    },
    scores: {
      Deployment_Score: deployment_score,
      Frontend_Score: feScoreNum,
      Backend_Score: beScoreNum,
      Evidence_Score: evidence_score,
      Prompt_Engineering_Score: prompt_engineering_score,
      Total_Score: total_score,
      Classification: classification,
    },
    frontend_evaluation: fe,
    backend_evaluation: be,
    clear_analysis: cl,
    qa: { qa_status, issues, avgConfidence },
  });

  return {
    Deployment_Score: Number(deployment_score),
    Frontend_Score: feScoreNum,
    Backend_Score: beScoreNum,
    Evidence_Score: Number(evidence_score),
    Prompt_Engineering_Score: prompt_engineering_score,
    Total_Score: total_score,
    Combined_CLEAR: combinedClearNum,
    Overall_Assessment: String(cl.overall_assessment || ""),
    Classification: classification,
    Confidence: avgConfidence,
    QA_Status: qa_status,
    QA_Issues: issues.join("; "),
    Frontend_CLEAR_JSON: JSON.stringify(cl.frontend_clear || {}),
    Backend_CLEAR_JSON: JSON.stringify(cl.backend_clear || {}),
    full_evaluation_payload,
  };
}

function buildHtmlReportEnvelope(params: {
  teamId: string;
  teamName: string;
  projectTitle: string;
  totalScore: number | string;
  classification: string;
  deploymentScore: number | string;
  frontendScore: number | string;
  backendScore: number | string;
  evidenceScore: number | string;
  promptScore: number | string;
  reportText: string;
}): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;margin:32px;line-height:1.5;color:#111}h1{color:#0f172a;border-bottom:2px solid #0284c7;padding-bottom:8px}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid #cbd5e1;padding:8px}th{background:#f1f5f9}pre{white-space:pre-wrap;font-family:Arial,sans-serif;background:#f8fafc;padding:14px;border:1px solid #e2e8f0}</style></head><body><h1>AI Hackathon Evaluation Report</h1><p><b>Team:</b> ${escapeHtml(params.teamId)} - ${escapeHtml(params.teamName)} | <b>Project:</b> ${escapeHtml(params.projectTitle)}</p><p><b>Final Score:</b> ${escapeHtml(params.totalScore)}/100 (${escapeHtml(params.classification)})</p><table><tr><th>Component</th><th>Score</th></tr><tr><td>Deployment (/20)</td><td>${escapeHtml(params.deploymentScore)}</td></tr><tr><td>Frontend (/20)</td><td>${escapeHtml(params.frontendScore)}</td></tr><tr><td>Backend (/25)</td><td>${escapeHtml(params.backendScore)}</td></tr><tr><td>Evidence (/15)</td><td>${escapeHtml(params.evidenceScore)}</td></tr><tr><td>Prompt Eng (/20)</td><td>${escapeHtml(params.promptScore)}</td></tr></table><pre>${escapeHtml(params.reportText)}</pre></body></html>`;
}

/**
 * Generates an official report after live Gemini evaluation passes QA.
 */
export async function synthesizeReport(params: {
  submission: SubmissionRow;
  qa: QaCheckOutput;
  fe: FrontendEvalResult;
  be: BackendEvalResult;
  cl: ClearAnalysisResult;
  geminiApiKey?: string;
  geminiModel?: string;
}): Promise<{ reportTitle: string; reportText: string; html: string }> {
  const { submission, qa, fe, be, cl } = params;
  const ver = String(submission.Submission_Version || "1").trim() || "1";
  const reportTitle = `AI_Hackathon_Report_${submission.Team_ID}_v${ver}`;

  let reportText = "";
  if (params.geminiApiKey?.trim()) {
    try {
      reportText = await callGemini({
        apiKey: params.geminiApiKey.trim(),
        model: params.geminiModel?.trim() || DEFAULT_GEMINI_MODEL,
        systemInstruction:
          "Academic hackathon report writer. Use ONLY the supplied JSON to write a clear, constructive plain-text evaluation report with 11 headings (Team Details, Overall Score, Component Breakdown, Frontend, Backend, Frontend CLEAR, Backend CLEAR, Strengths, Improvements, Top 3 Recommendations, Confidence & QA). Never invent data.",
        prompt: qa.full_evaluation_payload,
        jsonMode: false,
        maxOutputTokens: 8192,
      });
    } catch {
      // Fall through to structured evidence-only text summary
    }
  }

  if (!reportText) {
    const topRecs = [
      ...fe.recommendations,
      ...be.recommendations,
      ...cl.frontend_clear.improvements,
    ].slice(0, 3);

    reportText = [
      "1. Team Details",
      `Team: ${submission.Team_ID} - ${submission.Team_Name}`,
      `Project: ${submission.Project_Title}`,
      `Students: ${submission.Student_Names}`,
      `GitHub: ${submission.GitHub_URL}`,
      `Live Website: ${submission.Live_Website_URL}`,
      "",
      "2. Overall Score",
      `Final Score: ${qa.Total_Score}/100 (${qa.Classification})`,
      "",
      "3. Component Breakdown",
      `- Deployment: ${qa.Deployment_Score}/20`,
      `- Frontend: ${qa.Frontend_Score}/20`,
      `- Backend: ${qa.Backend_Score}/25`,
      `- Evidence: ${qa.Evidence_Score}/15`,
      `- Prompt Engineering: ${qa.Prompt_Engineering_Score}/20 (Combined CLEAR: ${qa.Combined_CLEAR}/50)`,
      "",
      "4. Frontend",
      fe.criteria.map((c) => `- ${c.name}: ${c.score}/${c.max} — ${c.justification}`).join("\n"),
      "",
      "5. Backend",
      `Status: ${be.backend_status}`,
      be.criteria.map((c) => `- ${c.name}: ${c.score}/${c.max} — ${c.justification}`).join("\n"),
      "",
      "6. Frontend CLEAR",
      `Total: ${cl.frontend_clear.total}/25 | Strongest: ${cl.frontend_clear.strongest} | Weakest: ${cl.frontend_clear.weakest}`,
      "",
      "7. Backend CLEAR",
      `Total: ${cl.backend_clear.total}/25 | Strongest: ${cl.backend_clear.strongest} | Weakest: ${cl.backend_clear.weakest}`,
      "",
      "8. Strengths",
      [...fe.strengths, ...be.strengths].map((s) => `- ${s}`).join("\n"),
      "",
      "9. Improvements",
      [...fe.weaknesses, ...be.weaknesses].map((w) => `- ${w}`).join("\n"),
      "",
      "10. Top 3 Recommendations",
      topRecs.map((r, i) => `${i + 1}. ${r}`).join("\n"),
      "",
      "11. Confidence & QA",
      `Confidence: ${qa.Confidence} | QA Status: ${qa.QA_Status}${qa.QA_Issues ? ` | Notes: ${qa.QA_Issues}` : ""}`,
    ].join("\n");
  }

  const html = buildHtmlReportEnvelope({
    teamId: submission.Team_ID,
    teamName: submission.Team_Name,
    projectTitle: submission.Project_Title,
    totalScore: qa.Total_Score,
    classification: qa.Classification,
    deploymentScore: qa.Deployment_Score,
    frontendScore: qa.Frontend_Score,
    backendScore: qa.Backend_Score,
    evidenceScore: qa.Evidence_Score,
    promptScore: qa.Prompt_Engineering_Score,
    reportText,
  });

  return { reportTitle, reportText, html };
}

/**
 * Generates or updates a structured evidence-only report when the Admin approves a team score.
 */
export function synthesizeAdminApprovedReport(params: {
  submission: SubmissionRow;
  approvedScore: number;
  classification: string;
  reviewer: string;
  comments: string;
}): { reportTitle: string; reportText: string; html: string } {
  const { submission, approvedScore, classification, reviewer, comments } = params;
  const ver = String(submission.Submission_Version || "1").trim() || "1";
  const reportTitle = `HackEval_Approved_Report_${submission.Team_ID}_v${ver}`;

  const deployment =
    submission.Deployment_Score === "" ? "Not run" : submission.Deployment_Score;
  const frontend =
    submission.Frontend_Score === "" ? "Admin Reviewed" : submission.Frontend_Score;
  const backend =
    submission.Backend_Score === "" ? "Admin Reviewed" : submission.Backend_Score;
  const evidence =
    submission.Evidence_Score === "" ? "Not run" : submission.Evidence_Score;
  const prompt =
    submission.Prompt_Engineering_Score === ""
      ? "Not run"
      : submission.Prompt_Engineering_Score;

  const reportText = [
    "1. Team Details",
    `Team: ${submission.Team_ID} - ${submission.Team_Name}`,
    `Project: ${submission.Project_Title}`,
    `Students: ${submission.Student_Names}`,
    `GitHub: ${submission.GitHub_URL}`,
    `Live Website: ${submission.Live_Website_URL}`,
    "",
    "2. Approved Final Score",
    `Final Score: ${approvedScore}/100 (${classification})`,
    `Reviewed By: ${reviewer}`,
    "",
    "3. Recorded Component Metrics",
    `- Deployment (/20): ${deployment}`,
    `- Frontend (/20): ${frontend}`,
    `- Backend (/25): ${backend}`,
    `- Evidence (/15): ${evidence}`,
    `- Prompt Engineering (/20): ${prompt} (Combined CLEAR: ${submission.Combined_CLEAR || "0"}/50)`,
    "",
    "4. Admin Review Notes",
    comments || "Approved without additional notes.",
  ].join("\n");

  const html = buildHtmlReportEnvelope({
    teamId: submission.Team_ID,
    teamName: submission.Team_Name,
    projectTitle: submission.Project_Title,
    totalScore: approvedScore,
    classification,
    deploymentScore: deployment,
    frontendScore: frontend,
    backendScore: backend,
    evidenceScore: evidence,
    promptScore: prompt,
    reportText,
  });

  return { reportTitle, reportText, html };
}
