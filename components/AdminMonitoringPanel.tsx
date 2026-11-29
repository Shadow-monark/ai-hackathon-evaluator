"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Loader2,
  PlusCircle,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import type { EvaluatorAccount, MasterDatabase, TeamAssignment } from "@/lib/types";

interface AdminMonitoringPanelProps {
  database: MasterDatabase;
  evaluators: EvaluatorAccount[];
  onDataChanged: (updatedDb: MasterDatabase, updatedEvaluators?: EvaluatorAccount[]) => void;
}

export function AdminMonitoringPanel({
  database,
  evaluators,
  onDataChanged,
}: AdminMonitoringPanelProps) {
  // Teacher creation state
  const [evId, setEvId] = useState("");
  const [evName, setEvName] = useState("");
  const [evEmail, setEvEmail] = useState("");
  const [evPhone, setEvPhone] = useState("");
  const [evDept, setEvDept] = useState("");
  const [evSpec, setEvSpec] = useState("");
  const [evPass, setEvPass] = useState("");

  // Per-team assignment controls
  const [assignDrafts, setAssignDrafts] = useState<
    Record<string, { evaluatorId: string; priority: TeamAssignment["priority"]; notes: string }>
  >({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [auditFilter, setAuditFilter] = useState<"ALL" | "success" | "denied">("ALL");

  const activeEvaluators = useMemo(
    () => evaluators.filter((e) => e.active),
    [evaluators]
  );

  const assignedTeamIds = useMemo(
    () => new Set(database.assignments.map((a) => a.teamId)),
    [database.assignments]
  );

  const unassignedCount = database.submissions.filter(
    (s) => !assignedTeamIds.has(s.Team_ID)
  ).length;

  const stats = useMemo(() => {
    const totalAssign = database.assignments.length;
    const assigned = database.assignments.filter((a) => a.status === "Assigned").length;
    const inProgress = database.assignments.filter((a) => a.status === "In Progress").length;
    const evaluated = database.assignments.filter((a) => a.status === "Evaluated").length;
    return { totalAssign, assigned, inProgress, evaluated };
  }, [database.assignments]);

  async function refreshDatabaseOnly() {
    const res = await fetch("/api/database", { cache: "no-store" });
    const data = (await res.json()) as {
      ok?: boolean;
      database?: MasterDatabase;
      evaluators?: EvaluatorAccount[];
    };
    if (res.ok && data.database) {
      onDataChanged(data.database, data.evaluators);
    }
  }

  async function handleCreateEvaluator(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey("create-ev");
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/evaluators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: evId.trim(),
          name: evName.trim(),
          email: evEmail.trim(),
          phone: evPhone.trim(),
          department: evDept.trim() || "Engineering",
          specialty: evSpec.trim() || "Full-Stack",
          passcode: evPass.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        evaluators?: EvaluatorAccount[];
        error?: string;
      };
      if (!res.ok || !data.evaluators) {
        throw new Error(data.error || "Failed to add teacher evaluator");
      }
      setEvId("");
      setEvName("");
      setEvEmail("");
      setEvPhone("");
      setEvDept("");
      setEvSpec("");
      setEvPass("");
      setStatusMsg("Added Teacher Evaluator account securely.");
      await refreshDatabaseOnly();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create teacher");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleEvaluator(ev: EvaluatorAccount) {
    setBusyKey(`toggle-${ev.id}`);
    setErrorMsg("");
    try {
      const res = await fetch("/api/admin/evaluators", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ev.id, active: !ev.active }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to update evaluator");
      setStatusMsg(
        `${ev.name} is now ${!ev.active ? "Active" : "Deactivated (sessions revoked)"}.`
      );
      await refreshDatabaseOnly();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteEvaluator(ev: EvaluatorAccount) {
    setBusyKey(`del-${ev.id}`);
    setErrorMsg("");
    try {
      const res = await fetch("/api/admin/evaluators", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ev.id }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        evaluators?: EvaluatorAccount[];
        database?: MasterDatabase;
        error?: string;
      };
      if (!res.ok || !data.database) {
        throw new Error(data.error || "Delete failed");
      }
      onDataChanged(data.database, data.evaluators);
      setStatusMsg(`Removed evaluator ${ev.id}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAutoDistribute() {
    setBusyKey("auto-distribute");
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "auto-distribute", priority: "Normal" }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        assignedCount?: number;
        database?: MasterDatabase;
        error?: string;
      };
      if (!res.ok || !data.database) {
        throw new Error(data.error || "Auto-distribution failed");
      }
      onDataChanged(data.database);
      setStatusMsg(
        `Auto-distributed ${data.assignedCount ?? 0} unassigned team(s) across active teachers.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Auto-distribute error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAssignTeam(teamId: string) {
    const draft = assignDrafts[teamId] ?? {
      evaluatorId: activeEvaluators[0]?.id ?? "",
      priority: "Normal" as const,
      notes: "",
    };
    if (!draft.evaluatorId) {
      setErrorMsg("Select an active Teacher Evaluator first.");
      return;
    }
    setBusyKey(`assign-${teamId}`);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "assign",
          teamId,
          evaluatorId: draft.evaluatorId,
          priority: draft.priority,
          notes: draft.notes,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        database?: MasterDatabase;
        error?: string;
      };
      if (!res.ok || !data.database) {
        throw new Error(data.error || "Assignment failed");
      }
      onDataChanged(data.database);
      setStatusMsg(`Assigned ${teamId} to ${draft.evaluatorId}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Assignment error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleUnassign(teamId: string, evaluatorId: string) {
    setBusyKey(`unassign-${teamId}-${evaluatorId}`);
    setErrorMsg("");
    try {
      const res = await fetch("/api/admin/assignments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamId, evaluatorId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        database?: MasterDatabase;
        error?: string;
      };
      if (!res.ok || !data.database) {
        throw new Error(data.error || "Unassign failed");
      }
      onDataChanged(data.database);
      setStatusMsg(`Removed ${evaluatorId} from ${teamId}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unassign error");
    } finally {
      setBusyKey(null);
    }
  }

  const visibleAuditLogs = database.auditLogs.filter((entry) =>
    auditFilter === "ALL" ? true : entry.outcome === auditFilter
  );

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div
          role="status"
          className="glass-widget rounded-2xl border-emerald-400/50 bg-emerald-50/85 px-5 py-3 text-xs font-medium text-emerald-900"
        >
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="glass-widget rounded-2xl border-rose-400/50 bg-rose-50/85 px-5 py-3 text-xs font-medium text-rose-900"
        >
          {errorMsg}
        </div>
      )}

      {/* MONITORING CONTROL TOWER KPIs */}
      <section className="glass-widget rounded-[32px] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <Activity className="h-5 w-5 text-indigo-600" aria-hidden="true" />
              Teacher Dispatch & Monitoring System
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Live visibility into which Teacher Evaluator owns each team, progress status, scores, and security audit trail.
            </p>
          </div>
          <button
            type="button"
            disabled={busyKey !== null || unassignedCount === 0 || activeEvaluators.length === 0}
            onClick={() => void handleAutoDistribute()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {busyKey === "auto-distribute" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Auto-Distribute Unassigned ({unassignedCount})
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Active Teachers", activeEvaluators.length, "text-indigo-700"],
            ["Unassigned Teams", unassignedCount, "text-amber-700"],
            ["Total Assignments", stats.totalAssign, "text-slate-900"],
            ["Assigned Queue", stats.assigned, "text-sky-700"],
            ["In Progress", stats.inProgress, "text-indigo-700"],
            ["Completed Evals", stats.evaluated, "text-emerald-700"],
          ].map(([label, val, cls]) => (
            <div key={String(label)} className="glass-subwidget rounded-2xl p-4">
              <p className="text-[11px] font-medium text-slate-500">{label}</p>
              <p className={`mt-1 font-display text-2xl font-bold ${cls}`}>{val}</p>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION A: TEACHER ROSTER + ADD FORM */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="glass-widget rounded-[28px] p-6 lg:col-span-5">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <UserPlus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Add Teacher Evaluator
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Issue isolated credentials so teachers can sign in on{" "}
            <code className="font-mono text-indigo-700">/evaluator</code>.
          </p>

          <form onSubmit={handleCreateEvaluator} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={evId}
                onChange={(e) => setEvId(e.target.value)}
                placeholder="ID (e.g. EV-101)"
                className="glass-input rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
              />
              <input
                type="text"
                required
                value={evName}
                onChange={(e) => setEvName(e.target.value)}
                placeholder="Full Name (Dr. Verma)"
                className="glass-input rounded-2xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="email"
                required
                value={evEmail}
                onChange={(e) => setEvEmail(e.target.value)}
                placeholder="Gmail / Email (verma@gmail.com)"
                className="glass-input rounded-2xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400"
              />
              <input
                type="tel"
                value={evPhone}
                onChange={(e) => setEvPhone(e.target.value)}
                placeholder="Phone (+919876543210, optional)"
                className="glass-input rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={evDept}
                onChange={(e) => setEvDept(e.target.value)}
                placeholder="Department (CSE)"
                className="glass-input rounded-2xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400"
              />
              <input
                type="text"
                value={evSpec}
                onChange={(e) => setEvSpec(e.target.value)}
                placeholder="Specialty (Backend / AI)"
                className="glass-input rounded-2xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400"
              />
            </div>
            <input
              type="password"
              required
              minLength={6}
              value={evPass}
              onChange={(e) => setEvPass(e.target.value)}
              placeholder="Evaluator Passcode (min 6 chars)"
              className="glass-input w-full rounded-2xl px-3.5 py-2 font-mono text-xs text-slate-900 placeholder-slate-400"
            />
            <button
              type="submit"
              disabled={busyKey === "create-ev"}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
            >
              <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Create Teacher Evaluator Account
            </button>
          </form>
        </section>

        {/* WORKLOAD & MONITORING MATRIX PER TEACHER */}
        <section className="glass-widget space-y-4 rounded-[28px] p-6 lg:col-span-7">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Users className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Teacher Workload & Team Tracking ({evaluators.length})
          </h3>

          {evaluators.length === 0 ? (
            <div className="glass-subwidget rounded-2xl p-8 text-center text-xs text-slate-500">
              No teacher evaluators added yet. Create your first evaluator on the left.
            </div>
          ) : (
            <div className="space-y-3">
              {evaluators.map((ev) => {
                const evAssigns = database.assignments.filter(
                  (a) => a.evaluatorId === ev.id
                );
                const evDone = evAssigns.filter(
                  (a) => a.status === "Evaluated"
                ).length;
                const evScores = database.teacherEvaluations.filter(
                  (t) => t.evaluatorId === ev.id
                );
                const avgScore = evScores.length
                  ? Number(
                      (
                        evScores.reduce((a, b) => a + b.totalScore, 0) /
                        evScores.length
                      ).toFixed(1)
                    )
                  : null;
                const pct = evAssigns.length
                  ? Math.round((evDone / evAssigns.length) * 100)
                  : 0;

                return (
                  <div
                    key={ev.id}
                    className="glass-subwidget rounded-[22px] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-indigo-700">
                            {ev.id}
                          </span>
                          <span className="font-bold text-slate-900">{ev.name}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              ev.active
                                ? "bg-emerald-500/15 text-emerald-800"
                                : "bg-rose-500/15 text-rose-800"
                            }`}
                          >
                            {ev.active ? "Active" : "Disabled"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {ev.email}{ev.phone ? ` · ${ev.phone}` : ""} · {ev.department} ({ev.specialty})
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleEvaluator(ev)}
                          disabled={busyKey !== null}
                          className="glass-pill cursor-pointer rounded-full px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white/75"
                        >
                          {ev.active ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEvaluator(ev)}
                          disabled={busyKey !== null}
                          aria-label={`Remove ${ev.name}`}
                          className="glass-pill cursor-pointer rounded-full p-1.5 text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600">
                      <span>
                        Progress: {evDone}/{evAssigns.length} ({pct}%)
                      </span>
                      <span>
                        Avg Given: {avgScore !== null ? `${avgScore}/100` : "—"}
                      </span>
                      <span>
                        Last Login:{" "}
                        {ev.lastLoginAt
                          ? new Date(ev.lastLoginAt).toLocaleString()
                          : "Never"}
                      </span>
                    </div>

                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/50">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    {evAssigns.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {evAssigns.map((a) => (
                          <span
                            key={a.id}
                            className="glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] text-slate-800"
                          >
                            <span className="font-mono font-semibold text-indigo-700">
                              {a.teamId}
                            </span>
                            <span>({a.status})</span>
                            <button
                              type="button"
                              aria-label={`Unassign ${a.teamId} from ${ev.name}`}
                              onClick={() => void handleUnassign(a.teamId, ev.id)}
                              className="cursor-pointer text-slate-500 hover:text-rose-700"
                            >
                              <XCircle className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* SECTION B: TEAM DISPATCH TABLE (WHICH TEAM GOES TO WHICH TEACHER) */}
      <section className="glass-widget space-y-4 rounded-[28px] p-6">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <ArrowRightLeft className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Team-to-Teacher Dispatch Matrix ({database.submissions.length} Teams)
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Assign any submitted team to specific Teacher Evaluators and compare AI Pre-Scores against Teacher Scores.
          </p>
        </div>

        {database.submissions.length === 0 ? (
          <div className="glass-subwidget rounded-2xl p-8 text-center text-xs text-slate-500">
            No student submissions yet. Once students submit via{" "}
            <code className="font-mono">/</code>, assign teams here.
          </div>
        ) : (
          <div className="space-y-3">
            {database.submissions.map((team) => {
              const teamAssigns = database.assignments.filter(
                (a) => a.teamId === team.Team_ID
              );
              const draft = assignDrafts[team.Team_ID] ?? {
                evaluatorId: activeEvaluators[0]?.id ?? "",
                priority: "Normal" as const,
                notes: "",
              };
              const aiScoreNum =
                team.AI_Engine_Used === "live-gemini" && team.Total_Score !== ""
                  ? Number(team.Total_Score)
                  : null;
              const teacherScoreNum =
                team.Teacher_Avg_Score !== undefined &&
                team.Teacher_Avg_Score !== ""
                  ? Number(team.Teacher_Avg_Score)
                  : null;
              const variance =
                aiScoreNum !== null && teacherScoreNum !== null
                  ? Math.abs(aiScoreNum - teacherScoreNum)
                  : 0;

              return (
                <div
                  key={team.Team_ID}
                  className="glass-subwidget rounded-[22px] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-indigo-700">
                          {team.Team_ID}
                        </span>
                        <span className="font-bold text-slate-900">
                          {team.Project_Title}
                        </span>
                        <span className="text-slate-600">({team.Team_Name})</span>
                        {variance >= 15 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-900">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            AI vs Teacher Variance {variance.toFixed(1)} pts
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-slate-600">
                        <span>Status: {team.Evaluation_Status || "Pending"}</span>
                        <span>
                          AI Pre-Score:{" "}
                          {aiScoreNum !== null ? `${aiScoreNum}/100` : "Not Scored"}
                        </span>
                        <span>
                          Teacher Avg:{" "}
                          {teacherScoreNum !== null
                            ? `${teacherScoreNum}/100`
                            : "Pending"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {teamAssigns.length === 0 ? (
                        <span className="rounded-full bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-800">
                          Unassigned
                        </span>
                      ) : (
                        teamAssigns.map((a) => (
                          <span
                            key={a.id}
                            className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-slate-800"
                          >
                            <UserCheck className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                            {a.evaluatorName} · {a.status} ({a.priority})
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 border-t border-white/50 pt-3 sm:grid-cols-4">
                    <select
                      aria-label={`Select teacher for ${team.Team_ID}`}
                      value={draft.evaluatorId}
                      onChange={(e) =>
                        setAssignDrafts((prev) => ({
                          ...prev,
                          [team.Team_ID]: { ...draft, evaluatorId: e.target.value },
                        }))
                      }
                      className="glass-input rounded-2xl px-3 py-2 text-xs text-slate-900"
                    >
                      {activeEvaluators.length === 0 ? (
                        <option value="">No active teachers</option>
                      ) : (
                        activeEvaluators.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.id} · {ev.name}
                          </option>
                        ))
                      )}
                    </select>

                    <select
                      aria-label={`Select priority for ${team.Team_ID}`}
                      value={draft.priority}
                      onChange={(e) =>
                        setAssignDrafts((prev) => ({
                          ...prev,
                          [team.Team_ID]: {
                            ...draft,
                            priority: e.target.value as TeamAssignment["priority"],
                          },
                        }))
                      }
                      className="glass-input rounded-2xl px-3 py-2 text-xs text-slate-900"
                    >
                      <option value="Normal">Normal Priority</option>
                      <option value="High">High Priority</option>
                      <option value="Urgent">Urgent Priority</option>
                    </select>

                    <input
                      type="text"
                      value={draft.notes}
                      onChange={(e) =>
                        setAssignDrafts((prev) => ({
                          ...prev,
                          [team.Team_ID]: { ...draft, notes: e.target.value },
                        }))
                      }
                      placeholder="Reviewer instructions (optional)..."
                      className="glass-input rounded-2xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400"
                    />

                    <button
                      type="button"
                      disabled={busyKey !== null || activeEvaluators.length === 0}
                      onClick={() => void handleAssignTeam(team.Team_ID)}
                      className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Assign Teacher
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION C: SECURITY & WORKFLOW AUDIT LOG */}
      <section className="glass-widget space-y-4 rounded-[28px] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldAlert className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Security & Workflow Audit Log ({visibleAuditLogs.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Tamper-visible log of logins, access denials, teacher assignments, and grading actions.
            </p>
          </div>
          <div className="glass-pill flex gap-1 rounded-full p-1 text-xs">
            {(["ALL", "success", "denied"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setAuditFilter(f)}
                className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  auditFilter === f
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                {f === "ALL" ? "All Events" : f === "success" ? "Allowed" : "Blocked / Denied"}
              </button>
            ))}
          </div>
        </div>

        {visibleAuditLogs.length === 0 ? (
          <p className="glass-subwidget rounded-2xl p-6 text-center text-xs text-slate-500">
            No matching audit events recorded yet.
          </p>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {visibleAuditLogs.slice(0, 40).map((entry) => (
              <div
                key={entry.id}
                className="glass-subwidget flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      entry.outcome === "denied" || entry.outcome === "error"
                        ? "bg-rose-500/15 text-rose-800"
                        : "bg-emerald-500/15 text-emerald-800"
                    }`}
                  >
                    {entry.outcome}
                  </span>
                  <span className="font-mono font-semibold text-slate-900">
                    {entry.action}
                  </span>
                  <span className="font-mono text-[11px] text-indigo-700">
                    {entry.actorRole}:{entry.actorId} → {entry.target}
                  </span>
                </div>
                <span className="text-[11px] text-slate-600">{entry.detail}</span>
                <span className="font-mono text-[10px] text-slate-500">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
