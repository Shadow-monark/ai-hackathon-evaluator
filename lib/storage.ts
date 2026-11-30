import crypto from "node:crypto";
import path from "node:path";
import type {
  AuditLogEntry,
  MasterDatabase,
  PublicConfigStatus,
  PublicLeaderboardEntry,
  RuntimeConfig,
  SubmissionRow,
} from "@/lib/types";
import { createJsonStore, resolveDataDir } from "@/lib/atomic-fs";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";

const DATA_DIR = resolveDataDir();
const DB_PATH = path.join(DATA_DIR, "master-database.json");
const CONFIG_PATH = path.join(DATA_DIR, "config.json");

export function createEmptyDatabase(): MasterDatabase {
  const { analytics, leaderboard } = computeAnalyticsAndLeaderboard([]);
  return {
    submissions: [],
    facultyReview: [],
    aiEvaluations: [],
    clearAnalysis: [],
    analytics: [analytics],
    leaderboard,
    reports: {},
    runLogs: [],
    auditLogs: [],
  };
}

function normalizeDatabase(raw: unknown): MasterDatabase {
  const empty = createEmptyDatabase();
  if (!raw || typeof raw !== "object") return empty;
  const parsed = raw as Partial<MasterDatabase>;
  const submissions = Array.isArray(parsed.submissions) ? parsed.submissions : [];
  const { analytics, leaderboard } = computeAnalyticsAndLeaderboard(submissions);
  return {
    submissions,
    facultyReview: Array.isArray(parsed.facultyReview) ? parsed.facultyReview : [],
    aiEvaluations: Array.isArray(parsed.aiEvaluations) ? parsed.aiEvaluations : [],
    clearAnalysis: Array.isArray(parsed.clearAnalysis) ? parsed.clearAnalysis : [],
    analytics:
      Array.isArray(parsed.analytics) && parsed.analytics.length > 0
        ? parsed.analytics
        : [analytics],
    leaderboard:
      Array.isArray(parsed.leaderboard) && parsed.leaderboard.length > 0
        ? parsed.leaderboard
        : leaderboard,
    reports:
      parsed.reports && typeof parsed.reports === "object" ? parsed.reports : {},
    runLogs: Array.isArray(parsed.runLogs) ? parsed.runLogs : [],
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
  };
}

const dbJsonStore = createJsonStore<MasterDatabase>(
  DB_PATH,
  createEmptyDatabase,
  normalizeDatabase
);

export function appendAuditLog(
  db: MasterDatabase,
  entry: Omit<AuditLogEntry, "id" | "timestamp">
): void {
  db.auditLogs.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (db.auditLogs.length > 250) {
    db.auditLogs = db.auditLogs.slice(0, 250);
  }
}

export async function recordAuditEvent(
  entry: Omit<AuditLogEntry, "id" | "timestamp">
): Promise<void> {
  await mutateDatabase((db) => {
    appendAuditLog(db, entry);
  });
}

export async function readDatabase(): Promise<MasterDatabase> {
  return dbJsonStore.read();
}

export async function mutateDatabase<T>(
  mutator: (db: MasterDatabase) => Promise<T> | T
): Promise<T> {
  return dbJsonStore.mutate(mutator);
}

export async function clearAllDatabase(actorId: string): Promise<MasterDatabase> {
  const empty = createEmptyDatabase();
  appendAuditLog(empty, {
    actorRole: "admin",
    actorId,
    action: "DATABASE_CLEARED",
    target: "master-database",
    outcome: "success",
    detail: "Cleared all submissions, evaluations, and reports",
  });
  await dbJsonStore.write(empty);
  return empty;
}

export function toStudentSafeSubmission(row: SubmissionRow): SubmissionRow {
  if (row.Evaluation_Status === "Approved" || row.QA_Status === "PASS") {
    return {
      ...row,
      QA_Issues: "",
    };
  }

  const rawIssues = String(row.QA_Issues || "").trim();
  const isInternalAiNotice =
    row.AI_Engine_Used === "not-configured" ||
    row.AI_Engine_Used === "error" ||
    /gemini api key|live gemini ai error/i.test(rawIssues);

  return {
    ...row,
    QA_Issues: isInternalAiNotice
      ? "Automated GitHub & live deployment checks are complete. Your submission is queued for organizer evaluation and final scoring."
      : rawIssues,
  };
}

export function isSubmissionOwnedByContact(
  row: SubmissionRow,
  contact: string
): boolean {
  const cleanContact = contact.trim().toLowerCase();
  const cleanOwner = (row.Owner_Contact || "").trim().toLowerCase();
  return Boolean(cleanContact && cleanOwner && cleanOwner === cleanContact);
}

export function findStudentOwnedTeams(
  db: MasterDatabase,
  contact: string
): Array<{ submission: SubmissionRow; hasReport: boolean }> {
  if (!contact.trim()) return [];
  return db.submissions
    .filter((s) => isSubmissionOwnedByContact(s, contact))
    .map((sub) => ({
      submission: toStudentSafeSubmission(sub),
      hasReport: Boolean(db.reports[sub.Team_ID]),
    }));
}

export function toPublicLeaderboard(db: MasterDatabase): PublicLeaderboardEntry[] {
  const rankMap = new Map<string, number>();
  for (const row of db.leaderboard) {
    rankMap.set(row.Team_ID, row.Rank);
  }

  return db.submissions
    .filter((s) => ["Evaluated", "Approved"].includes(s.Evaluation_Status))
    .map((s) => {
      const score =
        String(s.Faculty_Adjusted_Score ?? "").trim() !== ""
          ? Number(s.Faculty_Adjusted_Score)
          : String(s.Total_Score ?? "").trim() !== ""
            ? Number(s.Total_Score)
            : ("" as const);
      return {
        Rank: rankMap.get(s.Team_ID) ?? 999,
        Team_ID: s.Team_ID,
        Team_Name: s.Team_Name,
        Project_Title: s.Project_Title,
        Evaluation_Status: s.Evaluation_Status,
        Final_Score: score,
        Classification: s.Classification || "Evaluated",
      };
    })
    .sort((a, b) => a.Rank - b.Rank);
}

const configJsonStore = createJsonStore<Partial<RuntimeConfig>>(
  CONFIG_PATH,
  () => ({}),
  (raw) => (raw && typeof raw === "object" ? (raw as Partial<RuntimeConfig>) : {})
);

function pickNonEmpty(
  primary: string | undefined,
  envVal: string | undefined,
  fallback = ""
): string {
  const a = primary?.trim();
  if (a) return a;
  const b = envVal?.trim();
  if (b) return b;
  return fallback;
}

export async function readConfig(): Promise<RuntimeConfig> {
  const fileCfg = await configJsonStore.read().catch(() => ({} as Partial<RuntimeConfig>));

  const portNum = Number(fileCfg.smtpPort || process.env.SMTP_PORT || 465);

  return {
    geminiApiKey: pickNonEmpty(fileCfg.geminiApiKey, process.env.GEMINI_API_KEY),
    geminiModel: pickNonEmpty(
      fileCfg.geminiModel,
      process.env.GEMINI_MODEL,
      "gemini-3.5-flash-lite"
    ),
    githubToken: pickNonEmpty(fileCfg.githubToken, process.env.GITHUB_TOKEN),
    browserlessToken: pickNonEmpty(
      fileCfg.browserlessToken,
      process.env.BROWSERLESS_TOKEN
    ),
    n8nWebhookUrl: pickNonEmpty(fileCfg.n8nWebhookUrl, process.env.N8N_WEBHOOK_URL),
    agentmailApiKey: pickNonEmpty(
      fileCfg.agentmailApiKey,
      process.env.AGENTMAIL_API_KEY
    ),
    agentmailInboxId: pickNonEmpty(
      fileCfg.agentmailInboxId,
      process.env.AGENTMAIL_INBOX_ID
    ),
    smtpHost: pickNonEmpty(
      fileCfg.smtpHost,
      process.env.SMTP_HOST,
      "smtp.gmail.com"
    ),
    smtpPort: Number.isFinite(portNum) && portNum > 0 ? portNum : 465,
    smtpUser: pickNonEmpty(fileCfg.smtpUser, process.env.SMTP_USER),
    smtpPass: pickNonEmpty(fileCfg.smtpPass, process.env.SMTP_PASS),
    twilioAccountSid: pickNonEmpty(
      fileCfg.twilioAccountSid,
      process.env.TWILIO_ACCOUNT_SID
    ),
    twilioAuthToken: pickNonEmpty(
      fileCfg.twilioAuthToken,
      process.env.TWILIO_AUTH_TOKEN
    ),
    twilioFromNumber: pickNonEmpty(
      fileCfg.twilioFromNumber,
      process.env.TWILIO_FROM_NUMBER
    ),
  };
}

export async function writeConfig(
  patch: Partial<RuntimeConfig>
): Promise<PublicConfigStatus> {
  const current = await readConfig();
  const nextModel =
    patch.geminiModel !== undefined &&
    /^[A-Za-z0-9._:-]{3,64}$/.test(patch.geminiModel.trim())
      ? patch.geminiModel.trim()
      : current.geminiModel;

  let nextWebhook = current.n8nWebhookUrl;
  if (patch.n8nWebhookUrl !== undefined) {
    const trimmed = patch.n8nWebhookUrl.trim();
    if (trimmed === "") {
      nextWebhook = "";
    } else {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("n8nWebhookUrl must use http:// or https://");
      }
      nextWebhook = parsed.toString();
    }
  }

  const nextSmtpPort =
    patch.smtpPort !== undefined && Number.isFinite(Number(patch.smtpPort))
      ? Math.max(1, Math.min(65535, Math.round(Number(patch.smtpPort))))
      : current.smtpPort;

  const updated: RuntimeConfig = {
    geminiApiKey:
      patch.geminiApiKey !== undefined
        ? patch.geminiApiKey.trim()
        : current.geminiApiKey,
    geminiModel: nextModel,
    githubToken:
      patch.githubToken !== undefined
        ? patch.githubToken.trim()
        : current.githubToken,
    browserlessToken:
      patch.browserlessToken !== undefined
        ? patch.browserlessToken.trim()
        : current.browserlessToken,
    n8nWebhookUrl: nextWebhook,
    agentmailApiKey:
      patch.agentmailApiKey !== undefined
        ? patch.agentmailApiKey.trim()
        : current.agentmailApiKey,
    agentmailInboxId:
      patch.agentmailInboxId !== undefined
        ? patch.agentmailInboxId.trim()
        : current.agentmailInboxId,
    smtpHost:
      patch.smtpHost !== undefined && patch.smtpHost.trim()
        ? patch.smtpHost.trim()
        : current.smtpHost,
    smtpPort: nextSmtpPort,
    smtpUser:
      patch.smtpUser !== undefined ? patch.smtpUser.trim() : current.smtpUser,
    smtpPass:
      patch.smtpPass !== undefined ? patch.smtpPass.trim() : current.smtpPass,
    twilioAccountSid:
      patch.twilioAccountSid !== undefined
        ? patch.twilioAccountSid.trim()
        : current.twilioAccountSid,
    twilioAuthToken:
      patch.twilioAuthToken !== undefined
        ? patch.twilioAuthToken.trim()
        : current.twilioAuthToken,
    twilioFromNumber:
      patch.twilioFromNumber !== undefined
        ? patch.twilioFromNumber.trim()
        : current.twilioFromNumber,
  };
  await configJsonStore.write(updated);
  return toPublicConfigStatus(updated);
}

export function toPublicConfigStatus(cfg: RuntimeConfig): PublicConfigStatus {
  const mask = (key: string) =>
    key.length > 8 ? `${key.slice(0, 4)}...${key.slice(-4)}` : key ? "****" : "";
  return {
    hasGeminiKey: Boolean(cfg.geminiApiKey),
    geminiKeyPreview: mask(cfg.geminiApiKey),
    geminiModel: cfg.geminiModel,
    hasGithubToken: Boolean(cfg.githubToken),
    hasBrowserlessToken: Boolean(cfg.browserlessToken),
    n8nWebhookUrl: cfg.n8nWebhookUrl,
    hasAgentmailKey: Boolean(cfg.agentmailApiKey),
    agentmailInboxId: cfg.agentmailInboxId,
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    smtpUser: cfg.smtpUser,
    hasSmtpPass: Boolean(cfg.smtpPass),
    hasTwilioConfig: Boolean(
      cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber
    ),
    twilioFromNumber: cfg.twilioFromNumber,
  };
}
