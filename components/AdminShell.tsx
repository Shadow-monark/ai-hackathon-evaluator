"use client";

import { useCallback, useState } from "react";
import {
  Award,
  Database,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Phone,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import type {
  AdminStudentView,
  MasterDatabase,
  OtpChannel,
  PublicConfigStatus,
  WorkflowRunLog,
} from "@/lib/types";
import { AdminConsole, type AdminView } from "@/components/AdminConsole";
import { OtpVerifyStep, type OtpChallengeState } from "@/components/OtpVerifyStep";
import { ReportModal } from "@/components/ReportModal";
import { WorkflowConfigModal } from "@/components/WorkflowConfigModal";

export function AdminShell({
  initialDatabase,
  initialConfig,
  initialStudents = [],
  setupRequired: initialSetupRequired,
  storageBackend = "filesystem",
  otpChannels = { emailReady: false, phoneReady: false },
}: {
  initialDatabase: MasterDatabase | null;
  initialConfig: PublicConfigStatus | null;
  initialStudents?: AdminStudentView[];
  setupRequired: boolean;
  storageBackend?: "upstash-redis" | "temporary-serverless" | "filesystem";
  otpChannels?: { emailReady: boolean; phoneReady: boolean };
}) {
  const [view, setView] = useState<AdminView>("overview");
  const [database, setDatabase] = useState<MasterDatabase | null>(initialDatabase);
  const [config, setConfig] = useState<PublicConfigStatus | null>(initialConfig);
  const [students, setStudents] = useState<AdminStudentView[]>(initialStudents);
  const [latestRun, setLatestRun] = useState<WorkflowRunLog | null>(
    initialDatabase?.runLogs[0] ?? null
  );
  const [setupRequired, setSetupRequired] = useState(initialSetupRequired);

  // Setup & 2FA Auth State
  const [adminName, setAdminName] = useState("Super Admin");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPhone, setAdminPhone] = useState("");
  const [smtpAppPass, setSmtpAppPass] = useState("");
  const [password, setPassword] = useState("");
  const [channel, setChannel] = useState<OtpChannel>("email");
  const [challenge, setChallenge] = useState<OtpChallengeState | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [reportTeamId, setReportTeamId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const loadDatabase = useCallback(async () => {
    try {
      const res = await fetch("/api/database", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setDatabase(null);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        database?: MasterDatabase;
        config?: PublicConfigStatus;
        students?: AdminStudentView[];
      };
      if (!res.ok || !data.database || !data.config) {
        throw new Error("Failed to load hackathon database");
      }
      setDatabase(data.database);
      setConfig(data.config);
      if (Array.isArray(data.students)) {
        setStudents(data.students);
      }
      if (data.database.runLogs.length > 0) {
        setLatestRun(data.database.runLogs[0]);
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Database error");
    }
  }, []);

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: adminName.trim(),
          email: adminEmail.trim(),
          phone: adminPhone.trim(),
          password,
          ...(adminEmail.trim() && smtpAppPass.trim()
            ? { smtpUser: adminEmail.trim(), smtpPass: smtpAppPass.trim() }
            : {}),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Admin setup failed");
      }
      setSetupRequired(false);
      setPassword("");
      setSmtpAppPass("");
      await loadDatabase();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Setup failed");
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

  async function handleLoginStep1(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "admin", channel: activeChannel, password }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        challengeId?: string;
        channel?: OtpChannel;
        provider?: string;
        destinationMasked?: string;
        error?: string;
      };
      if (
        !res.ok ||
        !data.challengeId ||
        !data.channel ||
        !data.destinationMasked
      ) {
        throw new Error(data.error || "Authentication failed");
      }
      setChallenge({
        challengeId: data.challengeId,
        channel: data.channel,
        provider: data.provider || "server-console",
        destinationMasked: data.destinationMasked,
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "admin" }),
    });
    setDatabase(null);
    setConfig(null);
    setStudents([]);
    setPassword("");
    setChallenge(null);
  }

  async function handleRunBatch(teamId?: string) {
    setRunning(true);
    setError("");
    try {
      const res = await fetch("/api/workflow/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(teamId ? { teamId } : {}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        runLog?: WorkflowRunLog;
        database?: MasterDatabase;
        error?: string;
      };
      if (!res.ok || !data.database) {
        throw new Error(data.error || "Workflow run failed");
      }
      setDatabase(data.database);
      if (data.runLog) setLatestRun(data.runLog);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Workflow error");
    } finally {
      setRunning(false);
    }
  }

  async function handleClearDatabase() {
    setRunning(true);
    try {
      const res = await fetch("/api/database", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear-database" }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        database?: MasterDatabase;
        config?: PublicConfigStatus;
        students?: AdminStudentView[];
      };
      if (data.database) setDatabase(data.database);
      if (data.config) setConfig(data.config);
      if (Array.isArray(data.students)) setStudents(data.students);
      setLatestRun(null);
    } finally {
      setRunning(false);
    }
  }

  if (!database || !config) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <div className="glass-widget w-full max-w-md rounded-[32px] p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                {setupRequired
                  ? "Initial Super Admin Setup"
                  : "Admin 2FA Sign In"}
              </h1>
              <p className="text-xs text-slate-600">
                {setupRequired
                  ? "Register your Admin Gmail/Phone + Password to lock this studio."
                  : "Password + 6-digit Gmail/Phone OTP required."}
              </p>
            </div>
          </div>

          {storageBackend === "temporary-serverless" && (
            <div
              role="status"
              className="mt-4 rounded-2xl border border-amber-400/60 bg-amber-50/90 px-4 py-3 text-[11px] text-amber-950"
            >
              <strong>Vercel Setup Tip:</strong> Connect{" "}
              <span className="font-mono">Upstash Redis</span> in Vercel Storage
              & set <span className="font-mono">SESSION_SECRET</span> so Admin
              credentials & OTPs persist across requests.
            </div>
          )}

          {setupRequired ? (
            <form onSubmit={handleSetupSubmit} className="mt-6 space-y-3.5">
              {authError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
                >
                  {authError}
                </div>
              )}

              <div>
                <label htmlFor="admin-setup-name" className="block text-xs font-semibold text-slate-700">
                  Admin Display Name *
                </label>
                <input
                  id="admin-setup-name"
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="admin-setup-email" className="block text-xs font-semibold text-slate-700">
                  Admin Gmail / Email (for OTP)
                </label>
                <input
                  id="admin-setup-email"
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@gmail.com"
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <div>
                <label htmlFor="admin-setup-phone" className="block text-xs font-semibold text-slate-700">
                  Admin Phone Number (optional, with +91)
                </label>
                <input
                  id="admin-setup-phone"
                  type="tel"
                  value={adminPhone}
                  onChange={(e) => setAdminPhone(e.target.value)}
                  placeholder="+919876543210"
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <div>
                <label htmlFor="admin-auth-password" className="block text-xs font-semibold text-slate-700">
                  Create Super Admin Password * (min 8 chars)
                </label>
                <input
                  id="admin-auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Strong password"
                  className="glass-input mt-1 w-full rounded-2xl px-4 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
                />
              </div>

              <div>
                <label htmlFor="admin-setup-smtp" className="block text-xs font-semibold text-slate-700">
                  Gmail App Password (optional — enables live Gmail OTP emails right away)
                </label>
                <input
                  id="admin-setup-smtp"
                  type="password"
                  value={smtpAppPass}
                  onChange={(e) => setSmtpAppPass(e.target.value)}
                  placeholder="16-char Google App Password"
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
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                )}
                Initialize Admin Studio
              </button>
            </form>
          ) : !challenge ? (
            <form onSubmit={handleLoginStep1} className="mt-6 space-y-4">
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
                    onClick={() => setChannel("email")}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                      activeChannel === "email"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-700"
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    OTP to Gmail
                  </button>
                  <button
                    type="button"
                    onClick={() => setChannel("phone")}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
                      activeChannel === "phone"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-700"
                    }`}
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    OTP to Phone
                  </button>
                </div>
              ) : otpChannels.emailReady ? (
                <div className="glass-subwidget flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium text-emerald-800">
                  <Mail className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>Email 2FA OTP Active — 6-digit code will be sent to your Admin Email.</span>
                </div>
              ) : otpChannels.phoneReady ? (
                <div className="glass-subwidget flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium text-emerald-800">
                  <Phone className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>Phone 2FA OTP Active — 6-digit code will be sent via SMS.</span>
                </div>
              ) : null}

              <div>
                <label htmlFor="admin-login-pass" className="block text-xs font-semibold text-slate-700">
                  Super Admin Password
                </label>
                <input
                  id="admin-login-pass"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Admin password"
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
                    ? "Email OTP is not configured yet — connect AgentMail or add SMTP_USER & SMTP_PASS in Vercel Environment Variables and redeploy."
                    : "Twilio SMS is not configured yet — configure TWILIO_* in Vercel Environment Variables."}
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
                Verify Password & Send OTP
              </button>
            </form>
          ) : (
            <OtpVerifyStep
              expectedRole="admin"
              challenge={challenge}
              onBack={() => setChallenge(null)}
              onVerified={async () => {
                setPassword("");
                setChallenge(null);
                await loadDatabase();
              }}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6">
      <header className="mx-auto mb-8 max-w-6xl">
        <div className="glass-widget flex flex-wrap items-center justify-between gap-3 rounded-[28px] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900">
                HackEval Admin Studio
              </h1>
              <p className="text-[11px] text-slate-500">
                Verification, AI Scoring &amp; Pipeline Control
              </p>
            </div>
          </div>

          <nav
            aria-label="Admin Views"
            className="glass-pill flex flex-wrap items-center gap-1 rounded-full p-1"
          >
            {(
              [
                ["overview", "Overview", LayoutGrid],
                ["submissions", "Submissions", Database],
                ["facultyReview", "Admin Review", ShieldAlert],
                ["leaderboard", "Leaderboard", Award],
                ["students", "Students", Users],
                ["aiDetails", "AI & CLEAR", Layers],
                ["audit", "Audit Log", ShieldCheck],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-700 hover:text-slate-950"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white/60"
            >
              <Settings2 className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              API & OTP Keys
            </button>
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

      <main className="mx-auto max-w-6xl pb-12">
        {storageBackend === "temporary-serverless" && (
          <div
            role="status"
            className="mb-4 rounded-2xl border border-amber-400/60 bg-amber-50/90 px-4 py-3 text-xs text-amber-950"
          >
            <strong>Temporary Serverless Storage Active:</strong> Add{" "}
            <span className="font-mono">Upstash Redis</span> from Vercel Project
            Storage (<span className="font-mono">UPSTASH_REDIS_REST_URL</span> +{" "}
            <span className="font-mono">UPSTASH_REDIS_REST_TOKEN</span>) and set{" "}
            <span className="font-mono">SESSION_SECRET</span> so accounts, OTPs,
            and submissions persist permanently across serverless instances.
          </div>
        )}
        {!config.hasAgentmailKey && !config.hasSmtpPass && !config.hasTwilioConfig && (
          <div
            role="status"
            className="mb-4 rounded-2xl border border-amber-400/60 bg-amber-50/90 px-4 py-3 text-xs text-amber-950"
          >
            <strong>OTP Delivery Not Configured:</strong> Open{" "}
            <strong>API &amp; OTP Keys</strong> to connect <strong>AgentMail</strong>{" "}
            (or Gmail SMTP / Twilio SMS), or add{" "}
            <span className="font-mono">AGENTMAIL_API_KEY</span> in Vercel Environment
            Variables so login OTPs reach real inboxes.
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
          >
            {error}
          </div>
        )}

        <AdminConsole
          view={view}
          database={database}
          students={students}
          storageBackend={storageBackend}
          latestRun={latestRun}
          onRefresh={loadDatabase}
          onRunBatch={handleRunBatch}
          onClearDatabase={handleClearDatabase}
          onOpenReport={(teamId) => setReportTeamId(teamId)}
          running={running}
        />
      </main>

      <ReportModal
        teamId={reportTeamId}
        onClose={() => setReportTeamId(null)}
      />

      <WorkflowConfigModal
        open={settingsOpen}
        config={config}
        onClose={() => setSettingsOpen(false)}
        onSaved={(updated) => setConfig(updated)}
      />
    </div>
  );
}
