import { StudentShell } from "@/components/StudentShell";
import { getServerSession } from "@/lib/security/auth";
import { readConfig, readDatabase, toPublicLeaderboard } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const resolved = await searchParams;
  if (resolved.view === "admin") {
    const { redirect } = await import("next/navigation");
    redirect("/admin");
  }

  const [db, cfg, session] = await Promise.all([
    readDatabase(),
    readConfig(),
    getServerSession(),
  ]);

  const publicLeaderboard = toPublicLeaderboard(db);
  const mySubmission =
    session?.role === "student"
      ? db.submissions.find((s) => s.Team_ID === session.sub) ?? null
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
      initialLeaderboard={publicLeaderboard}
      submittedCount={db.submissions.length}
      hasGeminiKey={Boolean(cfg.geminiApiKey)}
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
