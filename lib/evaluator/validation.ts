import type { SubmissionInput, SubmissionRow } from "@/lib/types";

export const MANDATORY_FIELDS: ReadonlyArray<keyof SubmissionInput> = [
  "Team_ID",
  "Team_Name",
  "Project_Title",
  "Student_Names",
  "Problem_Statement",
  "GitHub_URL",
  "Live_Website_URL",
  "Frontend_Prompt",
  "Backend_Prompt",
];

export interface ValidatedSubmission {
  submission: SubmissionRow;
  validation_issues_text: string;
  issues: string[];
  validation_status: "VALID" | "INCOMPLETE";
  gh_owner: string;
  gh_repo: string;
  fe_tokens: number;
  be_tokens: number;
  total_tokens: number;
}

export function estimateTokens(text: string | undefined | null): number {
  const cleaned = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned ? Math.ceil(cleaned.length / 4) : 0;
}

/**
 * Mirrors n8n node "03 - Filter Pending Batch"
 */
export function filterPendingBatch(
  rows: SubmissionRow[],
  limit = 5
): SubmissionRow[] {
  return rows
    .filter((row) => {
      const status = String(row.Evaluation_Status ?? "").trim();
      return status === "" || status === "Pending" || status === "Retry Pending";
    })
    .slice(0, limit);
}

/**
 * Mirrors n8n node "05 - Validate Submission" (9 mandatory fields, screenshot-free)
 */
export function validateSubmission(
  raw: Partial<SubmissionRow>,
  incrementAttempt = true
): ValidatedSubmission {
  const missing = MANDATORY_FIELDS.filter(
    (field) => !String(raw[field] ?? "").trim()
  );
  const issues = missing.map((m) => `Missing mandatory field: ${m}`);

  const gh = String(raw.GitHub_URL ?? "").trim();
  const live = String(raw.Live_Website_URL ?? "").trim();

  const ghMatch = gh.match(
    /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/#?\s]+)/i
  );
  if (gh && !ghMatch) {
    issues.push(
      "Invalid GitHub_URL (must be a full https://github.com/owner/repo link)"
    );
  }
  if (live && !/^https?:\/\//i.test(live)) {
    issues.push("Invalid Live_Website_URL (must start with http:// or https://)");
  }

  const feTokens = estimateTokens(raw.Frontend_Prompt);
  const beTokens = estimateTokens(raw.Backend_Prompt);
  const version = String(raw.Submission_Version ?? "1").trim() || "1";
  const teamId = String(raw.Team_ID ?? "").trim();
  const submissionId =
    String(raw.Submission_ID ?? "").trim() || `${teamId}_v${version}`;

  const submission: SubmissionRow = {
    Team_ID: teamId,
    Team_Name: String(raw.Team_Name ?? "").trim(),
    Project_Title: String(raw.Project_Title ?? "").trim(),
    Student_Names: String(raw.Student_Names ?? "").trim(),
    Problem_Statement: String(raw.Problem_Statement ?? "").trim(),
    GitHub_URL: gh,
    Live_Website_URL: live,
    Frontend_Prompt: String(raw.Frontend_Prompt ?? "").trim(),
    Backend_Prompt: String(raw.Backend_Prompt ?? "").trim(),
    Submission_ID: submissionId,
    Submission_Version: version,
    Evaluation_Status: raw.Evaluation_Status ?? "Pending",
    Processing_Attempts:
      Number(raw.Processing_Attempts || 0) + (incrementAttempt ? 1 : 0),
    QA_Status: raw.QA_Status ?? "",
    QA_Issues: raw.QA_Issues ?? "",
    Last_Updated: raw.Last_Updated ?? new Date().toISOString(),
    Deployment_Score: raw.Deployment_Score ?? "",
    Frontend_Score: raw.Frontend_Score ?? "",
    Backend_Score: raw.Backend_Score ?? "",
    Evidence_Score: raw.Evidence_Score ?? "",
    Prompt_Engineering_Score: raw.Prompt_Engineering_Score ?? "",
    Total_Score: raw.Total_Score ?? "",
    Combined_CLEAR: raw.Combined_CLEAR ?? "",
    Classification: raw.Classification ?? "",
    Confidence: raw.Confidence ?? "",
    Frontend_CLEAR_JSON: raw.Frontend_CLEAR_JSON ?? "",
    Backend_CLEAR_JSON: raw.Backend_CLEAR_JSON ?? "",
    Google_Docs_URL: raw.Google_Docs_URL ?? "",
    PDF_Report_URL: raw.PDF_Report_URL ?? "",
    Faculty_Adjusted_Score: raw.Faculty_Adjusted_Score ?? "",
  };

  return {
    submission,
    validation_issues_text: issues.length
      ? `MISSING/INVALID ALERT: ${issues.join("; ")}`
      : "",
    issues,
    validation_status: issues.length ? "INCOMPLETE" : "VALID",
    gh_owner: ghMatch ? ghMatch[1] : "",
    gh_repo: ghMatch ? ghMatch[2].replace(/\.git$/i, "") : "",
    fe_tokens: feTokens,
    be_tokens: beTokens,
    total_tokens: feTokens + beTokens,
  };
}
