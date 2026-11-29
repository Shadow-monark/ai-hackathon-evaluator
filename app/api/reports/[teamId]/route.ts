import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/security/auth";
import { isValidTeamId } from "@/lib/security/validate";
import { readDatabase } from "@/lib/storage";

export async function GET(
  req: Request,
  context: { params: Promise<{ teamId: string }> }
) {
  const { teamId: rawId } = await context.params;
  const teamId = decodeURIComponent(rawId);
  if (!isValidTeamId(teamId)) {
    return NextResponse.json(
      { ok: false, error: "Invalid team ID" },
      { status: 400 }
    );
  }

  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required to view report" },
      { status: 401 }
    );
  }

  const db = await readDatabase();
  const sub = db.submissions.find((s) => s.Team_ID === teamId);
  const allowed =
    session.role === "admin" ||
    (session.role === "student" &&
      Boolean(sub?.Owner_Contact) &&
      sub?.Owner_Contact === (session.verifiedContact || session.sub)) ||
    (session.role === "evaluator" &&
      db.assignments.some(
        (a) => a.teamId === teamId && a.evaluatorId === session.sub
      ));

  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "Forbidden: you are not authorized for this report" },
      { status: 403 }
    );
  }

  const report = db.reports[teamId];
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
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  }

  return NextResponse.json({ ok: true, report });
}
