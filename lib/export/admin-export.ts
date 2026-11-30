import type { AdminStudentView, MasterDatabase, SubmissionRow } from "@/lib/types";
import { escapeCsvCell } from "@/lib/security/validate";
import { buildXlsxWorkbook, type XlsxCellValue } from "@/lib/export/xlsx";

function resolveFinalScore(row: SubmissionRow): number | "" {
  if (String(row.Faculty_Adjusted_Score ?? "").trim() !== "") {
    const n = Number(row.Faculty_Adjusted_Score);
    return Number.isFinite(n) ? n : "";
  }
  if (String(row.Total_Score ?? "").trim() !== "") {
    const n = Number(row.Total_Score);
    return Number.isFinite(n) ? n : "";
  }
  return "";
}

function buildRankLookup(db: MasterDatabase): Map<string, number> {
  const rankMap = new Map<string, number>();
  for (const row of db.leaderboard) {
    rankMap.set(row.Team_ID, row.Rank);
  }
  return rankMap;
}

function toScoreCell(val: number | "" | undefined): XlsxCellValue {
  if (val === "" || val === undefined) return "";
  return typeof val === "number" && Number.isFinite(val) ? val : "";
}

export function buildAdminExcelWorkbook(
  database: MasterDatabase,
  students: AdminStudentView[]
): Buffer {
  const rankMap = buildRankLookup(database);
  const sortedSubmissions = [...database.submissions].sort((a, b) => {
    const ra = rankMap.get(a.Team_ID) ?? 9999;
    const rb = rankMap.get(b.Team_ID) ?? 9999;
    if (ra !== rb) return ra - rb;
    return (b.Last_Updated || "").localeCompare(a.Last_Updated || "");
  });

  const teamHeaders = [
    "Rank",
    "Team ID",
    "Team Name",
    "Project Title",
    "Student Names",
    "Registered Contact",
    "Status",
    "Final Score",
    "AI Total Score",
    "Admin Adjusted Score",
    "Classification",
    "Deployment (/20)",
    "Frontend (/20)",
    "Backend (/25)",
    "Evidence (/15)",
    "Prompt Eng (/20)",
    "Combined CLEAR (/50)",
    "QA Status",
    "QA Issues",
    "GitHub URL",
    "Live Website URL",
    "AI Engine",
    "Confidence",
    "Version",
    "Last Updated",
    "Problem Statement",
    "Frontend Prompt",
    "Backend Prompt",
  ];

  const teamRows: XlsxCellValue[][] = sortedSubmissions.map((s) => [
    rankMap.get(s.Team_ID) ?? "",
    s.Team_ID,
    s.Team_Name,
    s.Project_Title,
    s.Student_Names,
    s.Owner_Contact || "",
    s.Evaluation_Status || "Pending",
    toScoreCell(resolveFinalScore(s)),
    toScoreCell(s.Total_Score),
    toScoreCell(s.Faculty_Adjusted_Score),
    s.Classification || "",
    toScoreCell(s.Deployment_Score),
    toScoreCell(s.Frontend_Score),
    toScoreCell(s.Backend_Score),
    toScoreCell(s.Evidence_Score),
    toScoreCell(s.Prompt_Engineering_Score),
    toScoreCell(s.Combined_CLEAR),
    s.QA_Status || "",
    s.QA_Issues || "",
    s.GitHub_URL || "",
    s.Live_Website_URL || "",
    s.AI_Engine_Used || "",
    toScoreCell(s.Confidence),
    s.Submission_Version || "1",
    s.Last_Updated || "",
    s.Problem_Statement || "",
    s.Frontend_Prompt || "",
    s.Backend_Prompt || "",
  ]);

  const leaderboardHeaders = [
    "Rank",
    "Team ID",
    "Team Name",
    "Project Title",
    "Final Score",
    "Prompt Eng (/20)",
    "Combined CLEAR (/50)",
    "Classification",
  ];
  const leaderboardRows: XlsxCellValue[][] = database.leaderboard.map((row) => [
    row.Rank,
    row.Team_ID,
    row.Team_Name,
    row.Project_Title,
    row.Final_Score,
    row.Prompt_Engineering_Score,
    row.Combined_CLEAR,
    row.Classification,
  ]);

  const reviewHeaders = [
    "Team ID",
    "AI Total Score",
    "Admin Adjusted Score",
    "Review Status",
    "Review Reason",
    "Evidence Notes",
    "Reviewer",
    "Comments",
    "Updated At",
  ];
  const reviewRows: XlsxCellValue[][] = database.facultyReview.map((r) => [
    r.Team_ID,
    r.AI_Total_Score,
    toScoreCell(r.Faculty_Adjusted_Score),
    r.Review_Status,
    r.Review_Reason,
    r.Evidence_Notes,
    r.Reviewer,
    r.Faculty_Comments,
    r.Updated_At || "",
  ]);

  const studentHeaders = [
    "Student ID",
    "Name",
    "Email",
    "Phone",
    "Email Verified",
    "Has Password",
    "Registered At",
    "Last Login At",
  ];
  const studentRows: XlsxCellValue[][] = students.map((st) => [
    st.id,
    st.name,
    st.email || "",
    st.phone || "",
    st.emailVerified ? "Yes" : "No",
    st.hasPassword ? "Yes" : "No",
    st.createdAt,
    st.lastLoginAt || "",
  ]);

  const auditHeaders = [
    "Timestamp",
    "Role",
    "Actor ID",
    "Action",
    "Target",
    "Outcome",
    "Detail",
  ];
  const auditRows: XlsxCellValue[][] = database.auditLogs.map((a) => [
    a.timestamp,
    a.actorRole,
    a.actorId,
    a.action,
    a.target,
    a.outcome,
    a.detail,
  ]);

  return buildXlsxWorkbook([
    { name: "Teams & Scores", headers: teamHeaders, rows: teamRows },
    { name: "Leaderboard", headers: leaderboardHeaders, rows: leaderboardRows },
    { name: "Admin Review", headers: reviewHeaders, rows: reviewRows },
    { name: "Registered Students", headers: studentHeaders, rows: studentRows },
    { name: "Audit Log", headers: auditHeaders, rows: auditRows },
  ]);
}

export function buildAdminTeamsCsv(database: MasterDatabase): string {
  const rankMap = buildRankLookup(database);
  const headers = [
    "Rank",
    "Team_ID",
    "Team_Name",
    "Project_Title",
    "Student_Names",
    "Owner_Contact",
    "Evaluation_Status",
    "Final_Score",
    "AI_Total_Score",
    "Admin_Adjusted_Score",
    "Classification",
    "Deployment_Score",
    "Frontend_Score",
    "Backend_Score",
    "Evidence_Score",
    "Prompt_Engineering_Score",
    "Combined_CLEAR",
    "QA_Status",
    "QA_Issues",
    "GitHub_URL",
    "Live_Website_URL",
    "AI_Engine_Used",
    "Last_Updated",
  ];

  const sortedSubmissions = [...database.submissions].sort((a, b) => {
    const ra = rankMap.get(a.Team_ID) ?? 9999;
    const rb = rankMap.get(b.Team_ID) ?? 9999;
    if (ra !== rb) return ra - rb;
    return (b.Last_Updated || "").localeCompare(a.Last_Updated || "");
  });

  const lines = [
    headers.join(","),
    ...sortedSubmissions.map((s) =>
      [
        rankMap.get(s.Team_ID) ?? "",
        escapeCsvCell(s.Team_ID),
        escapeCsvCell(s.Team_Name),
        escapeCsvCell(s.Project_Title),
        escapeCsvCell(s.Student_Names),
        escapeCsvCell(s.Owner_Contact || ""),
        escapeCsvCell(s.Evaluation_Status || "Pending"),
        resolveFinalScore(s),
        s.Total_Score,
        s.Faculty_Adjusted_Score,
        escapeCsvCell(s.Classification || ""),
        s.Deployment_Score,
        s.Frontend_Score,
        s.Backend_Score,
        s.Evidence_Score,
        s.Prompt_Engineering_Score,
        s.Combined_CLEAR,
        escapeCsvCell(s.QA_Status || ""),
        escapeCsvCell(s.QA_Issues || ""),
        escapeCsvCell(s.GitHub_URL || ""),
        escapeCsvCell(s.Live_Website_URL || ""),
        escapeCsvCell(s.AI_Engine_Used || ""),
        escapeCsvCell(s.Last_Updated || ""),
      ].join(",")
    ),
  ];

  // UTF-8 BOM ensures Excel renders Unicode team/project names cleanly on double-click
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildAdminBackupJson(params: {
  database: MasterDatabase;
  students: AdminStudentView[];
  storageBackend: string;
}): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      storageBackend: params.storageBackend,
      counts: {
        submissions: params.database.submissions.length,
        leaderboard: params.database.leaderboard.length,
        registeredStudents: params.students.length,
        auditLogs: params.database.auditLogs.length,
      },
      registeredStudents: params.students,
      database: params.database,
    },
    null,
    2
  );
}
