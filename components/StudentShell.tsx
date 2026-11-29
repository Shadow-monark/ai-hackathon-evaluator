"use client";

import { useCallback, useState } from "react";
import {
  Compass,
  GraduationCap,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Phone,
  Send,
} from "lucide-react";
import type {
  OtpChannel,
  PublicLeaderboardEntry,
  SubmissionRow,
} from "@/lib/types";
import { StudentPortal, type UnlockedTeamData } from "@/components/StudentPortal";
import { OtpVerifyStep, type OtpChallengeState } from "@/components/OtpVerifyStep";
import { ReportModal } from "@/components/ReportModal";

interface StudentSessionView {
  id: string;
  name: string;
  verifiedContact: string;
}

export function StudentShell({
  initialSession,
  initialLeaderboard,
  submittedCount,
  hasGeminiKey,
  otpChannels = { emailReady: false, phoneReady: false },
  initialUnlockedTeam,
}: {
  initialSession: StudentSessionView | null;
  initialLeaderboard: PublicLeaderboardEntry[];
  submittedCount: number;
  hasGeminiKey: boolean;
  otpChannels?: { emailReady: boolean; phoneReady: boolean };
  initialUnlockedTeam: UnlockedTeamData | null;
}) {
  const [studentSession, setStudentSession] = useState<StudentSessionView | null>(
    initialSession
  );
  const [channel, setChannel] = useState<OtpChannel>("email");
  const [studentName, setStudentName] = useState("");
  const [contact, setContact] = useState("");
  const [challenge, setChallenge] = useState<OtpChallengeState | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  const [mode, setMode] = useState<"submit" | "track">("submit");
  const [leaderboard, setLeaderboard] =
    useState<PublicLeaderboardEntry[]>(initialLeaderboard);
  const [totalCount, setTotalCount] = useState<number>(submittedCount);
  const [unlockedTeam, setUnlockedTeam] = useState<UnlockedTeamData | null>(
    initialUnlockedTeam
  );
  const [reportTeamId, setReportTeamId] = useState<string | null>(null);

  const refreshPublicStandings = useCallback(async () => {
    const res = await fetch("/api/submissions", { cache: "no-store" });
    const data = (await res.json()) as {
      ok?: boolean;
      leaderboard?: PublicLeaderboardEntry[];
      submittedCount?: number;
    };
    if (res.ok && data.leaderboard) {
      setLeaderboard(data.leaderboard);
      if (typeof data.submittedCount === "number") {
        setTotalCount(data.submittedCount);
      }
    }
  }, []);

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "student",
          channel,
          name: studentName.trim(),
          contact: contact.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        challengeId?: string;
        channel?: OtpChannel;
        provider?: string;
        destinationMasked?: string;
        error?: string;
      };
      if (!res.ok || !data.challengeId || !data.channel || !data.destinationMasked) {
        throw new Error(data.error || "Failed to send OTP");
      }
      setChallenge({
        challengeId: data.challengeId,
        channel: data.channel,
        provider: data.provider || "server-console",
        destinationMasked: data.destinationMasked,
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to send OTP");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setStudentSession(null);
    setUnlockedTeam(null);
    setChallenge(null);
    setContact("");
  }

  const handleSubmittedSuccess = useCallback(
    async (submission: SubmissionRow) => {
      setUnlockedTeam({
        submission,
        assignedTeachers: [],
        teacherFeedback: [],
        hasReport: false,
      });
      await refreshPublicStandings();
    },
    [refreshPublicStandings]
  );

  // Strict OTP-verified login gate for Student Portal (zero Admin/Teacher links exposed!)
  if (!studentSession) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <div className="glass-widget w-full max-w-md rounded-[32px] p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                HackEval Student Portal
              </h1>
              <p className="text-xs text-slate-600">
                Verify with your Gmail or Mobile OTP to submit & track your team.
              </p>
            </div>
          </div>

          {!challenge ? (
            <form onSubmit={handleSendOtp} className="mt-6 space-y-4">
              {authError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
                >
                  {authError}
                </div>
              )}

              <div className="glass-pill grid grid-cols-2 gap-1 rounded-full p-1">
                <button
                  type="button"
                  onClick={() => {
                    setChannel("email");
                    setContact("");
                    setAuthError("");
                  }}
                  className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                    channel === "email"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-700 hover:text-slate-950"
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  Gmail / Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChannel("phone");
                    setContact("");
                    setAuthError("");
                  }}
                  className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                    channel === "phone"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-700 hover:text-slate-950"
                  }`}
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  Mobile Number
                </button>
              </div>

              <div>
                <label
                  htmlFor="stu-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Your Full Name *
                </label>
                <input
                  id="stu-name"
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Enter your name"
                  className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-contact"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {channel === "email" ? "Gmail / Email Address *" : "Mobile Number (with +91) *"}
                </label>
                <input
                  id="stu-contact"
                  type={channel === "email" ? "email" : "tel"}
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={
                    channel === "email" ? "student@gmail.com" : "+919876543210"
                  }
                  className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              {((channel === "email" && !otpChannels.emailReady) ||
                (channel === "phone" && !otpChannels.phoneReady)) && (
                <div
                  role="status"
                  className="rounded-2xl border border-amber-400/60 bg-amber-50/90 px-4 py-3 text-[11px] text-amber-950"
                >
                  {channel === "email"
                    ? "Gmail OTP delivery is not configured on the server yet. Organizer must set SMTP_USER & SMTP_PASS."
                    : "Mobile SMS OTP (Twilio) is not configured yet. Switch to Gmail OTP or contact the Organizer."}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60"
              >
                {authLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                )}
                Send 6-Digit OTP
              </button>
            </form>
          ) : (
            <OtpVerifyStep
              expectedRole="student"
              challenge={challenge}
              onBack={() => setChallenge(null)}
              onVerified={({ session }) => {
                setStudentSession({
                  id: session.id,
                  name: session.name,
                  verifiedContact: session.verifiedContact || contact.trim(),
                });
                setChallenge(null);
              }}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6">
      <header className="mx-auto mb-8 max-w-5xl">
        <div className="glass-widget flex flex-wrap items-center justify-between gap-4 rounded-full px-5 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900">HackEval</h1>
              <p className="text-[11px] text-slate-500">
                {studentSession.verifiedContact}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Student Views"
            className="glass-pill inline-flex rounded-full p-1"
          >
            <button
              type="button"
              onClick={() => setMode("submit")}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                mode === "submit"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-950"
              }`}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Submit Project
            </button>
            <button
              type="button"
              onClick={() => setMode("track")}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                mode === "track"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-950"
              }`}
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              Track Score
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="glass-pill hidden rounded-full px-3 py-1 font-mono text-[11px] text-slate-700 md:inline-flex">
              {hasGeminiKey ? "Live Gemini + Faculty" : "Verified + Faculty"}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-white/75"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl pb-12">
        <StudentPortal
          mode={mode}
          leaderboard={leaderboard}
          submittedCount={totalCount}
          unlockedTeam={unlockedTeam}
          onTeamUnlocked={setUnlockedTeam}
          onSwitchMode={setMode}
          onSubmitted={handleSubmittedSuccess}
          onOpenReport={(teamId) => setReportTeamId(teamId)}
        />
      </main>

      <ReportModal
        teamId={reportTeamId}
        onClose={() => setReportTeamId(null)}
      />
    </div>
  );
}
