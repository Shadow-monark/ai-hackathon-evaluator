"use client";

import { useState } from "react";
import {
  Activity,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
  Users,
} from "lucide-react";
import type {
  AdminStudentView,
  ClearBreakdown,
  MasterDatabase,
  WorkflowRunLog,
} from "@/lib/types";
import {
  escapeCsvCell,
  isSafeHttpUrlString,
  parseJsonSafe,
} from "@/lib/security/validate";
import { StatusPill } from "@/components/StatusPill";

export type AdminView =
  | "overview"
  | "submissions"
  | "facultyReview"
  | "leaderboard"
  | "students"
  | "aiDetails"
  | "audit";

interface AdminConsoleProps {
  view: AdminView;
  database: MasterDatabase;
  students: AdminStudentView[];
  storageBackend: "upstash-redis" | "temporary-serverless" | "filesystem";
  latestRun: WorkflowRunLog | null;
  onRefresh: () => Promise<void>;
  onRunBatch: (teamId?: string) => Promise<void>;
  onClearDatabase: () => Promise<void>;
  onOpenReport: (teamId: string) => void;
  running: boolean;
}

export function AdminConsole({
  view,
  database,
  students,
  storageBackend,
  latestRun,
  onRefresh,
  onRunBatch,
  onClearDatabase,
  onOpenReport,
  running,
}: AdminConsoleProps) {
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [reviewEdits, setReviewEdits] = useState<
    Record<string, { score: string; reviewer: string; comments: string }>
  >({});
  const [approvingTeam, setApprovingTeam] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<
    "xlsx" | "csv" | "json" | null
  >(null);
  const [adminMessage, setAdminMessage] = useState<string>("");

  const latestAnalytics =
    database.analytics[database.analytics.length - 1] ?? null;

  const filteredSubmissions = database.submissions.filter((row) => {
    if (statusFilter === "ALL") return true;
    return (row.Evaluation_Status || "Pending") === statusFilter;
  });

  const pendingCount = database.submissions.filter((r) =>
    ["", "Pending", "Retry Pending"].includes(String(r.Evaluation_Status || ""))
  ).length;

  async function handleApproveReview(teamId: string, fallbackScore: number) {
    const edit = reviewEdits[teamId];
    const score = Number(edit?.score ?? fallbackScore);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      setAdminMessage(`Invalid adjusted score for ${teamId} (must be 0-100).`);
      return;
    }

    setApprovingTeam(teamId);
    setAdminMessage("");
    try {
      const res = await fetch("/api/faculty-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamId,
          facultyAdjustedScore: score,
          reviewer: edit?.reviewer || "Faculty Chair",
          facultyComments:
            edit?.comments || "Reviewed and approved via Admin Studio",
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Approval failed");
      }
      setAdminMessage(
        `Approved ${teamId} with score ${score}/100 and updated Leaderboard.`
      );
      await onRefresh();
    } catch (err) {
      setAdminMessage(err instanceof Error ? err.message : "Failed to approve");
    } finally {
      setApprovingTeam(null);
    }
  }

  async function handleExport(format: "xlsx" | "csv" | "json") {
    setExportingFormat(format);
    setAdminMessage("");
    try {
      const res = await fetch(`/api/admin/export?format=${format}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errPayload.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const dateStamp = new Date().toISOString().slice(0, 10);
      const ext = format;
      const fileName =
        format === "xlsx"
          ? `hackeval-hackathon-data-${dateStamp}.xlsx`
          : format === "csv"
            ? `hackeval-teams-${dateStamp}.csv`
            : `hackeval-backup-${dateStamp}.json`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setAdminMessage(
        `Downloaded ${fileName} (${database.submissions.length} teams, ${students.length} students, .${ext}).`
      );
    } catch (err) {
      setAdminMessage(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExportingFormat(null);
    }
  }

  function exportLeaderboardCsv() {
    const headers = [
      "Rank",
      "Team_ID",
      "Team_Name",
      "Project_Title",
      "Final_Score",
      "Prompt_Engineering_Score",
      "Combined_CLEAR",
      "Classification",
    ];
    const lines = [
      headers.join(","),
      ...database.leaderboard.map((row) =>
        [
          row.Rank,
          escapeCsvCell(row.Team_ID),
          escapeCsvCell(row.Team_Name),
          escapeCsvCell(row.Project_Title),
          row.Final_Score,
          row.Prompt_Engineering_Score,
          row.Combined_CLEAR,
          escapeCsvCell(row.Classification),
        ].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "hackathon-leaderboard.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {adminMessage && (
        <div
          role="status"
          className="glass-widget rounded-2xl border-emerald-400/50 bg-emerald-50/80 px-5 py-3 text-xs font-medium text-emerald-900"
        >
          {adminMessage}
        </div>
      )}

      {view === "overview" && (
        <div className="space-y-6">
          <section className="glass-widget rounded-[32px] p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-slate-900">
                  Evaluation Pipeline Control
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Verify GitHub repos, live deployments & Gemini prompts across up to 5 pending teams.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void onRunBatch()}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60"
                >
                  {running ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  Run Verification Batch ({pendingCount} Pending)
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void onRefresh()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/80 bg-white/75 px-4 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Refresh
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport("xlsx")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
                >
                  {exportingFormat === "xlsx" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Clear all stored submissions, evaluations, and reports to start a fresh hackathon?"
                      )
                    ) {
                      void onClearDatabase();
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50/75 px-4 py-2.5 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear Event DB
                </button>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ["Submitted", latestAnalytics?.Total_Submitted ?? 0, "text-slate-900"],
                ["Evaluated", latestAnalytics?.Total_Evaluated ?? 0, "text-emerald-700"],
                ["Pending", latestAnalytics?.Total_Pending ?? 0, "text-sky-700"],
                ["Review / Inc", latestAnalytics?.Total_Review_Required ?? 0, "text-amber-700"],
                [
                  "Avg CLEAR",
                  latestAnalytics ? `${latestAnalytics.Avg_Combined_CLEAR}/50` : "0",
                  "text-indigo-700",
                ],
                [
                  "Avg Score",
                  latestAnalytics ? `${latestAnalytics.Avg_Total_Score}` : "0",
                  "text-emerald-700",
                ],
              ].map(([label, value, color]) => (
                <div
                  key={String(label)}
                  className="glass-subwidget rounded-[22px] p-4"
                >
                  <p className="text-xs font-medium text-slate-500">{label}</p>
                  <p className={`mt-1.5 font-display text-2xl font-bold ${color}`}>
                    {value}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="glass-widget rounded-[28px] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <HardDrive className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                  Data Storage &amp; One-Click Exports
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Active storage:{" "}
                  <span className="font-mono font-semibold text-indigo-700">
                    {storageBackend}
                  </span>{" "}
                  ·{" "}
                  {storageBackend === "upstash-redis" ? (
                    <>
                      Upstash Redis keys:{" "}
                      <span className="font-mono">
                        hackeval:master-database, hackeval:auth, hackeval:config
                      </span>
                    </>
                  ) : storageBackend === "temporary-serverless" ? (
                    <>
                      Temporary serverless{" "}
                      <span className="font-mono">/tmp/hackeval-data</span> (connect
                      Upstash Redis for permanent persistence)
                    </>
                  ) : (
                    <>
                      Local JSON files:{" "}
                      <span className="font-mono">
                        data/master-database.json, data/auth.json, data/config.json
                      </span>
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport("xlsx")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
                >
                  {exportingFormat === "xlsx" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Excel Workbook (.xlsx)
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport("csv")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/80 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-white disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  All Teams CSV
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport("json")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/80 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-white disabled:opacity-60"
                >
                  <FileJson className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  Full JSON Backup
                </button>
              </div>
            </div>
          </section>

          <section className="glass-widget rounded-[28px] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Terminal className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                Latest Workflow Execution Trace
              </h3>
              {latestRun && (
                <span className="glass-pill rounded-full px-3 py-1 font-mono text-[11px] text-slate-700">
                  {latestRun.engineMode} · {latestRun.batchSize} team(s) ·{" "}
                  {new Date(latestRun.finishedAt).toLocaleTimeString()}
                </span>
              )}
            </div>

            {!latestRun ? (
              <p className="glass-subwidget mt-4 rounded-2xl p-6 text-center text-sm text-slate-500">
                No execution trace yet. Submit a team or run the verification pipeline above.
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                {latestRun.steps.map((step, i) => (
                  <div
                    key={`${step.node}-${i}`}
                    className="glass-subwidget flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          step.status === "ok"
                            ? "bg-emerald-500"
                            : step.status === "warn"
                              ? "bg-amber-500"
                              : step.status === "error"
                                ? "bg-rose-500"
                                : "bg-slate-400"
                        }`}
                      />
                      <span className="font-mono font-semibold text-slate-800">
                        {step.node}
                      </span>
                    </div>
                    <span className="flex-1 text-slate-600 sm:px-3">
                      {step.detail}
                    </span>
                    <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[11px] text-slate-500">
                      {step.durationMs}ms
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {view === "submissions" && (
        <section className="glass-widget space-y-5 rounded-[32px] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
                <Database className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                Submissions ({filteredSubmissions.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Inspect team repositories, live URLs, and trigger AI verification anytime.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="glass-pill flex flex-wrap gap-1.5 rounded-full p-1">
                {["ALL", "Pending", "Evaluated", "Approved", "Review Required", "Incomplete"].map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                        statusFilter === st
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-slate-600 hover:text-slate-950"
                      }`}
                    >
                      {st === "ALL" ? "All" : st}
                    </button>
                  )
                )}
              </div>
              <button
                type="button"
                disabled={exportingFormat !== null}
                onClick={() => void handleExport("xlsx")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Export Excel
              </button>
            </div>
          </div>

          {filteredSubmissions.length === 0 ? (
            <div className="glass-subwidget rounded-2xl p-10 text-center text-xs text-slate-500">
              No matching student submissions in the database.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredSubmissions.map((row) => {
                return (
                  <div
                    key={row.Team_ID}
                    className="glass-subwidget flex flex-col justify-between rounded-[24px] p-5 transition hover:bg-white/65"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-semibold text-indigo-700">
                            {row.Team_ID} · Attempt #{row.Processing_Attempts}
                          </span>
                          <h3 className="mt-1 text-base font-bold text-slate-900">
                            {row.Project_Title || "Untitled Project"}
                          </h3>
                          <p className="text-xs text-slate-600">{row.Team_Name}</p>
                        </div>
                        <StatusPill status={row.Evaluation_Status} />
                      </div>

                      <p className="mt-3 line-clamp-2 text-xs text-slate-600">
                        {row.Problem_Statement || "Missing problem statement"}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                        {isSafeHttpUrlString(row.GitHub_URL) && (
                          <a
                            href={row.GitHub_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-slate-700 hover:text-indigo-700"
                          >
                            <GitBranch className="h-3 w-3" aria-hidden="true" />
                            Repo
                            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                          </a>
                        )}
                        {isSafeHttpUrlString(row.Live_Website_URL) && (
                          <a
                            href={row.Live_Website_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-slate-700 hover:text-emerald-700"
                          >
                            <Globe className="h-3 w-3" aria-hidden="true" />
                            Live
                            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>

                      {row.QA_Issues && (
                        <p className="mt-2 rounded-xl bg-amber-500/12 px-2.5 py-1 font-mono text-[11px] text-amber-900">
                          {row.QA_Issues}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/50 pt-3.5">
                      <div className="flex items-center gap-3 font-mono text-xs text-slate-700">
                        <span>
                          Score:{" "}
                          <strong className="text-slate-950">
                            {row.Faculty_Adjusted_Score !== ""
                              ? `${row.Faculty_Adjusted_Score} (Adj)`
                              : row.Total_Score !== ""
                                ? `${row.Total_Score}/100`
                                : "—"}
                          </strong>
                        </span>
                        <span>
                          CLEAR:{" "}
                          <strong>
                            {row.Combined_CLEAR !== "" ? `${row.Combined_CLEAR}/50` : "—"}
                          </strong>
                        </span>
                      </div>

                      <div className="flex gap-2">
                        {(row.Evaluation_Status === "Incomplete" ||
                          row.Evaluation_Status === "Review Required") && (
                          <button
                            type="button"
                            disabled={running}
                            onClick={async () => {
                              setAdminMessage("");
                              try {
                                const res = await fetch("/api/submissions", {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ teamId: row.Team_ID }),
                                });
                                const data = (await res.json().catch(() => ({}))) as {
                                  ok?: boolean;
                                  error?: string;
                                };
                                if (!res.ok || !data.ok) {
                                  throw new Error(data.error || "Failed to re-queue team");
                                }
                                setAdminMessage(`Marked ${row.Team_ID} as Retry Pending.`);
                                await onRefresh();
                              } catch (err) {
                                setAdminMessage(
                                  err instanceof Error ? err.message : "Failed to re-queue team"
                                );
                              }
                            }}
                            className="glass-pill cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-white/65 disabled:opacity-50"
                          >
                            Re-queue
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={running}
                          onClick={() => void onRunBatch(row.Team_ID)}
                          className="cursor-pointer rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                        >
                          Verify
                        </button>
                        {row.PDF_Report_URL && (
                          <button
                            type="button"
                            onClick={() => onOpenReport(row.Team_ID)}
                            className="glass-pill inline-flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white/65"
                          >
                            <FileText className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                            Report
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {view === "facultyReview" && (
        <section className="glass-widget space-y-5 rounded-[32px] p-6 sm:p-8">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <ShieldAlert className="h-5 w-5 text-amber-600" aria-hidden="true" />
              Admin Review Queue ({database.facultyReview.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Admin final score overrides sync directly to Submissions and Leaderboard.
            </p>
          </div>

          {database.facultyReview.length === 0 ? (
            <div className="glass-subwidget rounded-2xl p-10 text-center text-sm text-slate-500">
              No submissions currently in the Admin Review queue.
            </div>
          ) : (
            <div className="space-y-4">
              {database.facultyReview.map((item) => {
                const defaultScore =
                  item.Faculty_Adjusted_Score !== ""
                    ? String(item.Faculty_Adjusted_Score)
                    : item.AI_Total_Score === "NOT SCORED"
                      ? "0"
                      : String(item.AI_Total_Score);
                const edit = reviewEdits[item.Team_ID] ?? {
                  score: defaultScore,
                  reviewer: item.Reviewer || "Hackathon Admin",
                  comments: item.Faculty_Comments || "",
                };
                return (
                  <div
                    key={`${item.Team_ID}-${item.Updated_At || item.Review_Status}`}
                    className="glass-subwidget rounded-[24px] p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-bold text-slate-900">
                          {item.Team_ID} · AI Score: {item.AI_Total_Score}
                        </p>
                        <p className="mt-1 text-xs font-medium text-amber-800">
                          {item.Review_Reason}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          {item.Evidence_Notes}
                        </p>
                      </div>
                      <StatusPill status={item.Review_Status} />
                    </div>

                    <div className="mt-4 grid gap-3 border-t border-white/60 pt-4 sm:grid-cols-4">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Adjusted Score (0-100)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.1"
                          value={edit.score}
                          onChange={(e) =>
                            setReviewEdits((prev) => ({
                              ...prev,
                              [item.Team_ID]: { ...edit, score: e.target.value },
                            }))
                          }
                          className="glass-input mt-1 w-full rounded-2xl px-3 py-2 font-mono text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Reviewer
                        </label>
                        <input
                          type="text"
                          value={edit.reviewer}
                          onChange={(e) =>
                            setReviewEdits((prev) => ({
                              ...prev,
                              [item.Team_ID]: {
                                ...edit,
                                reviewer: e.target.value,
                              },
                            }))
                          }
                          className="glass-input mt-1 w-full rounded-2xl px-3 py-2 text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Comments
                        </label>
                        <input
                          type="text"
                          value={edit.comments}
                          onChange={(e) =>
                            setReviewEdits((prev) => ({
                              ...prev,
                              [item.Team_ID]: {
                                ...edit,
                                comments: e.target.value,
                              },
                            }))
                          }
                          placeholder="Verified manually..."
                          className="glass-input mt-1 w-full rounded-2xl px-3 py-2 text-xs text-slate-900"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          disabled={approvingTeam === item.Team_ID}
                          onClick={() =>
                            void handleApproveReview(
                              item.Team_ID,
                              Number(defaultScore)
                            )
                          }
                          className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Approve & Sync
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {view === "leaderboard" && (
        <div className="space-y-6">
          <section className="glass-widget space-y-5 rounded-[32px] p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
                  <Award className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                  Live Hackathon Leaderboard
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Ranked by Final Score (Admin Adjusted overrides AI score), then Prompt & CLEAR.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport("xlsx")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={exportLeaderboardCsv}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/80 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-white"
                >
                  <Download className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  Export CSV
                </button>
              </div>
            </div>

            {database.leaderboard.length === 0 ? (
              <p className="glass-subwidget rounded-2xl p-8 text-center text-sm text-slate-500">
                No evaluated teams yet.
              </p>
            ) : (
              <div className="space-y-3">
                {database.leaderboard.map((row) => (
                  <div
                    key={row.Team_ID}
                    className="glass-subwidget flex flex-wrap items-center justify-between gap-4 rounded-[22px] px-5 py-3.5"
                  >
                    <div className="flex items-center gap-4">
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-600/12 font-display text-sm font-bold text-indigo-700">
                        #{row.Rank}
                      </span>
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {row.Project_Title}
                        </p>
                        <p className="text-xs text-slate-600">
                          <span className="font-mono text-indigo-700">
                            {row.Team_ID}
                          </span>{" "}
                          · {row.Team_Name}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-right font-mono text-xs text-slate-600">
                        <p>Prompt {row.Prompt_Engineering_Score}/20</p>
                        <p>CLEAR {row.Combined_CLEAR}/50</p>
                      </div>
                      <div className="rounded-2xl bg-white/85 px-4 py-2 text-right">
                        <p className="font-display text-lg font-bold text-emerald-700">
                          {row.Final_Score}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500">
                          {row.Classification}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="glass-widget rounded-[28px] p-6">
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Activity className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Analytics Snapshots ({database.analytics.length})
            </h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {latestAnalytics &&
                [
                  ["Median Score", latestAnalytics.Median_Total_Score],
                  ["Highest / Lowest", `${latestAnalytics.Highest_Score} / ${latestAnalytics.Lowest_Score}`],
                  ["Avg Frontend / Backend", `${latestAnalytics.Avg_Frontend_Score} / ${latestAnalytics.Avg_Backend_Score}`],
                  ["Avg Combined CLEAR", `${latestAnalytics.Avg_Combined_CLEAR}/50`],
                ].map(([label, val]) => (
                  <div key={String(label)} className="glass-subwidget rounded-2xl p-4">
                    <p className="text-xs text-slate-500">{label}</p>
                    <p className="mt-1 font-display text-xl font-bold text-slate-900">
                      {val}
                    </p>
                  </div>
                ))}
            </div>
          </section>
        </div>
      )}

      {view === "students" && (
        <section className="glass-widget space-y-5 rounded-[32px] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
                <Users className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                Registered Students ({students.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Verified student accounts stored in{" "}
                <span className="font-mono">
                  {storageBackend === "upstash-redis" ? "hackeval:auth" : "auth.json"}
                </span>{" "}
                and their linked team submissions.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={exportingFormat !== null}
                onClick={() => void handleExport("xlsx")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Export Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => void onRefresh()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/80 bg-white/75 px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-white"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </button>
            </div>
          </div>

          {students.length === 0 ? (
            <div className="glass-subwidget rounded-2xl p-10 text-center text-sm text-slate-500">
              No student accounts registered yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/70 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5">Student</th>
                    <th className="px-3 py-2.5">Contact</th>
                    <th className="px-3 py-2.5">Auth</th>
                    <th className="px-3 py-2.5">Submitted Team(s)</th>
                    <th className="px-3 py-2.5">Last Login</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/50">
                  {students.map((st) => {
                    const contactKey = st.email || st.phone;
                    const linkedTeams = database.submissions.filter(
                      (s) =>
                        Boolean(contactKey) && s.Owner_Contact === contactKey
                    );
                    return (
                      <tr key={st.id} className="align-top">
                        <td className="px-3 py-3 font-semibold text-slate-900">
                          {st.name}
                        </td>
                        <td className="px-3 py-3 font-mono text-slate-700">
                          {st.email && <p>{st.email}</p>}
                          {st.phone && <p>{st.phone}</p>}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {st.emailVerified && (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                OTP Verified
                              </span>
                            )}
                            {st.hasPassword && (
                              <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                                Password
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {linkedTeams.length === 0 ? (
                            <span className="text-slate-400">No submission yet</span>
                          ) : (
                            <div className="space-y-1">
                              {linkedTeams.map((team) => {
                                const score =
                                  team.Faculty_Adjusted_Score !== ""
                                    ? team.Faculty_Adjusted_Score
                                    : team.Total_Score;
                                return (
                                  <div
                                    key={team.Team_ID}
                                    className="flex flex-wrap items-center gap-2"
                                  >
                                    <span className="font-mono font-semibold text-indigo-700">
                                      {team.Team_ID}
                                    </span>
                                    <span className="text-slate-700">
                                      {team.Team_Name}
                                    </span>
                                    <StatusPill status={team.Evaluation_Status} />
                                    {score !== "" && (
                                      <span className="font-mono font-bold text-emerald-700">
                                        {score}/100
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-slate-500">
                          {st.lastLoginAt
                            ? new Date(st.lastLoginAt).toLocaleString()
                            : new Date(st.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {view === "aiDetails" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="glass-widget space-y-4 rounded-[28px] p-6">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ClipboardCheck className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              AI Evaluations ({database.aiEvaluations.length})
            </h2>
            {database.aiEvaluations.length === 0 ? (
              <p className="glass-subwidget rounded-2xl p-6 text-center text-xs text-slate-500">
                No Gemini AI evaluations recorded yet.
              </p>
            ) : (
              database.aiEvaluations.map((ev) => (
                <details
                  key={ev.Team_ID}
                  className="glass-subwidget rounded-2xl p-4"
                >
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                    <span className="font-mono">
                      {ev.Team_ID} · {ev.Total_Score}/100
                    </span>
                    <span className="font-mono text-slate-500">
                      FE:{ev.Frontend_Score} · BE:{ev.Backend_Score} · Conf:{ev.Confidence}
                    </span>
                  </summary>
                  <pre className="mt-3 max-h-60 overflow-auto rounded-2xl bg-white/80 p-3 font-mono text-[11px] text-slate-700">
                    {JSON.stringify(
                      parseJsonSafe(ev.Full_Evaluation_JSON) ??
                        ev.Full_Evaluation_JSON,
                      null,
                      2
                    )}
                  </pre>
                </details>
              ))
            )}
          </section>

          <section className="glass-widget space-y-4 rounded-[28px] p-6">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Layers className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              CLEAR Analysis ({database.clearAnalysis.length})
            </h2>
            {database.clearAnalysis.length === 0 ? (
              <p className="glass-subwidget rounded-2xl p-6 text-center text-xs text-slate-500">
                No CLEAR prompt analyses recorded yet.
              </p>
            ) : (
              database.clearAnalysis.map((cl) => {
                const fe = parseJsonSafe<ClearBreakdown>(cl.Frontend_CLEAR_JSON);
                const be = parseJsonSafe<ClearBreakdown>(cl.Backend_CLEAR_JSON);
                return (
                  <div
                    key={cl.Team_ID}
                    className="glass-subwidget rounded-2xl p-4 text-xs"
                  >
                    <p className="font-mono font-bold text-slate-900">
                      {cl.Team_ID} · Combined CLEAR {cl.Combined_CLEAR}/50
                    </p>
                    <p className="mt-1 text-slate-600">{cl.Overall_Assessment}</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {fe && (
                        <div className="rounded-2xl bg-white/75 p-3">
                          <p className="font-semibold text-indigo-800">
                            FE {fe.total}/25
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-slate-600">
                            C:{fe.C.score} L:{fe.L.score} E:{fe.E.score} A:{fe.A.score} R:{fe.R.score}
                          </p>
                        </div>
                      )}
                      {be && (
                        <div className="rounded-2xl bg-white/75 p-3">
                          <p className="font-semibold text-emerald-800">
                            BE {be.total}/25
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-slate-600">
                            C:{be.C.score} L:{be.L.score} E:{be.E.score} A:{be.A.score} R:{be.R.score}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </div>
      )}

      {view === "audit" && (
        <section className="glass-widget space-y-5 rounded-[32px] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
                <Terminal className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                Security &amp; Workflow Audit Log ({database.auditLogs.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Recent sign-ins, OTP checks, submissions, AI runs, and Admin score approvals.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/80 bg-white/75 px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh Logs
            </button>
          </div>

          {database.auditLogs.length === 0 ? (
            <div className="glass-subwidget rounded-2xl p-10 text-center text-sm text-slate-500">
              No audit events recorded yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {database.auditLogs.slice(0, 80).map((entry) => (
                <div
                  key={entry.id}
                  className="glass-subwidget flex flex-wrap items-start justify-between gap-2 rounded-2xl p-3.5 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          entry.outcome === "success"
                            ? "bg-emerald-500/15 text-emerald-800"
                            : entry.outcome === "denied"
                              ? "bg-amber-500/20 text-amber-900"
                              : "bg-rose-500/15 text-rose-800"
                        }`}
                      >
                        {entry.outcome}
                      </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {entry.action}
                      </span>
                      <span className="text-slate-500">
                        {entry.actorRole}:{entry.actorId} -&gt; {entry.target}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-700">{entry.detail}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {new Date(entry.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
