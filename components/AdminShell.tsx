"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  Award,
  ClipboardCheck,
  Database,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  LogOut,
  Settings2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  EvaluatorAccount,
  MasterDatabase,
  PublicConfigStatus,
  WorkflowRunLog,
} from "@/lib/types";
import { AdminConsole, type AdminView } from "@/components/AdminConsole";
import { ReportModal } from "@/components/ReportModal";
import { WorkflowConfigModal } from "@/components/WorkflowConfigModal";

export function AdminShell({
  initialDatabase,
  initialEvaluators,
  initialConfig,
  setupRequired: initialSetupRequired,
}: {
  initialDatabase: MasterDatabase | null;
  initialEvaluators: EvaluatorAccount[];
  initialConfig: PublicConfigStatus | null;
  setupRequired: boolean;
}) {
  const [view, setView] = useState<AdminView>("overview");
  const [database, setDatabase] = useState<MasterDatabase | null>(initialDatabase);
  const [evaluators, setEvaluators] = useState<EvaluatorAccount[]>(initialEvaluators);
  const [config, setConfig] = useState<PublicConfigStatus | null>(initialConfig);
  const [latestRun, setLatestRun] = useState<WorkflowRunLog | null>(
    initialDatabase?.runLogs[0] ?? null
  );
  const [setupRequired, setSetupRequired] = useState(initialSetupRequired);

  const [adminName, setAdminName] = useState("Super Admin");
  const [password, setPassword] = useState("");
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
        evaluators?: EvaluatorAccount[];
        config?: PublicConfigStatus;
      };
      if (!res.ok || !data.database || !data.config) {
        throw new Error("Failed to load hackathon database");
      }
      setDatabase(data.database);
      if (data.evaluators) setEvaluators(data.evaluators);
      setConfig(data.config);
      if (data.database.runLogs.length > 0) {
        setLatestRun(data.database.runLogs[0]);
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Database error");
    }
  }, []);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const endpoint = setupRequired ? "/api/auth/setup" : "/api/auth/login";
      const payload = setupRequired
        ? { name: adminName.trim(), password }
        : { role: "admin", password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Authentication failed");
      }
      setSetupRequired(false);
      setPassword("");
      await loadDatabase();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setDatabase(null);
    setConfig(null);
    setEvaluators([]);
    setPassword("");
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
        evaluators?: EvaluatorAccount[];
        config?: PublicConfigStatus;
      };
      if (data.database) setDatabase(data.database);
      if (data.evaluators) setEvaluators(data.evaluators);
      if (data.config) setConfig(data.config);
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
                  : "HackEval Admin Sign In"}
              </h1>
              <p className="text-xs text-slate-600">
                {setupRequired
                  ? "Set your private Super Admin password (min 8 chars) to lock this console."
                  : "Protected control plane — authenticate to manage teams, teachers & keys."}
              </p>
            </div>
          </div>

          {authError && (
            <div
              role="alert"
              className="mt-5 rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
            >
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            {setupRequired && (
              <div>
                <label
                  htmlFor="admin-setup-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Admin Display Name
                </label>
                <input
                  id="admin-setup-name"
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 text-xs text-slate-900"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="admin-auth-password"
                className="block text-xs font-semibold text-slate-700"
              >
                {setupRequired ? "Create Admin Password (min 8 chars)" : "Admin Password"}
              </label>
              <input
                id="admin-auth-password"
                type="password"
                required
                minLength={setupRequired ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter Admin password"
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
              {setupRequired ? "Initialize Admin Account" : "Sign In to Admin Studio"}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-between border-t border-white/60 pt-4 text-xs">
            <Link href="/" className="font-medium text-indigo-700 hover:underline">
              ← Student Portal
            </Link>
            <Link href="/evaluator" className="font-medium text-emerald-700 hover:underline">
              Evaluator Desk →
            </Link>
          </div>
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
                Monitoring, Dispatch & Pipeline Control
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
                ["monitoring", "Monitor & Assign", Activity],
                ["submissions", "Submissions", Database],
                ["facultyReview", "Faculty Review", ShieldAlert],
                ["leaderboard", "Leaderboard", Award],
                ["aiDetails", "AI & CLEAR", Layers],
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
              API & Keys
            </button>
            <Link
              href="/evaluator"
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white/60"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Evaluator Desk
            </Link>
            <Link
              href="/"
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white/60"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              Student
            </Link>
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
          evaluators={evaluators}
          latestRun={latestRun}
          onRefresh={loadDatabase}
          onDatabaseUpdated={(db, evs) => {
            setDatabase(db);
            if (evs) setEvaluators(evs);
          }}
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
