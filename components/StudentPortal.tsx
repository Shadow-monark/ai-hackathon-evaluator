"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Send,
  UserCheck,
} from "lucide-react";
import type {
  ClearBreakdown,
  PublicLeaderboardEntry,
  SubmissionInput,
  SubmissionRow,
  TeacherRecommendation,
} from "@/lib/types";
import { isSafeHttpUrlString } from "@/lib/security/validate";
import { estimateTokens, validateSubmission } from "@/lib/evaluator/validation";

export interface TeamTeacherFeedback {
  evaluatorName: string;
  totalScore: number;
  recommendation: TeacherRecommendation;
  strengths: string;
  improvements: string;
  comments: string;
  submittedAt: string;
}

export interface UnlockedTeamData {
  submission: SubmissionRow;
  assignedTeachers: Array<{ evaluatorName: string; status: string }>;
  teacherFeedback: TeamTeacherFeedback[];
  hasReport: boolean;
}

interface StudentPortalProps {
  mode: "submit" | "track";
  leaderboard: PublicLeaderboardEntry[];
  submittedCount: number;
  unlockedTeam: UnlockedTeamData | null;
  onTeamUnlocked: (data: UnlockedTeamData) => void;
  onSwitchMode: (mode: "submit" | "track") => void;
  onSubmitted: (submission: SubmissionRow) => Promise<void>;
  onOpenReport: (teamId: string) => void;
}

const INITIAL_FORM: SubmissionInput = {
  Team_ID: "",
  Team_Name: "",
  Project_Title: "",
  Student_Names: "",
  Problem_Statement: "",
  GitHub_URL: "",
  Live_Website_URL: "",
  Frontend_Prompt: "",
  Backend_Prompt: "",
  Submission_Version: "1",
};

const FIELD_META: Array<{
  key: keyof SubmissionInput | "teamPasscode";
  label: string;
  id: string;
  step: 1 | 2;
}> = [
  { key: "Team_ID", label: "Team ID", id: "field-team-id", step: 1 },
  { key: "Team_Name", label: "Team Name", id: "field-team-name", step: 1 },
  { key: "Project_Title", label: "Project Title", id: "field-project-title", step: 1 },
  { key: "Student_Names", label: "Student Names", id: "field-student-names", step: 1 },
  { key: "teamPasscode", label: "Team Passcode", id: "field-team-passcode", step: 1 },
  { key: "Problem_Statement", label: "Problem Statement", id: "field-problem-statement", step: 1 },
  { key: "GitHub_URL", label: "GitHub Repository URL", id: "field-github-url", step: 2 },
  { key: "Live_Website_URL", label: "Live Website URL", id: "field-live-url", step: 2 },
  { key: "Frontend_Prompt", label: "Frontend Prompt", id: "field-fe-prompt", step: 2 },
  { key: "Backend_Prompt", label: "Backend Prompt", id: "field-be-prompt", step: 2 },
];

function StatusPill({ status }: { status: string }) {
  const s = status || "Pending";
  if (s === "Evaluated" || s === "Approved") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-3 py-1 text-xs font-medium text-emerald-800">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        {s}
      </span>
    );
  }
  if (s === "Review Required" || s === "Incomplete") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/12 px-3 py-1 text-xs font-medium text-amber-800">
        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
        {s}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/12 px-3 py-1 text-xs font-medium text-sky-800">
      <Clock className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
      {s}
    </span>
  );
}

function parseClearSafe(raw: string): ClearBreakdown | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ClearBreakdown;
  } catch {
    return null;
  }
}

export function StudentPortal({
  mode,
  leaderboard,
  submittedCount,
  unlockedTeam,
  onTeamUnlocked,
  onSwitchMode,
  onSubmitted,
  onOpenReport,
}: StudentPortalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState<SubmissionInput>(INITIAL_FORM);
  const [teamPasscode, setTeamPasscode] = useState<string>("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorSummary, setErrorSummary] = useState<
    Array<{ id: string; message: string; step: 1 | 2 }>
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitBanner, setSubmitBanner] = useState<string>("");

  const [lookupTeamId, setLookupTeamId] = useState(
    unlockedTeam?.submission.Team_ID ?? ""
  );
  const [lookupPasscode, setLookupPasscode] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");

  const errorBoxRef = useRef<HTMLDivElement | null>(null);

  const feTokens = useMemo(
    () => estimateTokens(form.Frontend_Prompt),
    [form.Frontend_Prompt]
  );
  const beTokens = useMemo(
    () => estimateTokens(form.Backend_Prompt),
    [form.Backend_Prompt]
  );

  function setField<K extends keyof SubmissionInput>(
    key: K,
    value: SubmissionInput[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }

  function handleEditExisting(row: SubmissionRow) {
    setForm({
      Team_ID: row.Team_ID,
      Team_Name: row.Team_Name,
      Project_Title: row.Project_Title,
      Student_Names: row.Student_Names,
      Problem_Statement: row.Problem_Statement,
      GitHub_URL: row.GitHub_URL,
      Live_Website_URL: row.Live_Website_URL,
      Frontend_Prompt: row.Frontend_Prompt,
      Backend_Prompt: row.Backend_Prompt,
      Submission_Version: String(Number(row.Submission_Version || 1) + 1),
    });
    setFieldErrors({});
    setErrorSummary([]);
    setSubmitBanner("");
    setStep(1);
    onSwitchMode("submit");
  }

  async function handleUnlockLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupError("");
    if (!lookupTeamId.trim()) {
      setLookupError("Enter your Team ID.");
      return;
    }
    setLookupLoading(true);
    try {
      const res = await fetch("/api/student/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamId: lookupTeamId.trim(),
          teamPasscode: lookupPasscode.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        submission?: SubmissionRow;
        assignedTeachers?: Array<{ evaluatorName: string; status: string }>;
        teacherFeedback?: TeamTeacherFeedback[];
        hasReport?: boolean;
        error?: string;
      };
      if (!res.ok || !data.submission) {
        throw new Error(data.error || "Unable to unlock team scorecard");
      }
      onTeamUnlocked({
        submission: data.submission,
        assignedTeachers: data.assignedTeachers ?? [],
        teacherFeedback: data.teacherFeedback ?? [],
        hasReport: Boolean(data.hasReport),
      });
      setLookupPasscode("");
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setLookupLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitBanner("");

    const check = validateSubmission(form, false);
    const nextFieldErrors: Record<string, string> = {};
    const summary: Array<{ id: string; message: string; step: 1 | 2 }> = [];

    if (check.validation_status === "INCOMPLETE") {
      for (const issue of check.issues) {
        const matchedMeta = FIELD_META.find((m) => issue.includes(m.key));
        if (matchedMeta) {
          nextFieldErrors[matchedMeta.key] = issue;
          summary.push({
            id: matchedMeta.id,
            message: issue,
            step: matchedMeta.step,
          });
        } else {
          summary.push({ id: "field-team-id", message: issue, step: 1 });
        }
      }
    }

    const passcodeRequired =
      unlockedTeam?.submission.Team_ID !== form.Team_ID.trim();
    if (passcodeRequired && teamPasscode.trim().length < 6) {
      const msg = "Team Access Passcode must be at least 6 characters";
      nextFieldErrors.teamPasscode = msg;
      summary.push({ id: "field-team-passcode", message: msg, step: 1 });
    }

    if (summary.length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorSummary(summary);
      setStep(summary[0].step);
      requestAnimationFrame(() => errorBoxRef.current?.focus());
      return;
    }

    setSubmitting(true);
    setErrorSummary([]);
    setFieldErrors({});
    try {
      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          teamPasscode: teamPasscode.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        submission?: SubmissionRow;
        error?: string;
        issues?: string[];
        n8nForwarded?: boolean;
      };
      if (!res.ok || !data.submission) {
        throw new Error(
          data.issues?.join("; ") || data.error || "Submission failed"
        );
      }
      setLookupTeamId(data.submission.Team_ID);
      setSubmitBanner(
        `Queued ${data.submission.Submission_ID} securely.${
          data.n8nForwarded ? " Forwarded to n8n webhook." : ""
        } Use your Team Access Passcode anytime to track results.`
      );
      await onSubmitted(data.submission);
    } catch (err) {
      setErrorSummary([
        {
          id: "field-team-id",
          step: 1,
          message:
            err instanceof Error ? err.message : "Failed to submit project",
        },
      ]);
      requestAnimationFrame(() => errorBoxRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  }

  const activeSub = unlockedTeam?.submission ?? null;
  const feClear = activeSub ? parseClearSafe(activeSub.Frontend_CLEAR_JSON) : null;
  const beClear = activeSub ? parseClearSafe(activeSub.Backend_CLEAR_JSON) : null;

  if (mode === "track") {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <section className="glass-widget rounded-[28px] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-900">
                <Lock className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                Track Your Team Scorecard
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Verify your Team ID and Access Passcode to unlock your private evaluation report & teacher feedback.
              </p>
            </div>
            <span className="glass-pill rounded-full px-3 py-1 font-mono text-xs text-slate-700">
              {submittedCount} Total Submission(s)
            </span>
          </div>

          <form
            onSubmit={handleUnlockLookup}
            className="mt-4 grid gap-3 sm:grid-cols-3"
          >
            <input
              type="text"
              aria-label="Team ID"
              value={lookupTeamId}
              onChange={(e) => setLookupTeamId(e.target.value)}
              placeholder="Team ID (e.g. TEAM-101)"
              className="glass-input rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            />
            <input
              type="password"
              aria-label="Team Access Passcode"
              value={lookupPasscode}
              onChange={(e) => setLookupPasscode(e.target.value)}
              placeholder="Team Access Passcode"
              className="glass-input rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={lookupLoading}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {lookupLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Unlock Scorecard
            </button>
          </form>

          {lookupError && (
            <p
              role="alert"
              className="mt-3 rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-2.5 text-xs text-rose-900"
            >
              {lookupError}
            </p>
          )}
        </section>

        {activeSub && (
          <div className="grid gap-6 md:grid-cols-12">
            <section className="glass-widget flex flex-col justify-between rounded-[28px] p-6 md:col-span-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-full bg-indigo-500/12 px-3 py-1 font-mono text-xs font-medium text-indigo-800">
                    {activeSub.Submission_ID}
                  </span>
                  <StatusPill status={activeSub.Evaluation_Status} />
                </div>

                <h3 className="mt-4 text-2xl font-bold text-slate-900">
                  {activeSub.Project_Title || "Untitled Project"}
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  {activeSub.Team_Name} · {activeSub.Student_Names}
                </p>

                <div className="mt-5 flex flex-wrap gap-2">
                  {isSafeHttpUrlString(activeSub.GitHub_URL) && (
                    <a
                      href={activeSub.GitHub_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-subwidget inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white/60 hover:text-indigo-700"
                    >
                      <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                      GitHub Repo
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                  {isSafeHttpUrlString(activeSub.Live_Website_URL) && (
                    <a
                      href={activeSub.Live_Website_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-subwidget inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white/60 hover:text-emerald-700"
                    >
                      <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                      Live App
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>

                {unlockedTeam && unlockedTeam.assignedTeachers.length > 0 && (
                  <div className="glass-subwidget mt-4 rounded-2xl p-3.5 text-xs">
                    <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                      <UserCheck className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                      Assigned Evaluators
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {unlockedTeam.assignedTeachers.map((t, i) => (
                        <span
                          key={`${t.evaluatorName}-${i}`}
                          className="glass-pill rounded-full px-2.5 py-0.5 text-[11px] text-slate-700"
                        >
                          {t.evaluatorName} ({t.status})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="glass-subwidget mt-6 space-y-3 rounded-[22px] p-5">
                {activeSub.Faculty_Adjusted_Score !== "" ||
                activeSub.Total_Score !== "" ? (
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Final Evaluation Score
                      </p>
                      <p className="mt-1 font-display text-4xl font-bold text-slate-900">
                        {activeSub.Faculty_Adjusted_Score !== ""
                          ? activeSub.Faculty_Adjusted_Score
                          : activeSub.Total_Score}
                        <span className="text-base font-medium text-slate-500">
                          /100
                        </span>
                      </p>
                    </div>
                    <span className="inline-block rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-800">
                      {activeSub.Classification || "Pending"}
                    </span>
                  </div>
                ) : (
                  <p className="text-sm text-slate-600">
                    Waiting for automated verification & assigned Teacher Evaluator review.
                  </p>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  {unlockedTeam?.hasReport && (
                    <button
                      type="button"
                      onClick={() => onOpenReport(activeSub.Team_ID)}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      Open Official Report & PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleEditExisting(activeSub)}
                    className="glass-pill inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white/60"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit & Resubmit New Version
                  </button>
                </div>
              </div>
            </section>

            <section className="glass-widget space-y-5 rounded-[28px] p-6 md:col-span-7">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Verification & Rubric Breakdown
                </h3>
                <p className="text-xs text-slate-500">
                  Real GitHub/live deployment checks plus verified Teacher & Gemini assessments.
                </p>
              </div>

              {activeSub.QA_Issues && (
                <div
                  role="alert"
                  className="rounded-2xl border border-amber-400/40 bg-amber-50/85 p-3.5 text-xs text-amber-900"
                >
                  <p className="font-semibold">Status Notice</p>
                  <p className="mt-1 font-mono">{activeSub.QA_Issues}</p>
                </div>
              )}

              {activeSub.Deployment_Score !== "" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ["Deployment", activeSub.Deployment_Score, 20],
                    ["Frontend UI", activeSub.Frontend_Score === "" ? "—" : activeSub.Frontend_Score, 20],
                    ["Backend Logic", activeSub.Backend_Score === "" ? "—" : activeSub.Backend_Score, 25],
                    ["Code & Evidence", activeSub.Evidence_Score, 15],
                    ["Prompt Quality", activeSub.Prompt_Engineering_Score === "" ? "—" : activeSub.Prompt_Engineering_Score, 20],
                  ].map(([label, score, max]) => (
                    <div key={String(label)} className="glass-subwidget rounded-2xl p-3.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">{label}</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {score}/{max}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="glass-subwidget rounded-2xl p-6 text-center text-xs text-slate-600">
                  Queued for verification pipeline and evaluator assignment.
                </div>
              )}

              {unlockedTeam && unlockedTeam.teacherFeedback.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Teacher Evaluator Feedback
                  </h4>
                  {unlockedTeam.teacherFeedback.map((fb, idx) => (
                    <div
                      key={`${fb.evaluatorName}-${idx}`}
                      className="glass-subwidget rounded-2xl p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {fb.evaluatorName} · {fb.recommendation}
                        </span>
                        <span className="font-mono font-bold text-indigo-700">
                          {fb.totalScore}/100
                        </span>
                      </div>
                      {fb.strengths && (
                        <p className="mt-1.5 text-slate-700">
                          <strong>Strengths:</strong> {fb.strengths}
                        </p>
                      )}
                      {fb.improvements && (
                        <p className="mt-1 text-slate-700">
                          <strong>Improvements:</strong> {fb.improvements}
                        </p>
                      )}
                      {fb.comments && (
                        <p className="mt-1 text-slate-600">{fb.comments}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(feClear || beClear) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {feClear && (
                    <div className="glass-subwidget rounded-2xl p-3.5 text-xs">
                      <p className="font-semibold text-indigo-900">
                        Frontend CLEAR · {feClear.total}/25
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1 font-mono text-[11px] text-slate-700">
                        {(["C", "L", "E", "A", "R"] as const).map((k) => (
                          <span key={k} className="rounded-full bg-white/75 px-2 py-0.5">
                            {k}:{feClear[k].score}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {beClear && (
                    <div className="glass-subwidget rounded-2xl p-3.5 text-xs">
                      <p className="font-semibold text-emerald-900">
                        Backend CLEAR · {beClear.total}/25
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1 font-mono text-[11px] text-slate-700">
                        {(["C", "L", "E", "A", "R"] as const).map((k) => (
                          <span key={k} className="rounded-full bg-white/75 px-2 py-0.5">
                            {k}:{beClear[k].score}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Public Non-Sensitive Standings */}
        <section className="glass-widget rounded-[28px] p-6">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Award className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Official Hackathon Standings ({leaderboard.length})
          </h3>
          {leaderboard.length === 0 ? (
            <p className="glass-subwidget mt-3 rounded-2xl p-6 text-center text-xs text-slate-500">
              No finalized rankings yet. Scores appear once teams complete evaluation.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {leaderboard.map((row) => (
                <div
                  key={row.Team_ID}
                  className="glass-subwidget flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600/12 font-display font-bold text-indigo-700">
                      #{row.Rank}
                    </span>
                    <div>
                      <p className="font-bold text-slate-900">{row.Project_Title}</p>
                      <p className="text-slate-600">
                        <span className="font-mono">{row.Team_ID}</span> · {row.Team_Name}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-display text-base font-bold text-emerald-700">
                      {row.Final_Score !== "" ? `${row.Final_Score}/100` : "—"}
                    </span>
                    <p className="text-[11px] text-slate-500">{row.Classification}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <section
        aria-labelledby="student-form-heading"
        className="glass-widget rounded-[32px] p-6 sm:p-8"
      >
        <div>
          <h2 id="student-form-heading" className="text-2xl font-bold text-slate-900">
            Submit Your Hackathon Project
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            2 clean steps with Team Passcode protection — your GitHub repo and live URL are verified automatically and routed to an assigned Evaluator.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Submission Steps"
          className="glass-pill mt-6 grid grid-cols-2 gap-2 rounded-full p-1.5"
        >
          {(
            [
              [1, "1. Team & Idea"],
              [2, "2. Links & Prompts"],
            ] as const
          ).map(([num, title]) => {
            const active = step === num;
            return (
              <button
                key={num}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStep(num)}
                className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  active
                    ? "bg-white/90 text-indigo-700 shadow-sm"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                {title}
              </button>
            );
          })}
        </div>

        {errorSummary.length > 0 && (
          <div
            ref={errorBoxRef}
            role="alert"
            tabIndex={-1}
            aria-labelledby="form-error-summary-title"
            className="mt-5 rounded-2xl border border-rose-400/50 bg-rose-50/85 p-4 focus:outline-none"
          >
            <h3
              id="form-error-summary-title"
              className="flex items-center gap-2 text-sm font-semibold text-rose-900"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              Please fix {errorSummary.length} field(s) before submitting
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-800">
              {errorSummary.map((err, idx) => (
                <li key={`${err.id}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => setStep(err.step)}
                    className="cursor-pointer text-left underline underline-offset-2"
                  >
                    {err.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {submitBanner && (
          <div
            role="status"
            className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-400/45 bg-emerald-50/85 p-4 text-xs text-emerald-900"
          >
            <span className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              {submitBanner}
            </span>
            <button
              type="button"
              onClick={() => onSwitchMode("track")}
              className="cursor-pointer rounded-full bg-emerald-600 px-3.5 py-1.5 font-semibold text-white transition hover:bg-emerald-500"
            >
              Track Status
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="field-team-id" className="block text-xs font-semibold text-slate-700">
                    Team ID *
                  </label>
                  <input
                    id="field-team-id"
                    type="text"
                    value={form.Team_ID}
                    onChange={(e) => setField("Team_ID", e.target.value)}
                    placeholder="TEAM-101"
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Team_ID && (
                    <p className="mt-1 text-xs text-rose-700">{fieldErrors.Team_ID}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="field-team-name" className="block text-xs font-semibold text-slate-700">
                    Team Name *
                  </label>
                  <input
                    id="field-team-name"
                    type="text"
                    value={form.Team_Name}
                    onChange={(e) => setField("Team_Name", e.target.value)}
                    placeholder="Enter your team name"
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Team_Name && (
                    <p className="mt-1 text-xs text-rose-700">{fieldErrors.Team_Name}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="field-project-title" className="block text-xs font-semibold text-slate-700">
                    Project Title *
                  </label>
                  <input
                    id="field-project-title"
                    type="text"
                    value={form.Project_Title}
                    onChange={(e) => setField("Project_Title", e.target.value)}
                    placeholder="Project title"
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Project_Title && (
                    <p className="mt-1 text-xs text-rose-700">{fieldErrors.Project_Title}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="field-student-names" className="block text-xs font-semibold text-slate-700">
                    Student Names *
                  </label>
                  <input
                    id="field-student-names"
                    type="text"
                    value={form.Student_Names}
                    onChange={(e) => setField("Student_Names", e.target.value)}
                    placeholder="Comma-separated member names"
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Student_Names && (
                    <p className="mt-1 text-xs text-rose-700">{fieldErrors.Student_Names}</p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="field-team-passcode" className="block text-xs font-semibold text-slate-700">
                  Team Access Passcode * (min 6 chars — protects against unauthorized edits)
                </label>
                <input
                  id="field-team-passcode"
                  type="password"
                  value={teamPasscode}
                  onChange={(e) => {
                    setTeamPasscode(e.target.value);
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.teamPasscode;
                      return next;
                    });
                  }}
                  placeholder="Create or confirm your Team Access Passcode"
                  className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                />
                {fieldErrors.teamPasscode && (
                  <p className="mt-1 text-xs text-rose-700">{fieldErrors.teamPasscode}</p>
                )}
              </div>

              <div>
                <label htmlFor="field-problem-statement" className="block text-xs font-semibold text-slate-700">
                  Problem Statement *
                </label>
                <textarea
                  id="field-problem-statement"
                  rows={3}
                  value={form.Problem_Statement}
                  onChange={(e) => setField("Problem_Statement", e.target.value)}
                  placeholder="Describe the real-world problem your project solves..."
                  className="glass-input mt-1.5 w-full rounded-2xl px-4 py-3 text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                />
                {fieldErrors.Problem_Statement && (
                  <p className="mt-1 text-xs text-rose-700">
                    {fieldErrors.Problem_Statement}
                  </p>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="field-github-url" className="block text-xs font-semibold text-slate-700">
                    GitHub Repository URL *
                  </label>
                  <input
                    id="field-github-url"
                    type="url"
                    value={form.GitHub_URL}
                    onChange={(e) => setField("GitHub_URL", e.target.value)}
                    placeholder="https://github.com/owner/repo"
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.GitHub_URL && (
                    <p className="mt-1 text-xs text-rose-700">{fieldErrors.GitHub_URL}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="field-live-url" className="block text-xs font-semibold text-slate-700">
                    Live Website URL *
                  </label>
                  <input
                    id="field-live-url"
                    type="url"
                    value={form.Live_Website_URL}
                    onChange={(e) => setField("Live_Website_URL", e.target.value)}
                    placeholder="https://your-deployed-app.example.com"
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Live_Website_URL && (
                    <p className="mt-1 text-xs text-rose-700">
                      {fieldErrors.Live_Website_URL}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="field-fe-prompt" className="block text-xs font-semibold text-slate-700">
                      Frontend Prompt *
                    </label>
                    <span className="glass-pill rounded-full px-2.5 py-0.5 font-mono text-[11px] text-slate-700">
                      ~{feTokens} tokens
                    </span>
                  </div>
                  <textarea
                    id="field-fe-prompt"
                    rows={5}
                    value={form.Frontend_Prompt}
                    onChange={(e) => setField("Frontend_Prompt", e.target.value)}
                    placeholder="Paste your exact frontend prompt..."
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-3 text-xs leading-relaxed text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Frontend_Prompt && (
                    <p className="mt-1 text-xs text-rose-700">
                      {fieldErrors.Frontend_Prompt}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="field-be-prompt" className="block text-xs font-semibold text-slate-700">
                      Backend Prompt *
                    </label>
                    <span className="glass-pill rounded-full px-2.5 py-0.5 font-mono text-[11px] text-slate-700">
                      ~{beTokens} tokens
                    </span>
                  </div>
                  <textarea
                    id="field-be-prompt"
                    rows={5}
                    value={form.Backend_Prompt}
                    onChange={(e) => setField("Backend_Prompt", e.target.value)}
                    placeholder="Paste your exact backend prompt..."
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-3 text-xs leading-relaxed text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Backend_Prompt && (
                    <p className="mt-1 text-xs text-rose-700">
                      {fieldErrors.Backend_Prompt}
                    </p>
                  )}
                </div>
              </div>

              <div className="glass-subwidget flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs text-slate-600">
                <span>
                  Team:{" "}
                  <strong className="font-mono text-slate-900">
                    {form.Team_ID || "—"}
                  </strong>{" "}
                  ({form.Team_Name || "Unnamed"})
                </span>
                <span className="font-mono">
                  Total Estimate: {feTokens + beTokens} tokens
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/50 pt-5">
            <div>
              {step === 2 && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white/65"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back
                </button>
              )}
            </div>

            <div>
              {step === 1 ? (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
                >
                  Continue
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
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
                  Submit Project
                </button>
              )}
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
