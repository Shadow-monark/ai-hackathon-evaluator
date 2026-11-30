import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  buildAdminBackupJson,
  buildAdminExcelWorkbook,
  buildAdminTeamsCsv,
} from "@/lib/export/admin-export";
import { buildXlsxWorkbook } from "@/lib/export/xlsx";
import { createEmptyDatabase } from "@/lib/storage";
import type { AdminStudentView, MasterDatabase } from "@/lib/types";

function extractZipEntries(zipBuf: Buffer): Record<string, string> {
  const entries: Record<string, string> = {};
  let offset = 0;

  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;

    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);

    const nameStart = offset + 30;
    const name = zipBuf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const dataStart = nameStart + nameLen + extraLen;
    const rawData = zipBuf.subarray(dataStart, dataStart + compSize);

    const inflated =
      method === 8 ? zlib.inflateRawSync(rawData) : rawData;
    entries[name] = inflated.toString("utf8");
    offset = dataStart + compSize;
  }

  return entries;
}

describe("Admin Excel (.xlsx), CSV & JSON Exports", () => {
  it("builds a valid multi-sheet OOXML .xlsx zip with formula neutralization and numeric scores", () => {
    const buf = buildXlsxWorkbook([
      {
        name: "Teams & Scores [Live]*",
        headers: ["Team Name", "Score", "Notes"],
        rows: [
          ["Alpha Squad", 88.5, "=HYPERLINK(\"http://evil.example\")"],
          ["Beta <Dev> & Co", 92, "+SUM(A1:A2)"],
        ],
      },
      {
        name: "Teams & Scores [Live]*",
        headers: ["Col1"],
        rows: [["Row1"]],
      },
    ]);

    // Standard PKZIP local file header magic bytes
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);

    const files = extractZipEntries(buf);
    expect(Object.keys(files)).toContain("[Content_Types].xml");
    expect(Object.keys(files)).toContain("_rels/.rels");
    expect(Object.keys(files)).toContain("xl/workbook.xml");
    expect(Object.keys(files)).toContain("xl/styles.xml");
    expect(Object.keys(files)).toContain("xl/worksheets/sheet1.xml");
    expect(Object.keys(files)).toContain("xl/worksheets/sheet2.xml");

    // Duplicate/invalid sheet names are sanitized and deduplicated cleanly
    expect(files["xl/workbook.xml"]).toContain('name="Teams &amp; Scores Live"');
    expect(files["xl/workbook.xml"]).toContain('name="Teams &amp; Scores Live (2)"');

    // Numeric score preserved as Excel numeric cell, formulas neutralized, XML escaped
    const sheet1 = files["xl/worksheets/sheet1.xml"];
    expect(sheet1).toContain('<c r="B2" t="n"><v>88.5</v></c>');
    expect(sheet1).toContain("&apos;=HYPERLINK(&quot;http://evil.example&quot;)");
    expect(sheet1).toContain("&apos;+SUM(A1:A2)");
    expect(sheet1).toContain("Beta &lt;Dev&gt; &amp; Co");
  });

  it("exports all team names, statuses, scores, and registered students into Excel, CSV, and JSON", () => {
    const db: MasterDatabase = createEmptyDatabase();
    db.submissions.push({
      Team_ID: "TEAM_01",
      Team_Name: "Code Ninjas",
      Project_Title: "Smart Campus",
      Student_Names: "Riya, Kabir",
      Problem_Statement: "Campus energy optimization",
      GitHub_URL: "https://github.com/example/smart-campus",
      Live_Website_URL: "https://smart-campus.example.com",
      Frontend_Prompt: "Build frosted glass dashboard",
      Backend_Prompt: "Build telemetry API",
      Submission_Version: "1",
      Submission_ID: "TEAM_01_v1",
      Owner_Contact: "riya@gmail.com",
      Evaluation_Status: "Evaluated",
      Processing_Attempts: 1,
      QA_Status: "PASS",
      QA_Issues: "",
      Last_Updated: "2026-11-30T10:00:00.000Z",
      Deployment_Score: 18,
      Frontend_Score: 17,
      Backend_Score: 22,
      Evidence_Score: 13,
      Prompt_Engineering_Score: 16,
      Total_Score: 86,
      Combined_CLEAR: 42,
      Classification: "Winner Tier",
      Confidence: 0.91,
      Frontend_CLEAR_JSON: "",
      Backend_CLEAR_JSON: "",
      Google_Docs_URL: "",
      PDF_Report_URL: "",
      Faculty_Adjusted_Score: 90,
      AI_Engine_Used: "live-gemini",
    });
    db.leaderboard.push({
      Rank: 1,
      Team_ID: "TEAM_01",
      Team_Name: "Code Ninjas",
      Project_Title: "Smart Campus",
      Final_Score: 90,
      Prompt_Engineering_Score: 16,
      Combined_CLEAR: 42,
      Classification: "Winner Tier",
    });

    const students: AdminStudentView[] = [
      {
        id: "stu:riya@gmail.com",
        name: "Riya Sharma",
        email: "riya@gmail.com",
        phone: "",
        emailVerified: true,
        hasPassword: true,
        createdAt: "2026-11-30T09:00:00.000Z",
        updatedAt: "2026-11-30T09:00:00.000Z",
        lastLoginAt: "2026-11-30T09:30:00.000Z",
      },
    ];

    const xlsx = buildAdminExcelWorkbook(db, students);
    const entries = extractZipEntries(xlsx);
    expect(entries["xl/workbook.xml"]).toContain('name="Teams &amp; Scores"');
    expect(entries["xl/workbook.xml"]).toContain('name="Registered Students"');
    expect(entries["xl/worksheets/sheet1.xml"]).toContain("Code Ninjas");
    expect(entries["xl/worksheets/sheet1.xml"]).toContain("Evaluated");
    expect(entries["xl/worksheets/sheet1.xml"]).toContain("<v>90</v>");
    expect(entries["xl/worksheets/sheet4.xml"]).toContain("riya@gmail.com");

    const csv = buildAdminTeamsCsv(db);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Team_Name");
    expect(csv).toContain("Evaluation_Status");
    expect(csv).toContain("Final_Score");
    expect(csv).toContain('"Code Ninjas"');
    expect(csv).toContain('"Evaluated"');
    expect(csv).toContain(",90,86,90,");

    const jsonText = buildAdminBackupJson({
      database: db,
      students,
      storageBackend: "upstash-redis",
    });
    const parsed = JSON.parse(jsonText) as {
      storageBackend: string;
      counts: { submissions: number; registeredStudents: number };
      registeredStudents: AdminStudentView[];
    };
    expect(parsed.storageBackend).toBe("upstash-redis");
    expect(parsed.counts.submissions).toBe(1);
    expect(parsed.counts.registeredStudents).toBe(1);
    expect(parsed.registeredStudents[0].email).toBe("riya@gmail.com");
  });
});
