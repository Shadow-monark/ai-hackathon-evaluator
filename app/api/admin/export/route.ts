import { NextResponse } from "next/server";
import { getStorageBackendMode } from "@/lib/atomic-fs";
import {
  buildAdminBackupJson,
  buildAdminExcelWorkbook,
  buildAdminTeamsCsv,
} from "@/lib/export/admin-export";
import {
  listRegisteredStudentsForAdmin,
  requireApiAuth,
} from "@/lib/security/auth";
import { readDatabase, recordAuditEvent } from "@/lib/storage";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const rawFormat = (url.searchParams.get("format") || "xlsx").toLowerCase();
  const format =
    rawFormat === "csv" || rawFormat === "json" ? rawFormat : "xlsx";

  const [database, students] = await Promise.all([
    readDatabase(),
    listRegisteredStudentsForAdmin(),
  ]);

  const dateStamp = new Date().toISOString().slice(0, 10);

  await recordAuditEvent({
    actorRole: "admin",
    actorId: auth.session.sub,
    action: "ADMIN_DATA_EXPORTED",
    target: format.toUpperCase(),
    outcome: "success",
    detail: `Exported ${database.submissions.length} teams & ${students.length} students as ${format.toUpperCase()}`,
  });

  if (format === "csv") {
    const csv = buildAdminTeamsCsv(database);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="hackeval-teams-${dateStamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (format === "json") {
    const json = buildAdminBackupJson({
      database,
      students,
      storageBackend: getStorageBackendMode(),
    });
    return new NextResponse(json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="hackeval-backup-${dateStamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const xlsxBuffer = buildAdminExcelWorkbook(database, students);
  return new NextResponse(new Uint8Array(xlsxBuffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="hackeval-hackathon-data-${dateStamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
