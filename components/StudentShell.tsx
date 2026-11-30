"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Compass,
  GraduationCap,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Phone,
  Send,
  UserPlus,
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
  initialMyTeams,
}: {
  initialSession: StudentSessionView | null;
  initialLeaderboard: PublicLeaderboardEntry[];
  submittedCount: number;
  hasGeminiKey: boolean;
  otpChannels?: { emailReady: boolean; phoneReady: boolean };
  initialUnlockedTeam: UnlockedTeamData | null;
  initialMyTeams?: UnlockedTeamData[];
}) {
  const router = useRouter();
  const [studentSession, setStudentSession] = useState<StudentSessionView | null>(
    initialSession
  );

  const anyOtpReady = otpChannels.emailReady || otpChannels.phoneReady;
  const [authTab, setAuthTab] = useState<"signin" | "signup">("signin");
  const [signInMethod, setSignInMethod] = useState<"otp" | "password">(
    anyOtpReady ? "otp" : "password"
  );
  const [channel, setChannel] = useState<OtpChannel>(
    !otpChannels.emailReady && otpChannels.phoneReady ? "phone" : "email"
  );
  const [studentName, setStudentName] = useState("");
  const [contact, setContact] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [challenge, setChallenge] = useState<OtpChallengeState | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  const resolvedInitialTeams =
    initialMyTeams ?? (initialUnlockedTeam ? [initialUnlockedTeam] : []);
  const [mode, setMode] = useState<"submit" | "track">(
    initialUnlockedTeam ? "track" : "submit"
  );
  const [leaderboard, setLeaderboard] =
    useState<PublicLeaderboardEntry[]>(initialLeaderboard);
  const [totalCount, setTotalCount] = useState<number>(submittedCount);
  const [myTeams, setMyTeams] =
    useState<UnlockedTeamData[]>(resolvedInitialTeams);
  const [unlockedTeam, setUnlockedTeam] = useState<UnlockedTeamData | null>(
    initialUnlockedTeam
  );
  const [reportTeamId, setReportTeamId] = useState<string | null>(null);

  const activeChannel: OtpChannel =
    otpChannels.emailReady && !otpChannels.phoneReady
      ? "email"
      : !otpChannels.emailReady && otpChannels.phoneReady
        ? "phone"
        : channel;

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

  const hydrateMyTeamsAfterLogin = useCallback(async () => {
    try {
      const res = await fetch("/api/student/lookup", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        teams?: UnlockedTeamData[];
      };
      if (data.ok && Array.isArray(data.teams)) {
        setMyTeams(data.teams);
        if (data.teams.length > 0) {
          setUnlockedTeam(data.teams[0]);
          setMode("track");
        } else {
          setUnlockedTeam(null);
          setMode("submit");
        }
      }
    } catch {
      // Non-fatal: student can still use lookup or submit manually
    }
  }, []);

  async function handlePasswordSignIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "student",
          mode: "password",
          contact: contact.trim(),
          password,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        session?: { id: string; name: string; verifiedContact?: string };
        error?: string;
      };
      if (!res.ok || !data.ok || !data.session) {
        throw new Error(data.error || "Sign in failed");
      }
      await Promise.all([hydrateMyTeamsAfterLogin(), refreshPublicStandings()]);
      setStudentSession({
        id: data.session.id,
        name: data.session.name,
        verifiedContact: data.session.verifiedContact || contact.trim(),
      });
      setPassword("");
      router.refresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      setAuthError("Passwords do not match");
      return;
    }
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: studentName.trim(),
          contact: contact.trim(),
          password,
          verifyWithOtp: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        step?: "otp_required" | "authenticated";
        challengeId?: string;
        channel?: OtpChannel;
        provider?: string;
        destinationMasked?: string;
        session?: { id: string; name: string; verifiedContact?: string };
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Sign up failed");
      }
      if (
        data.step === "otp_required" &&
        data.challengeId &&
        data.channel &&
        data.destinationMasked
      ) {
        setChallenge({
          challengeId: data.challengeId,
          channel: data.channel,
          provider: data.provider || "agentmail",
          destinationMasked: data.destinationMasked,
        });
        return;
      }
      if (!data.session) {
        throw new Error("Registration did not return a session");
      }
      await Promise.all([hydrateMyTeamsAfterLogin(), refreshPublicStandings()]);
      setStudentSession({
        id: data.session.id,
        name: data.session.name,
        verifiedContact: data.session.verifiedContact || contact.trim(),
      });
      setPassword("");
      setConfirmPassword("");
      router.refresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign up failed");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSendLoginOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "student",
          channel: activeChannel,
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
        provider: data.provider || "agentmail",
        destinationMasked: data.destinationMasked,
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to send OTP");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "student" }),
    });
    setStudentSession(null);
    setMyTeams([]);
    setUnlockedTeam(null);
    setMode("submit");
    setAuthTab("signin");
    setChallenge(null);
    setContact("");
    setPassword("");
    setConfirmPassword("");
  }

  const handleSubmittedSuccess = useCallback(
    async (submission: SubmissionRow, hasReport = false) => {
      const updatedEntry: UnlockedTeamData = { submission, hasReport };
      setUnlockedTeam(updatedEntry);
      setMyTeams((prev) => {
        const rest = prev.filter(
          (item) => item.submission.Team_ID !== submission.Team_ID
        );
        return [updatedEntry, ...rest];
      });
      await refreshPublicStandings();
    },
    [refreshPublicStandings]
  );

  // Unified 2-Tab Student Auth Gate (Sign In [Email OTP | Password] or Verified Sign Up)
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
                Sign in or create a verified student account to submit &amp; track your project.
              </p>
            </div>
          </div>

          {!challenge && (
            <div
              role="tablist"
              aria-label="Account Access"
              className="glass-pill mt-5 grid grid-cols-2 gap-1 rounded-full p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === "signin"}
                onClick={() => {
                  setAuthTab("signin");
                  setAuthError("");
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold transition ${
                  authTab === "signin"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === "signup"}
                onClick={() => {
                  setAuthTab("signup");
                  setAuthError("");
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold transition ${
                  authTab === "signup"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Up
              </button>
            </div>
          )}

          {challenge ? (
            <OtpVerifyStep
              expectedRole="student"
              challenge={challenge}
              onBack={() => {
                setChallenge(null);
                setAuthError("");
              }}
              onVerified={async ({ session }) => {
                await Promise.all([
                  hydrateMyTeamsAfterLogin(),
                  refreshPublicStandings(),
                ]);
                setStudentSession({
                  id: session.id,
                  name: session.name,
                  verifiedContact: session.verifiedContact || contact.trim(),
                });
                setPassword("");
                setConfirmPassword("");
                setChallenge(null);
                router.refresh();
              }}
            />
          ) : authTab === "signin" ? (
            <div className="mt-5 space-y-4">
              {anyOtpReady && (
                <div className="glass-pill grid grid-cols-2 gap-1 rounded-full p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSignInMethod("otp");
                      setAuthError("");
                    }}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                      signInMethod === "otp"
                        ? "bg-white text-indigo-700 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    Email OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSignInMethod("password");
                      setAuthError("");
                    }}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                      signInMethod === "password"
                        ? "bg-white text-indigo-700 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    Password
                  </button>
                </div>
              )}

              {signInMethod === "otp" && anyOtpReady ? (
                <form onSubmit={handleSendLoginOtp} className="space-y-4">
                  {authError && (
                    <div
                      role="alert"
                      className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
                    >
                      {authError}
                    </div>
                  )}

                  {otpChannels.phoneReady && otpChannels.emailReady && (
                    <div className="glass-pill grid grid-cols-2 gap-1 rounded-full p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setChannel("email");
                          setContact("");
                          setAuthError("");
                        }}
                        className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                          activeChannel === "email"
                            ? "bg-indigo-600 text-white shadow-sm"
                            : "text-slate-700 hover:text-slate-950"
                        }`}
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        Email
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChannel("phone");
                          setContact("");
                          setAuthError("");
                        }}
                        className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                          activeChannel === "phone"
                            ? "bg-indigo-600 text-white shadow-sm"
                            : "text-slate-700 hover:text-slate-950"
                        }`}
                      >
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                        Mobile SMS
                      </button>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="stu-otp-contact"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {activeChannel === "email"
                        ? "Gmail / Email Address *"
                        : "Mobile Number (with +91) *"}
                    </label>
                    <input
                      id="stu-otp-contact"
                      type={activeChannel === "email" ? "email" : "tel"}
                      required
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder={
                        activeChannel === "email"
                          ? "student@gmail.com"
                          : "+919876543210"
                      }
                      className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400"
                    />
                  </div>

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
                    Send 6-Digit Login OTP
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePasswordSignIn} className="space-y-4">
                  {authError && (
                    <div
                      role="alert"
                      className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
                    >
                      {authError}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="stu-login-contact"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Gmail / Email or Mobile Number *
                    </label>
                    <input
                      id="stu-login-contact"
                      type="text"
                      required
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder="student@gmail.com or +919876543210"
                      className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="stu-login-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Password *
                    </label>
                    <input
                      id="stu-login-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60"
                  >
                    {authLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <LogIn className="h-4 w-4" aria-hidden="true" />
                    )}
                    Sign In
                  </button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleSignUp} className="mt-5 space-y-3.5">
              {authError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
                >
                  {authError}
                </div>
              )}

              <div>
                <label
                  htmlFor="stu-signup-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Full Name *
                </label>
                <input
                  id="stu-signup-name"
                  type="text"
                  required
                  minLength={2}
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Enter your full name"
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-signup-contact"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {otpChannels.phoneReady
                    ? "Gmail / Email or Mobile Number *"
                    : "Gmail / Email Address *"}
                </label>
                <input
                  id="stu-signup-contact"
                  type={otpChannels.phoneReady ? "text" : "email"}
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={
                    otpChannels.phoneReady
                      ? "student@gmail.com or +919876543210"
                      : "student@gmail.com"
                  }
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-signup-pass"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Create Password * (min 6 characters)
                </label>
                <input
                  id="stu-signup-pass"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="stu-signup-confirm"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Confirm Password *
                </label>
                <input
                  id="stu-signup-confirm"
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60"
              >
                {authLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                )}
                {otpChannels.emailReady
                  ? "Verify Email OTP & Sign Up"
                  : "Create Account & Continue"}
              </button>
            </form>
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
              {hasGeminiKey ? "Live Gemini AI + Admin" : "Automated Checks + Admin"}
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
          key={studentSession.id}
          mode={mode}
          leaderboard={leaderboard}
          submittedCount={totalCount}
          myTeams={myTeams}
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
