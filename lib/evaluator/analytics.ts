import type { AnalyticsRow, LeaderboardRow, SubmissionRow } from "@/lib/types";

function num(value: unknown): number {
  if (
    value !== null &&
    value !== undefined &&
    String(value).trim() !== "" &&
    Number.isFinite(Number(value))
  ) {
    return Number(value);
  }
  return 0;
}

function avg(arr: number[]): number {
  if (!arr.length) return 0;
  return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2));
}

function median(sorted: number[]): number {
  if (!sorted.length) return 0;
  const m = Math.floor(sorted.length / 2);
  if (sorted.length % 2 !== 0) {
    return Number(sorted[m].toFixed(2));
  }
  return Number(((sorted[m - 1] + sorted[m]) / 2).toFixed(2));
}

export function effectiveScore(row: SubmissionRow): number {
  return String(row.Faculty_Adjusted_Score ?? "").trim() !== ""
    ? num(row.Faculty_Adjusted_Score)
    : num(row.Total_Score);
}

/**
 * Exact TypeScript port of n8n node "25 - Compute Analytics & Sort Leaderboard"
 */
export function computeAnalyticsAndLeaderboard(submissions: SubmissionRow[]): {
  analytics: AnalyticsRow;
  leaderboard: LeaderboardRow[];
} {
  const rows = submissions.filter((r) => String(r.Team_ID || "").trim() !== "");
  const statusOf = (r: SubmissionRow) => String(r.Evaluation_Status || "").trim();

  const evaluated = rows.filter((r) =>
    ["Evaluated", "Approved"].includes(statusOf(r))
  );
  const pending = rows.filter((r) =>
    ["", "Pending", "Retry Pending", "Processing"].includes(statusOf(r))
  );
  const reviewReq = rows.filter((r) =>
    ["Review Required", "Incomplete"].includes(statusOf(r))
  );
  const failed = rows.filter((r) => statusOf(r) === "Failed");

  const scores = evaluated.map(effectiveScore).sort((a, b) => a - b);
  const deployPassed = evaluated.filter(
    (r) => num(r.Deployment_Score) >= 10
  ).length;
  const deployPassRate = evaluated.length
    ? Number(((deployPassed / evaluated.length) * 100).toFixed(2))
    : 0;

  const leaderboard: LeaderboardRow[] = [...evaluated]
    .sort(
      (a, b) =>
        effectiveScore(b) - effectiveScore(a) ||
        num(b.Prompt_Engineering_Score) - num(a.Prompt_Engineering_Score) ||
        num(b.Combined_CLEAR) - num(a.Combined_CLEAR)
    )
    .map((r, index) => ({
      Rank: index + 1,
      Team_ID: r.Team_ID,
      Team_Name: r.Team_Name,
      Project_Title: r.Project_Title,
      Final_Score: effectiveScore(r),
      Prompt_Engineering_Score: num(r.Prompt_Engineering_Score),
      Combined_CLEAR: num(r.Combined_CLEAR),
      Classification: r.Classification,
    }));

  const analytics: AnalyticsRow = {
    Last_Updated: new Date().toISOString(),
    Total_Submitted: rows.length,
    Total_Evaluated: evaluated.length,
    Total_Pending: pending.length,
    Total_Review_Required: reviewReq.length,
    Total_Failed: failed.length,
    Avg_Total_Score: avg(scores),
    Median_Total_Score: median(scores),
    Highest_Score: scores.length ? scores[scores.length - 1] : 0,
    Lowest_Score: scores.length ? scores[0] : 0,
    Avg_Frontend_Score: avg(evaluated.map((r) => num(r.Frontend_Score))),
    Avg_Backend_Score: avg(evaluated.map((r) => num(r.Backend_Score))),
    Avg_Combined_CLEAR: avg(evaluated.map((r) => num(r.Combined_CLEAR))),
    Deployment_Pass_Rate_Pct: deployPassRate,
  };

  return { analytics, leaderboard };
}
