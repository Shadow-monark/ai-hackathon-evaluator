import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/auth";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const which =
    url.searchParams.get("file") === "webhook"
      ? "student-submission-webhook.json"
      : "ai-hackathon-evaluator.fixed.json";

  const filePath = path.join(process.cwd(), "workflow", which);
  try {
    const content = await fs.readFile(filePath, "utf8");
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${which}"`,
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Workflow JSON not found" },
      { status: 404 }
    );
  }
}
