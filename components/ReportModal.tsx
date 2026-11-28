"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, FileText, Loader2, Printer, X } from "lucide-react";
import type { StoredReport } from "@/lib/types";

interface ReportModalProps {
  teamId: string | null;
  onClose: () => void;
}

export function ReportModal({ teamId, onClose }: ReportModalProps) {
  if (!teamId) return null;
  return <ReportModalContent key={teamId} teamId={teamId} onClose={onClose} />;
}

function ReportModalContent({
  teamId,
  onClose,
}: {
  teamId: string;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [report, setReport] = useState<StoredReport | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/reports/${encodeURIComponent(teamId)}`)
      .then(async (res) => {
        const data = (await res.json()) as {
          ok?: boolean;
          report?: StoredReport;
          error?: string;
        };
        if (!res.ok || !data.report) {
          throw new Error(data.error || "Report not available yet");
        }
        if (!cancelled) setReport(data.report);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load report");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <div className="glass-widget flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/60 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/12 text-indigo-700">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="report-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                {report?.reportTitle || `Evaluation Report — ${teamId}`}
              </h2>
              {report && (
                <p className="text-xs text-slate-600">
                  Generated {new Date(report.generatedAt).toLocaleString()} ·{" "}
                  <span className="font-mono text-indigo-700">{report.engineMode}</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {report && (
              <>
                <a
                  href={`/api/reports/${encodeURIComponent(teamId)}?format=html`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/75 bg-white/70 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Open HTML
                </a>
                <button
                  type="button"
                  onClick={() => {
                    const win = window.open(
                      `/api/reports/${encodeURIComponent(teamId)}?format=html`,
                      "_blank"
                    );
                    if (win) {
                      win.addEventListener("load", () => win.print());
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Print / PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([report.html], { type: "text/html" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${report.reportTitle}.html`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/75 bg-white/70 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  HTML
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report modal"
              className="cursor-pointer rounded-full bg-white/70 p-2 text-slate-600 transition hover:bg-white hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600" aria-hidden="true" />
              Loading evaluation report...
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-amber-400/40 bg-amber-50/80 p-4 text-sm text-amber-900"
            >
              {error}
            </div>
          )}
          {report && !loading && (
            <pre className="whitespace-pre-wrap rounded-2xl border border-white/75 bg-white/75 p-5 font-mono text-xs leading-relaxed text-slate-800">
              {report.reportText}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
