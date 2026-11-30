import { StudentShell } from "@/components/StudentShell";
import { getServerSession } from "@/lib/security/auth";
import {
  readConfig,
  readDatabase,
  toPublicLeaderboard,
  toStudentSafeSubmission,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [db, cfg, session] = await Promise.all([
    readDatabase(),
    readConfig(),
    getServerSession("student"),
  ]);

  const isStudent = session?.role === "student";
  const studentContact = isStudent
    ? session.verifiedContact || session.sub
    : "";

  const mySubmission =
    isStudent && studentContact
      ? db.submissions.find((s) => s.Owner_Contact === studentContact) ?? null
      : null;

  return (
    <StudentShell
      initialSession={
        isStudent && session
          ? {
              id: session.sub,
              name: session.name,
              verifiedContact: studentContact,
            }
          : null
      }
      initialLeaderboard={toPublicLeaderboard(db)}
      submittedCount={db.submissions.length}
      hasGeminiKey={Boolean(cfg.geminiApiKey)}
      otpChannels={{
        emailReady: Boolean(
          cfg.agentmailApiKey || (cfg.smtpUser && cfg.smtpPass)
        ),
        phoneReady: Boolean(
          cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber
        ),
      }}
      initialUnlockedTeam={
        mySubmission
          ? {
              submission: toStudentSafeSubmission(mySubmission),
              hasReport: Boolean(db.reports[mySubmission.Team_ID]),
            }
          : null
      }
    />
  );
}
