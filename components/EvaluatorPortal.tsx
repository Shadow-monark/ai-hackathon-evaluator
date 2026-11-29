"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileCode2,
  FileText,
  GitBranch,
  Globe,
  Loader2,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import type {
  ClearBreakdown,
  EvaluatorWorkspacePayload,
  RepoEvidence,
  SubmissionRow,
  TeamAssignment,
  TeacherEvaluation,
  TeacherRecommendation,
  WebsiteEvidence,
} from "@/lib/types";
import { isSafeHttpUrlString } from "@/lib/security/validate";
import { classifyScore } from "@/lib/evaluator/ai-scoring";

interface EvaluatorPortalProps {
  workspace: EvaluatorWorkspacePayload;
  onWorkspaceUpdated: (updated: EvaluatorWorkspacePayload) => void;
  onOpenReport: (teamId: string) => void;
}

function parseSafe<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function PriorityBadge({ priority }: { priority: TeamAssignment["priority"] }) {
  const cls =
    priority === "Urgent"
      ? "border-rose-500/35 bg-rose-500/15 text-rose-800"
      : priority === "High"
        ? "border-amber-500/35 bg-amber-500/15 text-amber-800"
        : "border-sky-500/25 bg-sky-500/10 text-sky-800";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${cls}`}>
      {priority}
    </span>
  );
}

function AssignmentStatusBadge({ status }: { status: TeamAssignment["status"] }) {
  const cls =
    status === "Evaluated"
      ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-800"
      : status === "In Progress"
        ? "border-indigo-500/30 bg-indigo-500/15 text-indigo-800"
        : "border-sky-500/30 bg-sky-500/12 text-sky-800";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${cls}`}>
      {status === "Evaluated" ? (
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      ) : (
        <Clock className="h-3 w-3" aria-hidden="true" />
      )}
      {status}
    </span>
  );
}

function EvaluationRubricForm({
  team,
  existingEval,
  onSaved,
}: {
  team: SubmissionRow;
  existingEval: TeacherEvaluation | null;
  onSaved: (updated: EvaluatorWorkspacePayload, message: string) => void;
}) {
  const [deploymentScore, setDeploymentScore] = useState<string>(
    existingEval
      ? String(existingEval.deploymentScore)
      : team.Deployment_Score !== ""
        ? String(team.Deployment_Score)
        : "0"
  );
  const [frontendScore, setFrontendScore] = useState<string>(
    existingEval
      ? String(existingEval.frontendScore)
      : team.Frontend_Score !== ""
        ? String(team.Frontend_Score)
        : "0"
  );
  const [backendScore, setBackendScore] = useState<string>(
    existingEval
      ? String(existingEval.backendScore)
      : team.Backend_Score !== ""
        ? String(team.Backend_Score)
        : "0"
  );
  const [evidenceScore, setEvidenceScore] = useState<string>(
    existingEval
      ? String(existingEval.evidenceScore)
      : team.Evidence_Score !== ""
        ? String(team.Evidence_Score)
        : "0"
  );
  const [promptScore, setPromptScore] = useState<string>(
    existingEval
      ? String(existingEval.promptScore)
      : team.Prompt_Engineering_Score !== ""
        ? String(team.Prompt_Engineering_Score)
        : "0"
  );
  const [recommendation, setRecommendation] = useState<TeacherRecommendation>(
    existingEval?.recommendation ?? "Approve"
  );
  const [strengths, setStrengths] = useState<string>(existingEval?.strengths ?? "");
  const [improvements, setImprovements] = useState<string>(
    existingEval?.improvements ?? ""
  );
  const [comments, setComments] = useState<string>(existingEval?.comments ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const liveTotal = useMemo(() => {
    const sum =
      (Number(deploymentScore) || 0) +
      (Number(frontendScore) || 0) +
      (Number(backendScore) || 0) +
      (Number(evidenceScore) || 0) +
      (Number(promptScore) || 0);
    return Number(Math.max(0, Math.min(100, sum)).toFixed(2));
  }, [deploymentScore, frontendScore, backendScore, evidenceScore, promptScore]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/evaluator/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamId: team.Team_ID,
          deploymentScore: Number(deploymentScore),
          frontendScore: Number(frontendScore),
          backendScore: Number(backendScore),
          evidenceScore: Number(evidenceScore),
          promptScore: Number(promptScore),
          recommendation,
          strengths,
          improvements,
          comments,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        workspace?: EvaluatorWorkspacePayload;
        error?: string;
      };
      if (!res.ok || !data.workspace) {
        throw new Error(data.error || "Failed to save evaluation");
      }
      onSaved(
        data.workspace,
        `Saved evaluation for ${team.Team_ID} (${liveTotal}/100 · ${recommendation}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evaluation failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="glass-subwidget space-y-4 rounded-[24px] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ClipboardCheck className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Teacher Rubric Evaluation Form
          </h4>
          <p className="text-[11px] text-slate-600">
            Score verified implementation & prompt engineering across the 100-point rubric.
          </p>
        </div>
        <div className="rounded-2xl bg-white/85 px-4 py-2 text-right">
          <p className="font-display text-xl font-bold text-indigo-700">
            {liveTotal}
            <span className="text-xs font-medium text-slate-500">/100</span>
          </p>
          <p className="text-[10px] font-semibold text-slate-600">
            {classifyScore(liveTotal)}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-400/50 bg-rose-50/85 px-3.5 py-2.5 text-xs text-rose-900"
        >
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-5">
        {(
          [
            ["Deployment", deploymentScore, setDeploymentScore, 20],
            ["Frontend UI", frontendScore, setFrontendScore, 20],
            ["Backend", backendScore, setBackendScore, 25],
            ["Evidence", evidenceScore, setEvidenceScore, 15],
            ["Prompt Eng", promptScore, setPromptScore, 20],
          ] as const
        ).map(([label, val, setter, max]) => (
          <div key={label} className="rounded-2xl bg-white/60 p-3">
            <label className="block text-[11px] font-semibold text-slate-700">
              {label} (/{max})
            </label>
            <input
              type="number"
              min={0}
              max={max}
              step="0.5"
              required
              value={val}
              onChange={(e) => setter(e.target.value)}
              className="glass-input mt-1.5 w-full rounded-xl px-2.5 py-1.5 font-mono text-xs font-bold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            />
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Decision Recommendation *
          </label>
          <select
            value={recommendation}
            onChange={(e) =>
              setRecommendation(e.target.value as TeacherRecommendation)
            }
            className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2.5 text-xs font-medium text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <option value="Approve">Approve (Publish to Leaderboard)</option>
            <option value="Needs Revision">
              Needs Revision (Hold in Review Required)
            </option>
            <option value="Flag Plagiarism / Incomplete">
              Flag Plagiarism / Incomplete
            </option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Reviewer Summary Comment
          </label>
          <input
            type="text"
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            placeholder="Verified live demo & architecture..."
            className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Key Strengths
          </label>
          <textarea
            rows={2}
            value={strengths}
            onChange={(e) => setStrengths(e.target.value)}
            placeholder="Strong modularity, clear schema validation..."
            className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Actionable Improvements
          </label>
          <textarea
            rows={2}
            value={improvements}
            onChange={(e) => setImprovements(e.target.value)}
            placeholder="Add automated integration tests..."
            className="glass-input mt-1.5 w-full rounded-2xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          />
        </div>
      </div>

      <div className="flex items-center justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-indigo-600 px-6 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          {existingEval ? "Update Teacher Evaluation" : "Submit Teacher Evaluation"}
        </button>
      </div>
    </form>
  );
}

export function EvaluatorPortal({
  workspace,
  onWorkspaceUpdated,
  onOpenReport,
}: EvaluatorPortalProps) {
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    workspace.assignments[0]?.teamId ?? ""
  );
  const [toast, setToast] = useState<string>("");

  const teamMap = useMemo(() => {
    const m = new Map<string, SubmissionRow>();
    for (const t of workspace.teams) {
      m.set(t.Team_ID, t);
    }
    return m;
  }, [workspace.teams]);

  const evalMap = useMemo(() => {
    const m = new Map<string, TeacherEvaluation>();
    for (const e of workspace.myEvaluations) {
      m.set(e.teamId, e);
    }
    return m;
  }, [workspace.myEvaluations]);

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workspace.assignments.filter((a) => {
      if (filterStatus !== "ALL" && a.status !== filterStatus) return false;
      if (!q) return true;
      const t = teamMap.get(a.teamId);
      return (
        a.teamId.toLowerCase().includes(q) ||
        Boolean(t?.Team_Name.toLowerCase().includes(q)) ||
        Boolean(t?.Project_Title.toLowerCase().includes(q))
      );
    });
  }, [workspace.assignments, filterStatus, searchQuery, teamMap]);

  const activeAssignment =
    workspace.assignments.find((a) => a.teamId === selectedTeamId) ??
    filteredAssignments[0] ??
    workspace.assignments[0] ??
    null;

  const activeTeam = activeAssignment
    ? teamMap.get(activeAssignment.teamId) ?? null
    : null;

  const activeExistingEval = activeTeam
    ? evalMap.get(activeTeam.Team_ID) ?? null
    : null;

  async function handleSelectTeam(assignment: TeamAssignment) {
    setSelectedTeamId(assignment.teamId);
    setToast("");
    if (assignment.status === "Assigned") {
      try {
        const res = await fetch("/api/evaluator/evaluate", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ teamId: assignment.teamId }),
        });
        if (res.ok) {
          onWorkspaceUpdated({
            ...workspace,
            assignments: workspace.assignments.map((a) =>
              a.id === assignment.id ? { ...a, status: "In Progress" } : a
            ),
          });
        }
      } catch {
        // ignore optimistic transition errors
      }
    }
  }

  const repoEvidence = parseSafe<RepoEvidence>(activeTeam?.Repo_Evidence_JSON);
  const webEvidence = parseSafe<WebsiteEvidence>(
    activeTeam?.Website_Evidence_JSON
  );
  const feClear = parseSafe<ClearBreakdown>(activeTeam?.Frontend_CLEAR_JSON);
  const beClear = parseSafe<ClearBreakdown>(activeTeam?.Backend_CLEAR_JSON);

  return (
    <div className="space-y-6">
      {toast && (
        <div
          role="status"
          className="glass-widget rounded-2xl border-emerald-400/50 bg-emerald-50/85 px-5 py-3 text-xs font-medium text-emerald-900"
        >
          {toast}
        </div>
      )}

      {workspace.assignments.length === 0 ? (
        <section className="glass-widget rounded-[32px] p-12 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-indigo-500" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-bold text-slate-900">
            No Teams Assigned Yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-600">
            The Admin Console has not assigned any submitted hackathon teams to{" "}
            <strong>{workspace.evaluator.name}</strong> ({workspace.evaluator.id}) yet.
            Once teams are dispatched from Admin Studio, they will appear here automatically.
          </p>
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* LEFT: ASSIGNED QUEUE */}
          <aside className="glass-widget flex flex-col gap-4 rounded-[28px] p-5 lg:col-span-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                My Assigned Teams ({workspace.assignments.length})
              </h2>
              <p className="text-[11px] text-slate-600">
                Scoped strictly to your Evaluator ID ({workspace.evaluator.id}).
              </p>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search assigned teams..."
                className="glass-input w-full rounded-full py-2 pl-9 pr-4 text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>

            <div className="glass-pill flex flex-wrap gap-1 rounded-full p-1">
              {(["ALL", "Assigned", "In Progress", "Evaluated"] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFilterStatus(st)}
                    className={`flex-1 cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      filterStatus === st
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-950"
                    }`}
                  >
                    {st === "ALL" ? "All" : st}
                  </button>
                )
              )}
            </div>

            <div className="space-y-2.5">
              {filteredAssignments.map((a) => {
                const t = teamMap.get(a.teamId);
                const myEv = evalMap.get(a.teamId);
                const selected = activeAssignment?.id === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => void handleSelectTeam(a)}
                    className={`w-full cursor-pointer rounded-[20px] p-3.5 text-left transition ${
                      selected
                        ? "border border-indigo-500/45 bg-white/75 shadow-sm"
                        : "glass-subwidget hover:bg-white/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-indigo-700">
                        {a.teamId}
                      </span>
                      <div className="flex items-center gap-1">
                        <PriorityBadge priority={a.priority} />
                        <AssignmentStatusBadge status={a.status} />
                      </div>
                    </div>
                    <p className="mt-1 truncate text-sm font-bold text-slate-900">
                      {t?.Project_Title || "Untitled Project"}
                    </p>
                    <p className="truncate text-[11px] text-slate-600">
                      {t?.Team_Name} {myEv ? `· My Score: ${myEv.totalScore}/100` : ""}
                    </p>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* RIGHT: TEAM INSPECTION + RUBRIC FORM */}
          <section className="space-y-5 lg:col-span-8">
            {activeTeam && activeAssignment ? (
              <>
                <div className="glass-widget rounded-[28px] p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-indigo-500/12 px-3 py-1 font-mono text-xs font-bold text-indigo-800">
                          {activeTeam.Team_ID} · {activeTeam.Submission_ID}
                        </span>
                        <PriorityBadge priority={activeAssignment.priority} />
                        <AssignmentStatusBadge status={activeAssignment.status} />
                      </div>
                      <h3 className="mt-3 text-2xl font-bold text-slate-900">
                        {activeTeam.Project_Title}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {activeTeam.Team_Name} · {activeTeam.Student_Names}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {isSafeHttpUrlString(activeTeam.GitHub_URL) && (
                        <a
                          href={activeTeam.GitHub_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white/75"
                        >
                          <GitBranch className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                          GitHub Repo
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                      {isSafeHttpUrlString(activeTeam.Live_Website_URL) && (
                        <a
                          href={activeTeam.Live_Website_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white/75"
                        >
                          <Globe className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          Live URL
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                      {workspace.availableReportTeamIds.includes(
                        activeTeam.Team_ID
                      ) && (
                        <button
                          type="button"
                          onClick={() => onOpenReport(activeTeam.Team_ID)}
                          className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white/75"
                        >
                          <FileText className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                          View Report
                        </button>
                      )}
                    </div>
                  </div>

                  {activeAssignment.notes && (
                    <div className="mt-4 rounded-2xl border border-indigo-400/35 bg-indigo-50/75 px-4 py-2.5 text-xs text-indigo-950">
                      <strong>Admin Instructions:</strong> {activeAssignment.notes}
                    </div>
                  )}

                  <div className="glass-subwidget mt-4 rounded-2xl p-4 text-xs">
                    <p className="font-semibold text-slate-800">Problem Statement</p>
                    <p className="mt-1 leading-relaxed text-slate-700">
                      {activeTeam.Problem_Statement}
                    </p>
                  </div>

                  {/* Automated Verification Telemetry */}
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="glass-subwidget rounded-2xl p-4 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <FileCode2 className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                        GitHub Repo Verification
                      </p>
                      {repoEvidence ? (
                        <div className="mt-2 space-y-1 text-slate-600">
                          <p>
                            Access:{" "}
                            <strong className="text-slate-900">
                              {repoEvidence.repository_access}
                            </strong>{" "}
                            {repoEvidence.default_branch
                              ? `(${repoEvidence.default_branch})`
                              : ""}
                          </p>
                          <p>
                            Files: {repoEvidence.files_inspected.length} inspected · FE{" "}
                            {repoEvidence.frontend_evidence.length} · BE{" "}
                            {repoEvidence.backend_evidence.length}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-2 text-slate-500">
                          Automated workflow check has not run yet (run from Admin Studio or evaluate live links directly).
                        </p>
                      )}
                    </div>

                    <div className="glass-subwidget rounded-2xl p-4 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <Globe className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Live Deployment & AI Status
                      </p>
                      {webEvidence ? (
                        <div className="mt-2 space-y-1 text-slate-600">
                          <p>
                            Status:{" "}
                            <strong className="text-slate-900">
                              {webEvidence.load_status}
                            </strong>{" "}
                            (HTTP {webEvidence.http_status})
                          </p>
                          <p>
                            Buttons: {webEvidence.button_count} · Forms:{" "}
                            {webEvidence.form_count} · Console Errors:{" "}
                            {webEvidence.console_errors.length}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-2 text-slate-500">
                          AI Pre-Score:{" "}
                          {activeTeam.AI_Engine_Used === "live-gemini" &&
                          activeTeam.Total_Score !== ""
                            ? `${activeTeam.Total_Score}/100`
                            : "Manual / Pending"}
                        </p>
                      )}
                    </div>
                  </div>

                  {activeTeam.QA_Issues && (
                    <p className="mt-3 flex items-center gap-2 rounded-2xl bg-amber-500/12 px-3.5 py-2 font-mono text-[11px] text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {activeTeam.QA_Issues}
                    </p>
                  )}

                  <details className="glass-subwidget mt-4 rounded-2xl p-4 text-xs">
                    <summary className="cursor-pointer font-semibold text-slate-900">
                      Inspect Student Frontend & Backend Prompts{" "}
                      {feClear && beClear
                        ? `(Deterministic CLEAR: ${feClear.total + beClear.total}/50)`
                        : ""}
                    </summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl bg-white/75 p-3">
                        <p className="font-semibold text-indigo-800">Frontend Prompt</p>
                        <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-slate-700">
                          {activeTeam.Frontend_Prompt}
                        </pre>
                      </div>
                      <div className="rounded-xl bg-white/75 p-3">
                        <p className="font-semibold text-emerald-800">Backend Prompt</p>
                        <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-slate-700">
                          {activeTeam.Backend_Prompt}
                        </pre>
                      </div>
                    </div>
                  </details>
                </div>

                {/* KEYED RUBRIC FORM */}
                <EvaluationRubricForm
                  key={`${activeTeam.Team_ID}-${activeExistingEval?.submittedAt ?? "new"}`}
                  team={activeTeam}
                  existingEval={activeExistingEval}
                  onSaved={(updated, msg) => {
                    onWorkspaceUpdated(updated);
                    setToast(msg);
                  }}
                />
              </>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
