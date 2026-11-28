import { NextResponse } from "next/server";
import { readConfig, readDatabase, toPublicConfigStatus } from "@/lib/storage";

export async function GET() {
  const [db, cfg] = await Promise.all([readDatabase(), readConfig()]);
  return NextResponse.json({
    ok: true,
    engineStatus: cfg.geminiApiKey ? "live-gemini" : "built-in-rubric",
    counts: {
      submissions: db.submissions.length,
      facultyReview: db.facultyReview.length,
      aiEvaluations: db.aiEvaluations.length,
      clearAnalysis: db.clearAnalysis.length,
      analytics: db.analytics.length,
      leaderboard: db.leaderboard.length,
    },
    config: toPublicConfigStatus(cfg),
  });
}
