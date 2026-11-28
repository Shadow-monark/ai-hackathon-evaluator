"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { ArrowRight, Compass, GraduationCap, Send, ShieldCheck } from "lucide-react";
import type { MasterDatabase, PublicConfigStatus } from "@/lib/types";
import { StudentPortal } from "@/components/StudentPortal";
import { ReportModal } from "@/components/ReportModal";

export function StudentShell({
  initialDatabase,
  initialConfig,
}: {
  initialDatabase: MasterDatabase;
  initialConfig: PublicConfigStatus;
}) {
  const [mode, setMode] = useState<"submit" | "track">("submit");
  const [database, setDatabase] = useState<MasterDatabase>(initialDatabase);
  const [reportTeamId, setReportTeamId] = useState<string | null>(null);

  const reloadDatabase = useCallback(async () => {
    const res = await fetch("/api/database", { cache: "no-store" });
    const data = (await res.json()) as {
      ok?: boolean;
      database?: MasterDatabase;
    };
    if (res.ok && data.database) {
      setDatabase(data.database);
    }
  }, []);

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
              <p className="text-[11px] text-slate-500">Student Portal</p>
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
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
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
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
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
              {initialConfig.hasGeminiKey ? "Live Gemini" : "Built-in Rubric"}
            </span>
            <Link
              href="/admin"
              className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              Admin Studio
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl pb-12">
        <StudentPortal
          mode={mode}
          submissions={database.submissions}
          onSwitchMode={setMode}
          onSubmitted={reloadDatabase}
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
