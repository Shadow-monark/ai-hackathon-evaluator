import { StudentShell } from "@/components/StudentShell";
import { getServerSession } from "@/lib/security/auth";
import { readConfig, readDatabase, toPublicLeaderboard } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [db, cfg, session] = await Promise.all([
    readDatabase(),
    readConfig(),
    getServerSession(),
  ]);

  const isStudent = session?.role === "student";
  const studentContact = isStudent
    ? session.verifiedContact || session.sub
    : "";

  const mySubmission =
    isStudent && studentContact
      ? db.submissions.find((s) => s.Owner_Contact === studentContact) ?? null
      : null;

  const myAssignedTeachers = mySubmission
    ? db.assignments
        .filter((a) => a.teamId === mySubmission.Team_ID)
        .map((a) => ({ evaluatorName: a.evaluatorName, status: a.status }))
    : [];

  const myTeacherFeedback = mySubmission
    ? db.teacherEvaluations
        .filter((ev) => ev.teamId === mySubmission.Team_ID)
        .map((ev) => ({
          evaluatorName: ev.evaluatorName,
          totalScore: ev.totalScore,
          recommendation: ev.recommendation,
          strengths: ev.strengths,
          improvements: ev.improvements,
          comments: ev.comments,
          submittedAt: ev.submittedAt,
        }))
    : [];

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
        emailReady: Boolean(cfg.smtpUser && cfg.smtpPass),
        phoneReady: Boolean(
          cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber
        ),
      }}
      initialUnlockedTeam={
        mySubmission
          ? {
              submission: mySubmission,
              assignedTeachers: myAssignedTeachers,
              teacherFeedback: myTeacherFeedback,
              hasReport: Boolean(db.reports[mySubmission.Team_ID]),
            }
          : null
      }
    />
  );
}
