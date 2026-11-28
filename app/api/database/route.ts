import { NextResponse } from "next/server";
import {
  readConfig,
  readDatabase,
  resetDemoDatabase,
  toPublicConfigStatus,
} from "@/lib/storage";

export async function GET() {
  const [database, cfg] = await Promise.all([readDatabase(), readConfig()]);
  return NextResponse.json({
    ok: true,
    database,
    config: toPublicConfigStatus(cfg),
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action === "reset-demo") {
    const database = await resetDemoDatabase();
    const cfg = await readConfig();
    return NextResponse.json({
      ok: true,
      database,
      config: toPublicConfigStatus(cfg),
    });
  }
  return NextResponse.json(
    { ok: false, error: "Unsupported action" },
    { status: 400 }
  );
}
