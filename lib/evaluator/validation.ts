import type { SubmissionInput, SubmissionRow } from "@/lib/types";
import { isSafeHttpUrlString, isValidTeamId, sanitizeText } from "@/lib/security/validate";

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
 * Mirrors n8n node "05 - Validate Submission" with strict ID and URL checks.
 */
export function validateSubmission(
  raw: Partial<SubmissionRow>,
  incrementAttempt = true
): ValidatedSubmission {
  const teamId = sanitizeText(raw.Team_ID, 32);
  const missing = MANDATORY_FIELDS.filter(
    (field) => !sanitizeText(raw[field], 8000)
  );
  const issues = missing.map((m) => `Missing mandatory field: ${m}`);

  if (teamId && !isValidTeamId(teamId)) {
    issues.push(
      "Invalid Team_ID (must be 2-32 letters, numbers, '-' or '_')"
    );
  }

  const gh = sanitizeText(raw.GitHub_URL, 500);
  const live = sanitizeText(raw.Live_Website_URL, 500);

  const ghMatch = gh.match(
    /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)(?:\/.*)?$/i
  );
  if (gh && !ghMatch) {
    issues.push(
      "Invalid GitHub_URL (must be a full https://github.com/owner/repo link)"
    );
  }
  if (live && !isSafeHttpUrlString(live)) {
    issues.push(
      "Invalid Live_Website_URL (must start with http:// or https://)"
    );
  }

  const fePrompt = sanitizeText(raw.Frontend_Prompt, 12000);
  const bePrompt = sanitizeText(raw.Backend_Prompt, 12000);
  const feTokens = estimateTokens(fePrompt);
  const beTokens = estimateTokens(bePrompt);
  const version = sanitizeText(raw.Submission_Version ?? "1", 12) || "1";
  const submissionId =
    sanitizeText(raw.Submission_ID, 48) || `${teamId}_v${version}`;

  const submission: SubmissionRow = {
    Team_ID: teamId,
    Team_Name: sanitizeText(raw.Team_Name, 160),
    Project_Title: sanitizeText(raw.Project_Title, 180),
    Student_Names: sanitizeText(raw.Student_Names, 300),
    Problem_Statement: sanitizeText(raw.Problem_Statement, 2500),
    GitHub_URL: gh,
    Live_Website_URL: live,
    Frontend_Prompt: fePrompt,
    Backend_Prompt: bePrompt,
    Submission_ID: submissionId,
    Submission_Version: version,
    Owner_Contact: raw.Owner_Contact ?? "",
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
    AI_Engine_Used: raw.AI_Engine_Used ?? "",
    Teacher_Avg_Score: raw.Teacher_Avg_Score ?? "",
    Assigned_Evaluator_IDs: raw.Assigned_Evaluator_IDs ?? [],
    Repo_Evidence_JSON: raw.Repo_Evidence_JSON ?? "",
    Website_Evidence_JSON: raw.Website_Evidence_JSON ?? "",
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
