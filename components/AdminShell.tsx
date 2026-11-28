"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  Database,
  LayoutGrid,
  Layers,
  Settings2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  MasterDatabase,
  PublicConfigStatus,
  WorkflowRunLog,
} from "@/lib/types";
import { AdminConsole, type AdminView } from "@/components/AdminConsole";
import { ReportModal } from "@/components/ReportModal";
import { WorkflowConfigModal } from "@/components/WorkflowConfigModal";

export function AdminShell({
  initialDatabase,
  initialConfig,
}: {
  initialDatabase: MasterDatabase;
  initialConfig: PublicConfigStatus;
}) {
  const [view, setView] = useState<AdminView>("overview");
  const [database, setDatabase] = useState<MasterDatabase>(initialDatabase);
  const [config, setConfig] = useState<PublicConfigStatus>(initialConfig);
  const [latestRun, setLatestRun] = useState<WorkflowRunLog | null>(
    initialDatabase.runLogs[0] ?? null
  );
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [reportTeamId, setReportTeamId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const loadDatabase = useCallback(async () => {
    try {
      const res = await fetch("/api/database", { cache: "no-store" });
      const data = (await res.json()) as {
        ok?: boolean;
        database?: MasterDatabase;
        config?: PublicConfigStatus;
      };
      if (!res.ok || !data.database || !data.config) {
        throw new Error("Failed to load hackathon database");
      }
      setDatabase(data.database);
      setConfig(data.config);
      if (data.database.runLogs.length > 0) {
        setLatestRun(data.database.runLogs[0]);
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Database error");
    }
  }, []);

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

  async function handleResetDemo() {
    setRunning(true);
    try {
      const res = await fetch("/api/database", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset-demo" }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        database?: MasterDatabase;
        config?: PublicConfigStatus;
      };
      if (data.database) setDatabase(data.database);
      if (data.config) setConfig(data.config);
      setLatestRun(null);
    } finally {
      setRunning(false);
    }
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
                Faculty & Evaluator Control Plane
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
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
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
            <span className="glass-pill hidden rounded-full px-3 py-1 font-mono text-[11px] text-slate-700 lg:inline-flex">
              {config.hasGeminiKey ? "Live Gemini" : "Built-in Rubric"}
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Settings2 className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              n8n & Keys
            </button>
            <Link
              href="/"
              className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              Student Portal
            </Link>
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
          latestRun={latestRun}
          onRefresh={loadDatabase}
          onRunBatch={handleRunBatch}
          onResetDemo={handleResetDemo}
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
