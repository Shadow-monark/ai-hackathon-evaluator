import type { Metadata } from "next";
import { EvaluatorShell } from "@/components/EvaluatorShell";
import {
  getPublicEvaluatorById,
  getServerSession,
} from "@/lib/security/auth";
import { readConfig, readDatabase } from "@/lib/storage";
import type { EvaluatorWorkspacePayload } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "HackEval — Teacher Evaluator Desk",
};

export default async function EvaluatorPage() {
  const [session, cfg] = await Promise.all([getServerSession(), readConfig()]);
  const otpChannels = {
    emailReady: Boolean(cfg.smtpUser && cfg.smtpPass),
    phoneReady: Boolean(
      cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber
    ),
  };
  let initialWorkspace: EvaluatorWorkspacePayload | null = null;

  if (session?.role === "evaluator") {
    const [evaluator, db] = await Promise.all([
      getPublicEvaluatorById(session.sub),
      readDatabase(),
    ]);
    if (evaluator && evaluator.active) {
      const assignments = db.assignments.filter(
        (a) => a.evaluatorId === evaluator.id
      );
      const allowedTeamIds = new Set(assignments.map((a) => a.teamId));
      initialWorkspace = {
        evaluator,
        assignments,
        teams: db.submissions.filter((s) => allowedTeamIds.has(s.Team_ID)),
        myEvaluations: db.teacherEvaluations.filter(
          (ev) => ev.evaluatorId === evaluator.id && allowedTeamIds.has(ev.teamId)
        ),
        availableReportTeamIds: db.submissions
          .filter(
            (s) => allowedTeamIds.has(s.Team_ID) && Boolean(db.reports[s.Team_ID])
          )
          .map((s) => s.Team_ID),
      };
    }
  }

  return (
    <EvaluatorShell
      initialWorkspace={initialWorkspace}
      otpChannels={otpChannels}
    />
  );
}
