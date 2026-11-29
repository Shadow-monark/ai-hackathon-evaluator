import { NextResponse } from "next/server";
import { getStorageBackendMode } from "@/lib/atomic-fs";
import { isAdminSetupRequired } from "@/lib/security/auth";
import { readConfig, readDatabase } from "@/lib/storage";

export async function GET() {
  const [db, cfg, setupRequired] = await Promise.all([
    readDatabase(),
    readConfig(),
    isAdminSetupRequired(),
  ]);

  const evaluatedCount = db.submissions.filter((s) =>
    ["Evaluated", "Approved"].includes(s.Evaluation_Status)
  ).length;

  return NextResponse.json({
    ok: true,
    setupRequired,
    storageBackend: getStorageBackendMode(),
    engineStatus: cfg.geminiApiKey ? "live-gemini" : "deterministic",
    otpChannels: {
      emailReady: Boolean(cfg.agentmailApiKey || (cfg.smtpUser && cfg.smtpPass)),
      phoneReady: Boolean(
        cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber
      ),
    },
    counts: {
      submissions: db.submissions.length,
      evaluated: evaluatedCount,
    },
  });
}
