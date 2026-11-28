"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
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
  SubmissionInput,
  SubmissionRow,
} from "@/lib/types";
import { estimateTokens, validateSubmission } from "@/lib/evaluator/validation";

interface StudentPortalProps {
  mode: "submit" | "track";
  submissions: SubmissionRow[];
  onSwitchMode: (mode: "submit" | "track") => void;
  onSubmitted: () => Promise<void>;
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
  key: keyof SubmissionInput;
  label: string;
  id: string;
  step: 1 | 2;
}> = [
  { key: "Team_ID", label: "Team ID", id: "field-team-id", step: 1 },
  { key: "Team_Name", label: "Team Name", id: "field-team-name", step: 1 },
  {
    key: "Project_Title",
    label: "Project Title",
    id: "field-project-title",
    step: 1,
  },
  {
    key: "Student_Names",
    label: "Student Names",
    id: "field-student-names",
    step: 1,
  },
  {
    key: "Problem_Statement",
    label: "Problem Statement",
    id: "field-problem-statement",
    step: 1,
  },
  {
    key: "GitHub_URL",
    label: "GitHub Repository URL",
    id: "field-github-url",
    step: 2,
  },
  {
    key: "Live_Website_URL",
    label: "Live Website URL",
    id: "field-live-url",
    step: 2,
  },
  {
    key: "Frontend_Prompt",
    label: "Frontend Prompt",
    id: "field-fe-prompt",
    step: 2,
  },
  {
    key: "Backend_Prompt",
    label: "Backend Prompt",
    id: "field-be-prompt",
    step: 2,
  },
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
  submissions,
  onSwitchMode,
  onSubmitted,
  onOpenReport,
}: StudentPortalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState<SubmissionInput>(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorSummary, setErrorSummary] = useState<
    Array<{ id: string; message: string; step: 1 | 2 }>
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitBanner, setSubmitBanner] = useState<string>("");
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    submissions[0]?.Team_ID ?? ""
  );
  const [lookupQuery, setLookupQuery] = useState<string>("");
  const errorBoxRef = useRef<HTMLDivElement | null>(null);

  const feTokens = useMemo(
    () => estimateTokens(form.Frontend_Prompt),
    [form.Frontend_Prompt]
  );
  const beTokens = useMemo(
    () => estimateTokens(form.Backend_Prompt),
    [form.Backend_Prompt]
  );

  const selectedSubmission = useMemo(() => {
    const q = lookupQuery.trim().toLowerCase();
    if (q) {
      return (
        submissions.find(
          (s) =>
            s.Team_ID.toLowerCase() === q ||
            s.Team_Name.toLowerCase().includes(q)
        ) ?? null
      );
    }
    return (
      submissions.find((s) => s.Team_ID === selectedTeamId) ??
      submissions[0] ??
      null
    );
  }, [lookupQuery, selectedTeamId, submissions]);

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

  function fillValidSample() {
    const nextNum = submissions.length + 101;
    setForm({
      Team_ID: `TEAM-${nextNum}`,
      Team_Name: "Apex Innovators",
      Project_Title: "MentorSync Live",
      Student_Names: "Ishaan Verma, Meera Nair",
      Problem_Statement:
        "Hackathon teams lack automated code and deployment verification before final jury demos.",
      GitHub_URL: "https://github.com/octocat/Hello-World",
      Live_Website_URL: "https://example.com",
      Frontend_Prompt:
        "Build a serene frosted-glass Student and Admin dashboard with accessible error summaries, live token counters, scorecards, and printable PDF reports.",
      Backend_Prompt:
        "Design REST APIs in TypeScript with strict 9-field validation, GitHub tree inspection, live HTTP audit, CLEAR scoring, and leaderboard aggregation.",
      Submission_Version: "1",
    });
    setFieldErrors({});
    setErrorSummary([]);
    setSubmitBanner("");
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

  async function handleSubmit(e: React.FormEvent, allowIncomplete = false) {
    e.preventDefault();
    setSubmitBanner("");

    if (!allowIncomplete) {
      const check = validateSubmission(form, false);
      if (check.validation_status === "INCOMPLETE") {
        const nextFieldErrors: Record<string, string> = {};
        const summary: Array<{ id: string; message: string; step: 1 | 2 }> = [];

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

        setFieldErrors(nextFieldErrors);
        setErrorSummary(summary);
        if (summary.length > 0) {
          setStep(summary[0].step);
        }
        requestAnimationFrame(() => errorBoxRef.current?.focus());
        return;
      }
    } else if (!form.Team_ID.trim()) {
      setStep(1);
      setFieldErrors({ Team_ID: "Team_ID is required for incomplete test" });
      setErrorSummary([
        { id: "field-team-id", message: "Team_ID is required", step: 1 },
      ]);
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
        body: JSON.stringify({ ...form, allowIncomplete }),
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
      setSelectedTeamId(data.submission.Team_ID);
      setLookupQuery("");
      setSubmitBanner(
        `Queued ${data.submission.Submission_ID} for evaluation.${
          data.n8nForwarded ? " Forwarded to n8n webhook." : ""
        }`
      );
      await onSubmitted();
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

  const feClear = selectedSubmission
    ? parseClearSafe(selectedSubmission.Frontend_CLEAR_JSON)
    : null;
  const beClear = selectedSubmission
    ? parseClearSafe(selectedSubmission.Backend_CLEAR_JSON)
    : null;

  if (mode === "track") {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <section className="glass-widget rounded-[28px] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">
                Track Evaluation Status
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Inspect live GitHub + deployment scores, CLEAR ratings, and reports.
              </p>
            </div>
            <div className="flex w-full flex-wrap gap-2.5 sm:w-auto">
              <div className="relative flex-1 sm:w-52">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search Team ID or Name"
                  value={lookupQuery}
                  onChange={(e) => setLookupQuery(e.target.value)}
                  placeholder="Find TEAM-101..."
                  className="glass-input w-full rounded-full py-2 pl-9 pr-4 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                />
              </div>
              <select
                aria-label="Select submitted team"
                value={selectedSubmission?.Team_ID ?? ""}
                onChange={(e) => {
                  setLookupQuery("");
                  setSelectedTeamId(e.target.value);
                }}
                className="glass-input cursor-pointer rounded-full px-4 py-2 font-mono text-xs text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {submissions.map((s) => (
                  <option key={s.Team_ID} value={s.Team_ID}>
                    {s.Team_ID} · {s.Team_Name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {!selectedSubmission ? (
          <div className="glass-widget rounded-[28px] p-12 text-center text-sm text-slate-600">
            No matching submission found.
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-12">
            <section className="glass-widget flex flex-col justify-between rounded-[28px] p-6 md:col-span-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-full bg-indigo-500/12 px-3 py-1 font-mono text-xs font-medium text-indigo-800">
                    {selectedSubmission.Submission_ID}
                  </span>
                  <StatusPill status={selectedSubmission.Evaluation_Status} />
                </div>

                <h3 className="mt-4 text-2xl font-bold text-slate-900">
                  {selectedSubmission.Project_Title || "Untitled Project"}
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  {selectedSubmission.Team_Name} ·{" "}
                  {selectedSubmission.Student_Names || "No members listed"}
                </p>

                <div className="mt-5 flex flex-wrap gap-2">
                  {selectedSubmission.GitHub_URL && (
                    <a
                      href={selectedSubmission.GitHub_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-subwidget inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white/60 hover:text-indigo-700"
                    >
                      <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                      GitHub Repo
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                  {selectedSubmission.Live_Website_URL && (
                    <a
                      href={selectedSubmission.Live_Website_URL}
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
              </div>

              <div className="glass-subwidget mt-6 space-y-3 rounded-[22px] p-5">
                {selectedSubmission.Total_Score !== "" ? (
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Final Evaluation Score
                      </p>
                      <p className="mt-1 font-display text-4xl font-bold text-slate-900">
                        {selectedSubmission.Faculty_Adjusted_Score !== ""
                          ? selectedSubmission.Faculty_Adjusted_Score
                          : selectedSubmission.Total_Score}
                        <span className="text-base font-medium text-slate-500">
                          /100
                        </span>
                      </p>
                      {selectedSubmission.Faculty_Adjusted_Score !== "" && (
                        <p className="mt-1 text-xs text-indigo-700">
                          Faculty adjusted (AI: {selectedSubmission.Total_Score})
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <span className="inline-block rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-800">
                        {selectedSubmission.Classification}
                      </span>
                      <p className="mt-1.5 font-mono text-xs text-slate-500">
                        Conf: {selectedSubmission.Confidence}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-600">
                    Waiting in queue. Run the evaluator batch from{" "}
                    <a
                      href="/admin"
                      className="font-semibold text-indigo-700 underline underline-offset-2"
                    >
                      Admin Studio
                    </a>{" "}
                    to score this team.
                  </p>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  {selectedSubmission.PDF_Report_URL && (
                    <button
                      type="button"
                      onClick={() => onOpenReport(selectedSubmission.Team_ID)}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      Open Official Report & PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleEditExisting(selectedSubmission)}
                    className="glass-pill inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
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
                  Score Breakdown
                </h3>
                <p className="text-xs text-slate-500">
                  Scored directly from GitHub code, Live Site audit, and CLEAR prompt quality.
                </p>
              </div>

              {selectedSubmission.QA_Issues && (
                <div
                  role="alert"
                  className="rounded-2xl border border-amber-400/40 bg-amber-50/85 p-3.5 text-xs text-amber-900"
                >
                  <p className="font-semibold">Validation / QA Notice</p>
                  <p className="mt-1 font-mono">{selectedSubmission.QA_Issues}</p>
                </div>
              )}

              {selectedSubmission.Total_Score !== "" ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      [
                        "Deployment",
                        Number(selectedSubmission.Deployment_Score || 0),
                        20,
                        "bg-gradient-to-r from-sky-500 to-cyan-400",
                      ],
                      [
                        "Frontend UI",
                        Number(selectedSubmission.Frontend_Score || 0),
                        20,
                        "bg-gradient-to-r from-indigo-500 to-violet-400",
                      ],
                      [
                        "Backend Logic",
                        Number(selectedSubmission.Backend_Score || 0),
                        25,
                        "bg-gradient-to-r from-emerald-500 to-teal-400",
                      ],
                      [
                        "Code & Live Evidence",
                        Number(selectedSubmission.Evidence_Score || 0),
                        15,
                        "bg-gradient-to-r from-violet-500 to-fuchsia-400",
                      ],
                      [
                        "Prompt Eng",
                        Number(selectedSubmission.Prompt_Engineering_Score || 0),
                        20,
                        "bg-gradient-to-r from-cyan-500 to-sky-400",
                      ],
                    ].map(([label, score, max, barColor]) => {
                      const pct = Math.min(
                        100,
                        Math.round((Number(score) / Number(max)) * 100)
                      );
                      return (
                        <div
                          key={String(label)}
                          className="glass-subwidget rounded-2xl p-3.5 transition duration-200 hover:bg-white/35"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700">
                              {label}
                            </span>
                            <span className="font-mono font-semibold text-slate-900">
                              {score}/{max}
                            </span>
                          </div>
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/40">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {(feClear || beClear) && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {feClear && (
                        <div className="glass-subwidget rounded-2xl p-4">
                          <p className="text-xs font-semibold text-indigo-800">
                            Frontend CLEAR · {feClear.total}/25
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px] text-slate-700">
                            {(["C", "L", "E", "A", "R"] as const).map((k) => (
                              <span
                                key={k}
                                className="rounded-full bg-white/75 px-2.5 py-0.5"
                              >
                                {k}:{feClear[k].score}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {beClear && (
                        <div className="glass-subwidget rounded-2xl p-4">
                          <p className="text-xs font-semibold text-emerald-800">
                            Backend CLEAR · {beClear.total}/25
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px] text-slate-700">
                            {(["C", "L", "E", "A", "R"] as const).map((k) => (
                              <span
                                key={k}
                                className="rounded-full bg-white/75 px-2.5 py-0.5"
                              >
                                {k}:{beClear[k].score}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="glass-subwidget rounded-2xl p-8 text-center text-sm text-slate-600">
                  Detailed rubric scores will appear here once evaluated.
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <section
        aria-labelledby="student-form-heading"
        className="glass-widget rounded-[32px] p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="student-form-heading" className="text-2xl font-bold text-slate-900">
              Submit Your Hackathon Project
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Just 2 clean steps — no screenshots needed. We verify your GitHub repo and live URL directly.
            </p>
          </div>
          <button
            type="button"
            onClick={fillValidSample}
            className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-white/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Fill Sample
          </button>
        </div>

        {/* 2-Step Pill Switcher */}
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
            className="mt-5 rounded-2xl border border-rose-400/50 bg-rose-50/85 p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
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
                    className="cursor-pointer text-left underline underline-offset-2 hover:text-rose-950"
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

        <form onSubmit={(e) => handleSubmit(e, false)} className="mt-6 space-y-5">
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
                    placeholder="TEAM-105"
                    aria-invalid={Boolean(fieldErrors.Team_ID)}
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
                    placeholder="Nova Builders"
                    aria-invalid={Boolean(fieldErrors.Team_Name)}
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
                    placeholder="Smart Exam Proctor"
                    aria-invalid={Boolean(fieldErrors.Project_Title)}
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Project_Title && (
                    <p className="mt-1 text-xs text-rose-700">
                      {fieldErrors.Project_Title}
                    </p>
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
                    placeholder="Aarav, Diya, Kabir"
                    aria-invalid={Boolean(fieldErrors.Student_Names)}
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.Student_Names && (
                    <p className="mt-1 text-xs text-rose-700">
                      {fieldErrors.Student_Names}
                    </p>
                  )}
                </div>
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
                  aria-invalid={Boolean(fieldErrors.Problem_Statement)}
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
                    aria-invalid={Boolean(fieldErrors.GitHub_URL)}
                    className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  />
                  {fieldErrors.GitHub_URL && (
                    <p className="mt-1 text-xs text-rose-700">
                      {fieldErrors.GitHub_URL}
                    </p>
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
                    placeholder="https://your-app.vercel.app"
                    aria-invalid={Boolean(fieldErrors.Live_Website_URL)}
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
                    aria-invalid={Boolean(fieldErrors.Frontend_Prompt)}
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
                    aria-invalid={Boolean(fieldErrors.Backend_Prompt)}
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
                  className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {step === 1 ? (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  Continue
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={(e) => handleSubmit(e, true)}
                    className="glass-pill cursor-pointer rounded-full px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-white/65 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    Queue Incomplete Test
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-indigo-600 px-6 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="h-4 w-4" aria-hidden="true" />
                    )}
                    Submit Project
                  </button>
                </>
              )}
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
