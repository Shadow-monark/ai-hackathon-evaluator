import { NextResponse } from "next/server";
import { testAllConnections } from "@/lib/evaluator/connections";
import { requireApiAuth } from "@/lib/security/auth";
import { readConfig, recordAuditEvent } from "@/lib/storage";

export const maxDuration = 60;

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  const cfg = await readConfig();
  const checks = await testAllConnections(cfg);

  await recordAuditEvent({
    actorRole: "admin",
    actorId: auth.session.sub,
    action: "CONNECTIONS_TESTED",
    target: "external-apis",
    outcome: "success",
    detail: checks.map((c) => `${c.service}:${c.status}`).join(" | "),
  });

  return NextResponse.json({ ok: true, checks });
}
