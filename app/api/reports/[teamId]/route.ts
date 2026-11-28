import { NextResponse } from "next/server";
import { readDatabase } from "@/lib/storage";

export async function GET(
  req: Request,
  context: { params: Promise<{ teamId: string }> }
) {
  const { teamId } = await context.params;
  const db = await readDatabase();
  const report = db.reports[decodeURIComponent(teamId)];
  if (!report) {
    return NextResponse.json(
      { ok: false, error: `No generated report found for ${teamId}` },
      { status: 404 }
    );
  }

  const url = new URL(req.url);
  if (url.searchParams.get("format") === "html") {
    return new NextResponse(report.html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
      },
    });
  }

  return NextResponse.json({ ok: true, report });
}
