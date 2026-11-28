import { NextResponse } from "next/server";
import { writeConfig } from "@/lib/storage";
import type { RuntimeConfig } from "@/lib/types";

export async function POST(req: Request) {
  let body: Partial<RuntimeConfig>;
  try {
    body = (await req.json()) as Partial<RuntimeConfig>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const config = await writeConfig(body);
  return NextResponse.json({ ok: true, config });
}
