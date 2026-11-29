"use client";

import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";

/**
 * Shared glassmorphic status pill used consistently across Student, Evaluator & Admin portals.
 */
export function StatusPill({ status }: { status: string }) {
  const s = status || "Pending";
  if (s === "Evaluated" || s === "Approved" || s === "PASS") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-3 py-0.5 text-[11px] font-medium text-emerald-800">
        <CheckCircle2 className="h-3 w-3 text-emerald-600" aria-hidden="true" />
        {s}
      </span>
    );
  }
  if (
    s === "Review Required" ||
    s === "Incomplete" ||
    s === "REVIEW_REQUIRED" ||
    s === "MISSING_ITEMS_ALERT" ||
    s === "Pending Review" ||
    s === "Missing Items Alert"
  ) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/12 px-3 py-0.5 text-[11px] font-medium text-amber-800">
        <AlertTriangle className="h-3 w-3 text-amber-600" aria-hidden="true" />
        {s}
      </span>
    );
  }
  if (s === "Failed") {
    return (
      <span className="inline-flex items-center rounded-full border border-rose-500/30 bg-rose-500/12 px-3 py-0.5 text-[11px] font-medium text-rose-800">
        {s}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/12 px-3 py-0.5 text-[11px] font-medium text-sky-800">
      <Clock className="h-3 w-3 text-sky-600" aria-hidden="true" />
      {s}
    </span>
  );
}
