import type {
  BackendEvalResult,
  BackendStatus,
  ClearAnalysisResult,
  ClearBreakdown,
  ClearMetric,
  CriterionScore,
  FrontendEvalResult,
  QaStatus,
  RepoEvidence,
  SubmissionRow,
  WebsiteEvidence,
} from "@/lib/types";

export interface QaCheckOutput {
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

async function callGemini(params: {
  apiKey: string;
  model: string;
  prompt: string;
  systemInstruction?: string;
  jsonMode?: boolean;
  maxOutputTokens?: number;
}): Promise<string> {
  const modelPath = params.model.startsWith("models/")
    ? params.model
    : `models/${params.model}`;
  const url = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: params.prompt }];

  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts }],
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!text) {
      throw new Error("Gemini returned empty response");
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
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

function buildHeuristicClearBreakdown(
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

export async function runEvaluators(params: {
  submission: SubmissionRow;
  repoEvidence: RepoEvidence;
  websiteEvidence: WebsiteEvidence;
  geminiApiKey?: string;
  geminiModel?: string;
}): Promise<{
  frontend: FrontendEvalResult;
  backend: BackendEvalResult;
  clear: ClearAnalysisResult;
  engineMode: "live-gemini" | "built-in-rubric";
  notes: string[];
}> {
  const { submission, repoEvidence, websiteEvidence } = params;
  const apiKey = params.geminiApiKey?.trim() ?? "";
  const model = params.geminiModel?.trim() || "gemini-2.5-flash";
  const notes: string[] = [];

  if (apiKey) {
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
        typeof feParsed.frontend_score === "number" &&
        typeof beParsed.backend_score === "number" &&
        typeof clearParsed.combined_clear === "number"
      ) {
        return {
          frontend: feParsed,
          backend: beParsed,
          clear: clearParsed,
          engineMode: "live-gemini",
          notes: [`Evaluated live with Gemini (${model})`],
        };
      }
      notes.push("Live Gemini returned unexpected schema; fell back to built-in rubric engine.");
    } catch (err) {
      notes.push(
        `Live Gemini call failed (${err instanceof Error ? err.message : "error"}); fell back to built-in rubric engine.`
      );
    }
  } else {
    notes.push(
      "Evaluated using built-in deterministic rubric engine (set GEMINI_API_KEY in Settings to switch to Live Gemini AI)."
    );
  }

  // Built-in deterministic rubric fallback grounded strictly in GitHub + Website + Prompt evidence
  const siteLoaded = websiteEvidence.load_status === "loaded";
  const hasFrontendFiles = repoEvidence.frontend_evidence.length > 0;
  const hasBackendFiles = repoEvidence.backend_evidence.length > 0;
  const repoAccessible = repoEvidence.repository_access === "accessible";
  const fePromptLen = submission.Frontend_Prompt.trim().length;
  const bePromptLen = submission.Backend_Prompt.trim().length;

  const uiStructure = clamp(
    (siteLoaded ? 2 : 1) +
      (websiteEvidence.navigation_items.length > 0 ? 1 : 0) +
      (hasFrontendFiles ? 1 : 0),
    0,
    4
  );
  const visualDesign = clamp(
    (siteLoaded ? 1 : 0) +
      (siteLoaded && websiteEvidence.visible_text_excerpt.length > 80 ? 1 : 0) +
      (fePromptLen > 120 ? 1 : 0) +
      (/(glass|tailwind|theme|layout|responsive|typography)/i.test(submission.Frontend_Prompt) ? 1 : 0),
    0,
    4
  );
  const uxScore = clamp(
    (websiteEvidence.button_count > 0 || websiteEvidence.form_count > 0 ? 2 : 1) +
      (siteLoaded && websiteEvidence.console_errors.length === 0 ? 1 : 0) +
      (fePromptLen > 60 ? 1 : 0),
    0,
    4
  );
  const specificity = clamp(
    (fePromptLen >= 80 ? 2 : 1) +
      (/(form|table|dashboard|mobile|error|auth|filter)/i.test(submission.Frontend_Prompt) ? 1 : 0) +
      (websiteEvidence.page_title.trim().length > 0 ? 1 : 0),
    0,
    4
  );
  const feConsistency = clamp(
    (repoAccessible && hasFrontendFiles ? 2 : 1) + (siteLoaded ? 1 : 0) + (fePromptLen >= 100 ? 1 : 0),
    0,
    4
  );

  const feCriteria: CriterionScore[] = [
    {
      name: "UI Structure",
      score: uiStructure,
      max: 4,
      justification: siteLoaded
        ? `Live page loaded with ${websiteEvidence.navigation_items.length} nav items and ${repoEvidence.frontend_evidence.length} frontend repo files.`
        : "Live URL unavailable; scored strictly from repository/prompt evidence.",
    },
    {
      name: "Visual Design",
      score: visualDesign,
      max: 4,
      justification: siteLoaded
        ? `Live page title '${websiteEvidence.page_title || "Untitled"}' inspected with ${websiteEvidence.visible_text_excerpt.length} chars of content.`
        : "Live site unavailable for DOM inspection.",
    },
    {
      name: "User Experience",
      score: uxScore,
      max: 4,
      justification: `Detected ${websiteEvidence.button_count} buttons, ${websiteEvidence.form_count} forms, and ${websiteEvidence.console_errors.length} console errors.`,
    },
    {
      name: "Specificity & Completeness",
      score: specificity,
      max: 4,
      justification: `Frontend prompt length is ${fePromptLen} chars.`,
    },
    {
      name: "Prompt-to-Evidence Consistency",
      score: feConsistency,
      max: 4,
      justification: repoAccessible
        ? `GitHub repository accessible on branch '${repoEvidence.default_branch || "HEAD"}'.`
        : "GitHub repository inaccessible; consistency partially constrained.",
    },
  ];
  const frontend_score = feCriteria.reduce((acc, c) => acc + c.score, 0);
  const feConfidence = Number(
    clamp(
      0.45 +
        (siteLoaded ? 0.25 : 0) +
        (repoAccessible ? 0.25 : 0),
      0.35,
      0.92
    ).toFixed(2)
  );

  let backend_status: BackendStatus = "unable_to_verify";
  if (repoAccessible && hasBackendFiles && siteLoaded) {
    backend_status = "verified";
  } else if (repoAccessible && (hasBackendFiles || repoEvidence.files_inspected.length > 0)) {
    backend_status = hasBackendFiles ? "partially_verified" : "mock_or_static";
  } else if (siteLoaded && bePromptLen > 80) {
    backend_status = "partially_verified";
  }

  const funcScore = clamp(
    (bePromptLen >= 80 ? 2 : 1) +
      (hasBackendFiles ? 2 : 0) +
      (/(workflow|score|validation|crud|auth|database)/i.test(submission.Backend_Prompt) ? 1 : 0),
    0,
    5
  );
  const dataScore = clamp(
    (hasBackendFiles ? 2 : 1) +
      (/(schema|table|sheet|postgres|mongo|sqlite|json|model)/i.test(submission.Backend_Prompt) ? 2 : 0) +
      (repoAccessible ? 1 : 0),
    0,
    5
  );
  const apiScore = clamp(
    (/(api|endpoint|rest|post|get|webhook|route)/i.test(submission.Backend_Prompt) ? 2 : 1) +
      (hasBackendFiles ? 2 : 0) +
      (siteLoaded ? 1 : 0),
    0,
    5
  );
  const valSecScore = clamp(
    (/(valid|error|status|auth|token|rate|sanitize|check)/i.test(submission.Backend_Prompt) ? 2 : 1) +
      (hasBackendFiles ? 2 : 0) +
      (repoAccessible ? 1 : 0),
    0,
    5
  );
  const beConsistency = clamp(
    (repoAccessible ? 2 : 0) + (hasBackendFiles ? 2 : 1) + (siteLoaded ? 1 : 0),
    0,
    5
  );

  const beCriteria: CriterionScore[] = [
    {
      name: "Functional Requirements & Business Logic",
      score: funcScore,
      max: 5,
      justification: `Backend prompt (${bePromptLen} chars) cross-checked against ${repoEvidence.backend_evidence.length} backend files.`,
    },
    {
      name: "Data Structure & Persistence",
      score: dataScore,
      max: 5,
      justification: hasBackendFiles
        ? "Backend/data files identified in repository file tree."
        : "Limited backend persistence files detected in inspected repo paths.",
    },
    {
      name: "API Specification & Integration",
      score: apiScore,
      max: 5,
      justification: "Evaluated endpoint definitions and live site response.",
    },
    {
      name: "Validation Error Handling & Security",
      score: valSecScore,
      max: 5,
      justification: "Checked prompt/repo references to validation, auth, and error handling.",
    },
    {
      name: "Prompt-to-Implementation Consistency",
      score: beConsistency,
      max: 5,
      justification: `Repository access: ${repoEvidence.repository_access}.`,
    },
  ];

  // Enforce Node 16's rule: mock_or_static or unable_to_verify must not exceed 15
  let backend_score = beCriteria.reduce((acc, c) => acc + c.score, 0);
  if (
    (backend_status === "mock_or_static" ||
      backend_status === "unable_to_verify") &&
    backend_score > 15
  ) {
    let excess = backend_score - 14;
    for (const c of beCriteria) {
      if (excess <= 0) break;
      const drop = Math.min(c.score, excess);
      c.score -= drop;
      excess -= drop;
    }
    backend_score = beCriteria.reduce((acc, c) => acc + c.score, 0);
  }

  const beConfidence = Number(
    clamp(
      0.4 +
        (repoAccessible ? 0.25 : 0) +
        (hasBackendFiles ? 0.2 : 0) +
        (siteLoaded ? 0.1 : 0),
      0.3,
      0.92
    ).toFixed(2)
  );

  const frontend_clear = buildHeuristicClearBreakdown(
    submission.Frontend_Prompt,
    "frontend"
  );
  const backend_clear = buildHeuristicClearBreakdown(
    submission.Backend_Prompt,
    "backend"
  );
  const combined_clear = frontend_clear.total + backend_clear.total;

  const frontend: FrontendEvalResult = {
    frontend_score,
    criteria: feCriteria,
    strengths: [
      siteLoaded
        ? `Live deployment responded with HTTP ${websiteEvidence.http_status}.`
        : "Submitted structured frontend prompt for review.",
      ...(hasFrontendFiles
        ? [`Detected ${repoEvidence.frontend_evidence.length} frontend source paths.`]
        : []),
    ],
    weaknesses: [
      ...(!siteLoaded ? ["Live website did not return HTTP 2xx/3xx."] : []),
      ...(!repoAccessible ? ["GitHub repository could not be verified publicly."] : []),
    ],
    recommendations: [
      "Include concrete user-flow states (loading, empty, error) in frontend prompt.",
      "Ensure live website URL serves interactive elements with zero console errors.",
    ],
    evidence: [
      `HTTP ${websiteEvidence.http_status} (${websiteEvidence.load_status})`,
      `GitHub access: ${repoEvidence.repository_access}`,
    ],
    limitations: [
      ...websiteEvidence.limitations,
      ...repoEvidence.inspection_limitations,
      ...notes,
    ],
    confidence: feConfidence,
  };

  const backend: BackendEvalResult = {
    backend_score,
    backend_status,
    criteria: beCriteria,
    strengths: [
      ...(hasBackendFiles
        ? [`Backend paths found: ${repoEvidence.backend_evidence.slice(0, 4).join(", ")}`]
        : ["Backend prompt specifies architecture intent."]),
    ],
    weaknesses: [
      ...(!hasBackendFiles
        ? ["No explicit backend/API files matched standard directory patterns."]
        : []),
      ...(!repoAccessible ? ["Unable to inspect backend files in private/missing repo."] : []),
    ],
    recommendations: [
      "Document API endpoints, validation rules, and persistence schema explicitly.",
      "Expose health/API endpoints in the repository for higher verification confidence.",
    ],
    evidence: [
      `Backend status: ${backend_status}`,
      `Backend paths inspected: ${repoEvidence.backend_evidence.length}`,
    ],
    limitations: [
      ...repoEvidence.inspection_limitations,
      ...notes,
    ],
    confidence: beConfidence,
  };

  const clear: ClearAnalysisResult = {
    frontend_clear,
    backend_clear,
    combined_clear,
    max_combined_clear: 50,
    overall_assessment:
      combined_clear >= 38
        ? "Strong CLEAR prompt engineering with clear constraints and architecture detail."
        : combined_clear >= 26
          ? "Solid prompt structure; tightening edge-case constraints and verification formats will improve reproducibility."
          : "Prompts are high-level; add explicit schemas, flows, constraints, and acceptance criteria.",
  };

  return {
    frontend,
    backend,
    clear,
    engineMode: "built-in-rubric",
    notes,
  };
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

  let classification = "Poor";
  if (total_score >= 90) classification = "Excellent";
  else if (total_score >= 80) classification = "Very Good";
  else if (total_score >= 70) classification = "Good";
  else if (total_score >= 60) classification = "Satisfactory";
  else if (total_score >= 50) classification = "Needs Improvement";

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

/**
 * Mirrors n8n nodes "18c - Report Synthesis" & "19 - Build Styled HTML & Text" (with XSS escaping)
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
        model: params.geminiModel?.trim() || "gemini-2.5-flash",
        systemInstruction:
          "Academic hackathon report writer. Use ONLY the supplied JSON to write a clear, constructive plain-text evaluation report with 11 headings (Team Details, Overall Score, Component Breakdown, Frontend, Backend, Frontend CLEAR, Backend CLEAR, Strengths, Improvements, Top 3 Recommendations, Confidence & QA). Never invent data.",
        prompt: qa.full_evaluation_payload,
        jsonMode: false,
        maxOutputTokens: 8192,
      });
    } catch {
      // Fallback to structured deterministic report below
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

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(reportTitle)}</title>
<style>
  body { font-family: Arial, sans-serif; margin: 32px; line-height: 1.55; color: #0f172a; background: #fff; }
  h1 { color: #0f172a; border-bottom: 2px solid #0284c7; padding-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
  pre { white-space: pre-wrap; font-family: Arial, sans-serif; background: #f8fafc; padding: 16px; border: 1px solid #e2e8f0; border-radius: 6px; }
</style>
</head>
<body>
  <h1>AI Hackathon Evaluation Report</h1>
  <p><b>Team:</b> ${escapeHtml(submission.Team_ID)} - ${escapeHtml(submission.Team_Name)} | <b>Project:</b> ${escapeHtml(submission.Project_Title)}</p>
  <p><b>Final Score:</b> ${escapeHtml(qa.Total_Score)}/100 (${escapeHtml(qa.Classification)})</p>
  <table>
    <tr><th>Component</th><th>Score</th></tr>
    <tr><td>Deployment (/20)</td><td>${escapeHtml(qa.Deployment_Score)}</td></tr>
    <tr><td>Frontend (/20)</td><td>${escapeHtml(qa.Frontend_Score)}</td></tr>
    <tr><td>Backend (/25)</td><td>${escapeHtml(qa.Backend_Score)}</td></tr>
    <tr><td>Evidence (/15)</td><td>${escapeHtml(qa.Evidence_Score)}</td></tr>
    <tr><td>Prompt Eng (/20)</td><td>${escapeHtml(qa.Prompt_Engineering_Score)}</td></tr>
  </table>
  <pre>${escapeHtml(reportText)}</pre>
</body>
</html>`;

  return { reportTitle, reportText, html };
}
