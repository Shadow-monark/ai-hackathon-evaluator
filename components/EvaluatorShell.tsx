"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ClipboardCheck,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import type { EvaluatorWorkspacePayload } from "@/lib/types";
import { EvaluatorPortal } from "@/components/EvaluatorPortal";
import { ReportModal } from "@/components/ReportModal";

export function EvaluatorShell({
  initialWorkspace,
}: {
  initialWorkspace: EvaluatorWorkspacePayload | null;
}) {
  const [workspace, setWorkspace] = useState<EvaluatorWorkspacePayload | null>(
    initialWorkspace
  );
  const [identifier, setIdentifier] = useState("");
  const [passcode, setPasscode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reportTeamId, setReportTeamId] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const loginRes = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "evaluator",
          identifier: identifier.trim(),
          password: passcode,
        }),
      });
      const loginData = (await loginRes.json()) as {
        ok?: boolean;
        error?: string;
      };
      if (!loginRes.ok || !loginData.ok) {
        throw new Error(loginData.error || "Sign in failed");
      }

      const wsRes = await fetch("/api/evaluator/workspace", {
        cache: "no-store",
      });
      const wsData = (await wsRes.json()) as {
        ok?: boolean;
        workspace?: EvaluatorWorkspacePayload;
        error?: string;
      };
      if (!wsRes.ok || !wsData.workspace) {
        throw new Error(wsData.error || "Failed to load evaluator workspace");
      }
      setWorkspace(wsData.workspace);
      setPasscode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication error");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setWorkspace(null);
    setIdentifier("");
    setPasscode("");
  }

  if (!workspace) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <div className="glass-widget w-full max-w-md rounded-[32px] p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Teacher Evaluator Desk
              </h1>
              <p className="text-xs text-slate-600">
                Sign in to inspect & score your assigned hackathon teams.
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-2xl border border-rose-400/50 bg-rose-50/85 px-4 py-3 text-xs text-rose-900"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="ev-login-id"
                className="block text-xs font-semibold text-slate-700"
              >
                Evaluator ID or Email
              </label>
              <input
                id="ev-login-id"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="EV-101 or teacher@college.edu"
                className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="ev-login-pass"
                className="block text-xs font-semibold text-slate-700"
              >
                Passcode
              </label>
              <input
                id="ev-login-pass"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Issued by Admin Studio"
                className="glass-input mt-1.5 w-full rounded-2xl px-4 py-2.5 font-mono text-xs text-slate-900 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              )}
              Sign In as Evaluator
            </button>
          </form>

          <div className="mt-6 flex items-center justify-between border-t border-white/60 pt-4 text-xs">
            <Link href="/" className="font-medium text-indigo-700 hover:underline">
              ← Student Portal
            </Link>
            <Link href="/admin" className="font-medium text-slate-700 hover:underline">
              Admin Studio →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const completedCount = workspace.assignments.filter(
    (a) => a.status === "Evaluated"
  ).length;

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6">
      <header className="mx-auto mb-8 max-w-6xl">
        <div className="glass-widget flex flex-wrap items-center justify-between gap-3 rounded-[28px] px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900">
                {workspace.evaluator.name}
              </h1>
              <p className="text-[11px] text-slate-600">
                {workspace.evaluator.id} · {workspace.evaluator.department} ·{" "}
                <strong>
                  {completedCount}/{workspace.assignments.length}
                </strong>{" "}
                Completed
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white/65"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              Student Portal
            </Link>
            <Link
              href="/admin"
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white/65"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              Admin Studio
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-white/75"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl pb-12">
        <EvaluatorPortal
          workspace={workspace}
          onWorkspaceUpdated={setWorkspace}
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
