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
}: {
  initialSession: StudentSessionView | null;
  initialLeaderboard: PublicLeaderboardEntry[];
  submittedCount: number;
  hasGeminiKey: boolean;
  otpChannels?: { emailReady: boolean; phoneReady: boolean };
  initialUnlockedTeam: UnlockedTeamData | null;
}) {
  const router = useRouter();
  const [studentSession, setStudentSession] = useState<StudentSessionView | null>(
    initialSession
  );
  const [authTab, setAuthTab] = useState<"signin" | "signup" | "otp">("signin");
  const [channel, setChannel] = useState<OtpChannel>("email");
  const [studentName, setStudentName] = useState("");
  const [contact, setContact] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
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

  async function handleFirstTimeSignUp(e: React.FormEvent) {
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
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        session?: { id: string; name: string; verifiedContact?: string };
        error?: string;
      };
      if (!res.ok || !data.ok || !data.session) {
        throw new Error(data.error || "Sign up failed");
      }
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

  const activeChannel: OtpChannel =
    otpChannels.emailReady && !otpChannels.phoneReady
      ? "email"
      : !otpChannels.emailReady && otpChannels.phoneReady
        ? "phone"
        : channel;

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
          channel: activeChannel,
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
    setPassword("");
    setConfirmPassword("");
  }

  const handleSubmittedSuccess = useCallback(
    async (submission: SubmissionRow) => {
      setUnlockedTeam({
        submission,
        hasReport: false,
      });
      await refreshPublicStandings();
    },
    [refreshPublicStandings]
  );

  // Student Sign In, First-Time Sign Up, or OTP gate (zero Admin links exposed)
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
                Sign in or create your first-time student account to submit &amp; track your project.
              </p>
            </div>
          </div>

          {!challenge && (
            <div className="glass-pill mt-5 grid grid-cols-3 gap-1 rounded-full p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthTab("signin");
                  setAuthError("");
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold transition ${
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
                onClick={() => {
                  setAuthTab("signup");
                  setAuthError("");
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold transition ${
                  authTab === "signup"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Up
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab("otp");
                  setAuthError("");
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold transition ${
                  authTab === "otp"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                OTP Login
              </button>
            </div>
          )}

          {challenge ? (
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
                router.refresh();
              }}
            />
          ) : authTab === "signin" ? (
            <form onSubmit={handlePasswordSignIn} className="mt-5 space-y-4">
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
                Sign In to Student Portal
              </button>

              <p className="text-center text-[11px] text-slate-600">
                First time here?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab("signup");
                    setAuthError("");
                  }}
                  className="cursor-pointer font-semibold text-indigo-700 underline-offset-2 hover:underline"
                >
                  Create an account (Sign Up)
                </button>
              </p>
            </form>
          ) : authTab === "signup" ? (
            <form onSubmit={handleFirstTimeSignUp} className="mt-5 space-y-3.5">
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
                  Gmail / Email or Mobile Number *
                </label>
                <input
                  id="stu-signup-contact"
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="student@gmail.com or +919876543210"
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
                Create Student Account &amp; Continue
              </button>
            </form>
          ) : (
            <form onSubmit={handleSendOtp} className="mt-5 space-y-4">
              {authError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
                >
                  {authError}
                </div>
              )}

              {otpChannels.phoneReady && otpChannels.emailReady ? (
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
                      activeChannel === "phone"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-700 hover:text-slate-950"
                    }`}
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    Mobile Number
                  </button>
                </div>
              ) : otpChannels.emailReady ? (
                <div className="glass-subwidget flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium text-emerald-800">
                  <Mail className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>
                    Email OTP Active — 6-digit code sent via Gmail/Email. (For mobile number login, use Password in Sign In / Sign Up above.)
                  </span>
                </div>
              ) : otpChannels.phoneReady ? (
                <div className="glass-subwidget flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium text-emerald-800">
                  <Phone className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>Mobile SMS OTP Active — enter your number with +91 below.</span>
                </div>
              ) : null}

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
                  {activeChannel === "email" ? "Gmail / Email Address *" : "Mobile Number (with +91) *"}
                </label>
                <input
                  id="stu-contact"
                  type={activeChannel === "email" ? "email" : "tel"}
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={
                    activeChannel === "email" ? "student@gmail.com" : "+919876543210"
                  }
                  className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              {((activeChannel === "email" && !otpChannels.emailReady) ||
                (activeChannel === "phone" && !otpChannels.phoneReady)) && (
                <div
                  role="status"
                  className="rounded-2xl border border-amber-400/60 bg-amber-50/90 px-4 py-3 text-[11px] text-amber-950"
                >
                  {activeChannel === "email"
                    ? "Email OTP is not configured yet — use Sign Up / Sign In with Password above until Organizer connects AgentMail or Gmail SMTP."
                    : "Mobile SMS OTP (Twilio) is not configured yet — use Sign Up / Sign In with Password above."}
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
