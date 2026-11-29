export type UserRole = "admin" | "evaluator" | "student";

export type OtpChannel = "email" | "phone";

export type EvaluationStatus =
  | ""
  | "Pending"
  | "Retry Pending"
  | "Processing"
  | "Incomplete"
  | "Review Required"
  | "Evaluated"
  | "Approved"
  | "Failed";

export type QaStatus = "" | "PASS" | "REVIEW_REQUIRED" | "MISSING_ITEMS_ALERT";

export type BackendStatus =
  | "verified"
  | "partially_verified"
  | "mock_or_static"
  | "incomplete"
  | "unable_to_verify";

export type AiEngineState = "live-gemini" | "not-configured" | "error" | "";

export interface SessionPayload {
  sub: string;
  role: UserRole;
  name: string;
  verifiedContact?: string;
  tokenVersion: number;
  iat: number;
  exp: number;
}

export interface EvaluatorAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  department: string;
  specialty: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface TeamAssignment {
  id: string;
  teamId: string;
  evaluatorId: string;
  evaluatorName: string;
  priority: "Normal" | "High" | "Urgent";
  status: "Assigned" | "In Progress" | "Evaluated";
  assignedBy: string;
  assignedAt: string;
  updatedAt: string;
  notes: string;
}

export type TeacherRecommendation =
  | "Approve"
  | "Needs Revision"
  | "Flag Plagiarism / Incomplete";

export interface TeacherEvaluation {
  id: string;
  teamId: string;
  evaluatorId: string;
  evaluatorName: string;
  deploymentScore: number;
  frontendScore: number;
  backendScore: number;
  evidenceScore: number;
  promptScore: number;
  totalScore: number;
  recommendation: TeacherRecommendation;
  strengths: string;
  improvements: string;
  comments: string;
  submittedAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorRole: UserRole | "system" | "anonymous";
  actorId: string;
  action: string;
  target: string;
  outcome: "success" | "denied" | "error";
  detail: string;
}

export interface CriterionScore {
  name: string;
  score: number;
  max: number;
  justification: string;
}

export interface FrontendEvalResult {
  frontend_score: number;
  criteria: CriterionScore[];
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  evidence: string[];
  limitations: string[];
  confidence: number;
}

export interface BackendEvalResult {
  backend_score: number;
  backend_status: BackendStatus;
  criteria: CriterionScore[];
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  evidence: string[];
  limitations: string[];
  confidence: number;
}

export interface ClearMetric {
  score: number;
  justification: string;
}

export interface ClearBreakdown {
  C: ClearMetric;
  L: ClearMetric;
  E: ClearMetric;
  A: ClearMetric;
  R: ClearMetric;
  total: number;
  max: number;
  strongest: string;
  weakest: string;
  improvements: string[];
}

export interface ClearAnalysisResult {
  frontend_clear: ClearBreakdown;
  backend_clear: ClearBreakdown;
  combined_clear: number;
  max_combined_clear: number;
  overall_assessment: string;
}

export interface RepoEvidence {
  repository_access: "accessible" | "inaccessible";
  default_branch: string;
  readme_summary: string;
  files_inspected: string[];
  frontend_evidence: string[];
  backend_evidence: string[];
  inspection_limitations: string[];
}

export interface WebsiteEvidence {
  submitted_url: string;
  http_status: number;
  load_status: "loaded" | "failed_or_unavailable";
  page_title: string;
  visible_text_excerpt: string;
  button_count: number;
  form_count: number;
  navigation_items: string[];
  console_errors: string[];
  limitations: string[];
}

export interface SubmissionInput {
  Team_ID: string;
  Team_Name: string;
  Project_Title: string;
  Student_Names: string;
  Problem_Statement: string;
  GitHub_URL: string;
  Live_Website_URL: string;
  Frontend_Prompt: string;
  Backend_Prompt: string;
  Submission_Version?: string;
}

export interface SubmissionRow extends SubmissionInput {
  Submission_ID: string;
  Submission_Version: string;
  Owner_Contact?: string;
  Evaluation_Status: EvaluationStatus;
  Processing_Attempts: number;
  QA_Status: QaStatus;
  QA_Issues: string;
  Last_Updated: string;
  Deployment_Score: number | "";
  Frontend_Score: number | "";
  Backend_Score: number | "";
  Evidence_Score: number | "";
  Prompt_Engineering_Score: number | "";
  Total_Score: number | "";
  Combined_CLEAR: number | "";
  Classification: string;
  Confidence: number | "";
  Frontend_CLEAR_JSON: string;
  Backend_CLEAR_JSON: string;
  Google_Docs_URL: string;
  PDF_Report_URL: string;
  Faculty_Adjusted_Score: number | "";
  AI_Engine_Used?: AiEngineState;
  Teacher_Avg_Score?: number | "";
  Assigned_Evaluator_IDs?: string[];
  Repo_Evidence_JSON?: string;
  Website_Evidence_JSON?: string;
}

export interface PublicLeaderboardEntry {
  Rank: number;
  Team_ID: string;
  Team_Name: string;
  Project_Title: string;
  Evaluation_Status: EvaluationStatus;
  Final_Score: number | "";
  Classification: string;
}

export interface FacultyReviewRow {
  Team_ID: string;
  AI_Total_Score: number | "NOT SCORED";
  Faculty_Adjusted_Score: number | "";
  Review_Reason: string;
  Evidence_Notes: string;
  Reviewer: string;
  Review_Status: "Pending Review" | "Missing Items Alert" | "Approved";
  Faculty_Comments: string;
  Updated_At?: string;
}

export interface AiEvaluationRow {
  Team_ID: string;
  Submission_ID: string;
  Total_Score: number;
  Frontend_Score: number;
  Backend_Score: number;
  Deployment_Score: number;
  Evidence_Score: number;
  Prompt_Engineering_Score: number;
  Confidence: number;
  QA_Status: QaStatus;
  Full_Evaluation_JSON: string;
  Last_Updated: string;
}

export interface ClearAnalysisRow {
  Team_ID: string;
  Frontend_CLEAR_JSON: string;
  Backend_CLEAR_JSON: string;
  Combined_CLEAR: number;
  Prompt_Engineering_Score: number;
  Overall_Assessment: string;
  Last_Updated: string;
}

export interface AnalyticsRow {
  Last_Updated: string;
  Total_Submitted: number;
  Total_Evaluated: number;
  Total_Pending: number;
  Total_Review_Required: number;
  Total_Failed: number;
  Avg_Total_Score: number;
  Median_Total_Score: number;
  Highest_Score: number;
  Lowest_Score: number;
  Avg_Frontend_Score: number;
  Avg_Backend_Score: number;
  Avg_Combined_CLEAR: number;
  Deployment_Pass_Rate_Pct: number;
}

export interface LeaderboardRow {
  Rank: number;
  Team_ID: string;
  Team_Name: string;
  Project_Title: string;
  Final_Score: number;
  Prompt_Engineering_Score: number;
  Combined_CLEAR: number;
  Classification: string;
}

export interface StoredReport {
  teamId: string;
  reportTitle: string;
  reportText: string;
  html: string;
  engineMode: "live-gemini" | "teacher-and-deterministic";
  generatedAt: string;
}

export interface StepTrace {
  node: string;
  status: "ok" | "warn" | "skipped" | "error";
  durationMs: number;
  detail: string;
}

export interface WorkflowRunLog {
  runId: string;
  startedAt: string;
  finishedAt: string;
  trigger: "manual-batch" | "single-team" | "faculty-sync" | "teacher-eval";
  batchSize: number;
  processedTeams: string[];
  engineMode: "live-gemini" | "teacher-and-deterministic";
  steps: StepTrace[];
}

export interface RuntimeConfig {
  geminiApiKey: string;
  geminiModel: string;
  githubToken: string;
  browserlessToken: string;
  n8nWebhookUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioFromNumber: string;
}

export interface PublicConfigStatus {
  hasGeminiKey: boolean;
  geminiKeyPreview: string;
  geminiModel: string;
  hasGithubToken: boolean;
  hasBrowserlessToken: boolean;
  n8nWebhookUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  hasSmtpPass: boolean;
  hasTwilioConfig: boolean;
  twilioFromNumber: string;
}

export interface ConnectionCheckItem {
  service: "gemini" | "github" | "browserless" | "n8n" | "gmail-smtp" | "twilio-sms";
  configured: boolean;
  ok: boolean;
  status: string;
  latencyMs: number;
  detail: string;
}

export interface EvaluatorWorkspacePayload {
  evaluator: EvaluatorAccount;
  assignments: TeamAssignment[];
  teams: SubmissionRow[];
  myEvaluations: TeacherEvaluation[];
  availableReportTeamIds: string[];
}

export interface TeamTeacherFeedback {
  evaluatorName: string;
  totalScore: number;
  recommendation: TeacherRecommendation;
  strengths: string;
  improvements: string;
  comments: string;
  submittedAt: string;
}

export interface MasterDatabase {
  submissions: SubmissionRow[];
  assignments: TeamAssignment[];
  teacherEvaluations: TeacherEvaluation[];
  facultyReview: FacultyReviewRow[];
  aiEvaluations: AiEvaluationRow[];
  clearAnalysis: ClearAnalysisRow[];
  analytics: AnalyticsRow[];
  leaderboard: LeaderboardRow[];
  reports: Record<string, StoredReport>;
  runLogs: WorkflowRunLog[];
  auditLogs: AuditLogEntry[];
}
