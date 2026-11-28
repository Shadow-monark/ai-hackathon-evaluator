import { promises as fs } from "node:fs";
import path from "node:path";
import type {
  MasterDatabase,
  PublicConfigStatus,
  RuntimeConfig,
  SubmissionRow,
} from "@/lib/types";
import { computeAnalyticsAndLeaderboard } from "@/lib/evaluator/analytics";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "master-database.json");
const CONFIG_PATH = path.join(DATA_DIR, "config.json");

let writeQueue: Promise<unknown> = Promise.resolve();

function createSeedDatabase(): MasterDatabase {
  const now = new Date().toISOString();

  const evaluatedSample: SubmissionRow = {
    Team_ID: "TEAM-101",
    Team_Name: "CodeForge Builders",
    Project_Title: "Campus Pulse AI",
    Student_Names: "Aarav Sharma, Priya Verma",
    Problem_Statement:
      "Students miss university circular updates and exam deadline overrides across fragmented WhatsApp groups.",
    GitHub_URL: "https://github.com/octocat/Hello-World",
    Live_Website_URL: "https://example.com",
    Frontend_Prompt:
      "Build a responsive Next.js student dashboard with deadline filters by branch and semester, inline verification badges, and accessible error alerts.",
    Backend_Prompt:
      "Create REST API routes with strict JSON validation, PostgreSQL schema persistence, conflict detection between old and new circulars, and structured error codes.",
    Submission_ID: "TEAM-101_v1",
    Submission_Version: "1",
    Evaluation_Status: "Evaluated",
    Processing_Attempts: 1,
    QA_Status: "PASS",
    QA_Issues: "",
    Last_Updated: now,
    Deployment_Score: 20,
    Frontend_Score: 17,
    Backend_Score: 21,
    Evidence_Score: 15,
    Prompt_Engineering_Score: 16.4,
    Total_Score: 89.4,
    Combined_CLEAR: 41,
    Classification: "Very Good",
    Confidence: 0.84,
    Frontend_CLEAR_JSON: JSON.stringify({
      C: { score: 4, justification: "Clear student audience and deadline problem." },
      L: { score: 4, justification: "Structured layout and user flow." },
      E: { score: 4, justification: "Concrete filters and accessibility details." },
      A: { score: 4, justification: "Includes validation and fallback rules." },
      R: { score: 4, justification: "Measurable UI verification cues." },
      total: 20,
      max: 25,
      strongest: "C (Context)",
      weakest: "E (Explicitness)",
      improvements: ["Add explicit mobile breakpoint targets."],
    }),
    Backend_CLEAR_JSON: JSON.stringify({
      C: { score: 4, justification: "Defines circular conflict domain clearly." },
      L: { score: 4, justification: "Sequential ingestion to API flow." },
      E: { score: 5, justification: "Specifies PostgreSQL and JSON schemas." },
      A: { score: 4, justification: "Defines conflict handling and validation." },
      R: { score: 4, justification: "Defines structured error payloads." },
      total: 21,
      max: 25,
      strongest: "E (Explicitness)",
      weakest: "A (Constraints/Adaptation)",
      improvements: ["Include rate-limiting threshold."],
    }),
    Google_Docs_URL: "/api/reports/TEAM-101?format=html",
    PDF_Report_URL: "/api/reports/TEAM-101?format=html",
    Faculty_Adjusted_Score: "",
  };

  const pendingValidSample: SubmissionRow = {
    Team_ID: "TEAM-102",
    Team_Name: "ByteVanguard",
    Project_Title: "DocuVerify Portal",
    Student_Names: "Rohan Mehta, Ananya Singh",
    Problem_Statement:
      "Manual verification of hackathon GitHub repos and deployed URLs takes hours and misses console errors.",
    GitHub_URL: "https://github.com/octocat/Hello-World",
    Live_Website_URL: "https://example.com",
    Frontend_Prompt:
      "Design a dual Student and Admin hackathon evaluation portal in Next.js and Tailwind CSS with form validation summaries, status badges, and printable PDF reports.",
    Backend_Prompt:
      "Implement Node.js API endpoints to validate 9 mandatory fields, fetch GitHub trees, audit live URLs, compute CLEAR scores, and update leaderboard analytics with strict error handling.",
    Submission_ID: "TEAM-102_v1",
    Submission_Version: "1",
    Evaluation_Status: "Pending",
    Processing_Attempts: 0,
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

  const pendingIncompleteSample: SubmissionRow = {
    Team_ID: "TEAM-103",
    Team_Name: "QuickHack",
    Project_Title: "Smart Notice Board",
    Student_Names: "Karan Patel",
    Problem_Statement: "",
    GitHub_URL: "not-a-valid-github-link",
    Live_Website_URL: "https://example.com",
    Frontend_Prompt: "Make a nice student website.",
    Backend_Prompt: "Make a backend.",
    Submission_ID: "TEAM-103_v1",
    Submission_Version: "1",
    Evaluation_Status: "Pending",
    Processing_Attempts: 0,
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

  const reviewReqSample: SubmissionRow = {
    Team_ID: "TEAM-104",
    Team_Name: "Nebula Devs",
    Project_Title: "LabMate Scheduler",
    Student_Names: "Sneha Gupta, Devansh Joshi",
    Problem_Statement:
      "College lab slot bookings overlap without real-time conflict checking.",
    GitHub_URL: "https://github.com/octocat/Hello-World",
    Live_Website_URL: "https://example.com",
    Frontend_Prompt: "Build lab slot calendar UI.",
    Backend_Prompt: "Store bookings in JSON API.",
    Submission_ID: "TEAM-104_v1",
    Submission_Version: "1",
    Evaluation_Status: "Review Required",
    Processing_Attempts: 1,
    QA_Status: "REVIEW_REQUIRED",
    QA_Issues: "Low confidence (0.52)",
    Last_Updated: now,
    Deployment_Score: 18,
    Frontend_Score: 13,
    Backend_Score: 14,
    Evidence_Score: 12,
    Prompt_Engineering_Score: 9.6,
    Total_Score: 66.6,
    Combined_CLEAR: 24,
    Classification: "Satisfactory",
    Confidence: 0.52,
    Frontend_CLEAR_JSON: "",
    Backend_CLEAR_JSON: "",
    Google_Docs_URL: "",
    PDF_Report_URL: "",
    Faculty_Adjusted_Score: "",
  };

  const submissions = [
    evaluatedSample,
    pendingValidSample,
    pendingIncompleteSample,
    reviewReqSample,
  ];
  const { analytics, leaderboard } = computeAnalyticsAndLeaderboard(submissions);

  return {
    submissions,
    facultyReview: [
      {
        Team_ID: "TEAM-104",
        AI_Total_Score: 66.6,
        Faculty_Adjusted_Score: "",
        Review_Reason: "Low confidence (0.52)",
        Evidence_Notes:
          "Classification: Satisfactory | Confidence: 0.52 | Repo: https://github.com/octocat/Hello-World | Live: https://example.com",
        Reviewer: "",
        Review_Status: "Pending Review",
        Faculty_Comments: "",
        Updated_At: now,
      },
    ],
    aiEvaluations: [
      {
        Team_ID: "TEAM-101",
        Submission_ID: "TEAM-101_v1",
        Total_Score: 89.4,
        Frontend_Score: 17,
        Backend_Score: 21,
        Deployment_Score: 20,
        Evidence_Score: 15,
        Prompt_Engineering_Score: 16.4,
        Confidence: 0.84,
        QA_Status: "PASS",
        Full_Evaluation_JSON: JSON.stringify({
          team: { Team_ID: "TEAM-101", Team_Name: "CodeForge Builders" },
          scores: { Total_Score: 89.4, Classification: "Very Good" },
        }),
        Last_Updated: now,
      },
    ],
    clearAnalysis: [
      {
        Team_ID: "TEAM-101",
        Frontend_CLEAR_JSON: evaluatedSample.Frontend_CLEAR_JSON,
        Backend_CLEAR_JSON: evaluatedSample.Backend_CLEAR_JSON,
        Combined_CLEAR: 41,
        Prompt_Engineering_Score: 16.4,
        Overall_Assessment:
          "Strong CLEAR prompt engineering with explicit schemas and constraints.",
        Last_Updated: now,
      },
    ],
    analytics: [analytics],
    leaderboard,
    reports: {
      "TEAM-101": {
        teamId: "TEAM-101",
        reportTitle: "AI_Hackathon_Report_TEAM-101_v1",
        reportText:
          "1. Team Details\nTeam: TEAM-101 - CodeForge Builders\nProject: Campus Pulse AI\n\n2. Overall Score\n89.4/100 (Very Good)\n\n3. Component Breakdown\n- Deployment: 20/20\n- Frontend: 17/20\n- Backend: 21/25\n- Evidence: 15/15\n- Prompt Engineering: 16.4/20",
        html: "<!DOCTYPE html><html><body><h1>AI Hackathon Evaluation Report</h1><p><b>Team:</b> TEAM-101 - CodeForge Builders | <b>Project:</b> Campus Pulse AI</p><p><b>Final Score:</b> 89.4/100 (Very Good)</p></body></html>",
        engineMode: "built-in-rubric",
        generatedAt: now,
      },
    },
    runLogs: [],
  };
}

async function ensureDirs(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function readDatabase(): Promise<MasterDatabase> {
  await ensureDirs();
  try {
    const raw = await fs.readFile(DB_PATH, "utf8");
    return JSON.parse(raw) as MasterDatabase;
  } catch {
    const seed = createSeedDatabase();
    await fs.writeFile(DB_PATH, JSON.stringify(seed, null, 2), "utf8");
    return seed;
  }
}

export async function writeDatabase(db: MasterDatabase): Promise<void> {
  await ensureDirs();
  const next = writeQueue.then(() =>
    fs.writeFile(DB_PATH, JSON.stringify(db, null, 2), "utf8")
  );
  writeQueue = next.catch(() => undefined);
  await next;
}

export async function mutateDatabase<T>(
  mutator: (db: MasterDatabase) => Promise<T> | T
): Promise<T> {
  const result = writeQueue.then(async () => {
    const db = await readDatabase();
    const res = await mutator(db);
    await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2), "utf8");
    return res;
  });
  writeQueue = result.catch(() => undefined);
  return result;
}

export async function resetDemoDatabase(): Promise<MasterDatabase> {
  const seed = createSeedDatabase();
  await writeDatabase(seed);
  return seed;
}

export async function readConfig(): Promise<RuntimeConfig> {
  await ensureDirs();
  let fileCfg: Partial<RuntimeConfig> = {};
  try {
    fileCfg = JSON.parse(
      await fs.readFile(CONFIG_PATH, "utf8")
    ) as Partial<RuntimeConfig>;
  } catch {
    fileCfg = {};
  }

  return {
    geminiApiKey:
      fileCfg.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "",
    geminiModel:
      fileCfg.geminiModel ??
      process.env.GEMINI_MODEL ??
      "gemini-2.5-flash",
    githubToken: fileCfg.githubToken ?? process.env.GITHUB_TOKEN ?? "",
    browserlessToken:
      fileCfg.browserlessToken ?? process.env.BROWSERLESS_TOKEN ?? "",
    n8nWebhookUrl:
      fileCfg.n8nWebhookUrl ?? process.env.N8N_WEBHOOK_URL ?? "",
  };
}

export async function writeConfig(
  patch: Partial<RuntimeConfig>
): Promise<PublicConfigStatus> {
  const current = await readConfig();
  const updated: RuntimeConfig = {
    geminiApiKey:
      patch.geminiApiKey !== undefined
        ? patch.geminiApiKey.trim()
        : current.geminiApiKey,
    geminiModel:
      patch.geminiModel !== undefined && patch.geminiModel.trim()
        ? patch.geminiModel.trim()
        : current.geminiModel,
    githubToken:
      patch.githubToken !== undefined
        ? patch.githubToken.trim()
        : current.githubToken,
    browserlessToken:
      patch.browserlessToken !== undefined
        ? patch.browserlessToken.trim()
        : current.browserlessToken,
    n8nWebhookUrl:
      patch.n8nWebhookUrl !== undefined
        ? patch.n8nWebhookUrl.trim()
        : current.n8nWebhookUrl,
  };
  await ensureDirs();
  await fs.writeFile(CONFIG_PATH, JSON.stringify(updated, null, 2), "utf8");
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
  };
}
