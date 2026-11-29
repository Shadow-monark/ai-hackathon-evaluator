import { NextResponse } from "next/server";
import {
  createEvaluatorAccount,
  deleteEvaluatorAccount,
  listPublicEvaluators,
  requireApiAuth,
  updateEvaluatorAccount,
} from "@/lib/security/auth";
import {
  isValidEmail,
  isValidEvaluatorId,
  sanitizeText,
} from "@/lib/security/validate";
import {
  appendAuditLog,
  mutateDatabase,
  syncAssignedEvaluatorsOnSubmission,
} from "@/lib/storage";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;
  const evaluators = await listPublicEvaluators();
  return NextResponse.json({ ok: true, evaluators });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  let body: {
    id?: string;
    name?: string;
    email?: string;
    department?: string;
    specialty?: string;
    passcode?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const id = sanitizeText(body.id, 24);
  const name = sanitizeText(body.name, 100);
  const email = sanitizeText(body.email, 160).toLowerCase();
  const department = sanitizeText(body.department || "Engineering", 80);
  const specialty = sanitizeText(body.specialty || "Full-Stack", 100);
  const passcode = String(body.passcode ?? "").trim();

  if (!isValidEvaluatorId(id)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Evaluator ID must be 2-24 characters (letters, numbers, '-' or '_')",
      },
      { status: 400 }
    );
  }
  if (!name || name.length < 2) {
    return NextResponse.json(
      { ok: false, error: "Evaluator name is required" },
      { status: 400 }
    );
  }
  if (!isValidEmail(email)) {
    return NextResponse.json(
      { ok: false, error: "Valid evaluator email is required" },
      { status: 400 }
    );
  }

  const created = await createEvaluatorAccount({
    id,
    name,
    email,
    department,
    specialty,
    passcode,
  });

  if (!created.ok) {
    return NextResponse.json(
      { ok: false, error: created.error },
      { status: created.status }
    );
  }

  await mutateDatabase((db) => {
    appendAuditLog(db, {
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "EVALUATOR_CREATED",
      target: created.evaluator.id,
      outcome: "success",
      detail: `Created teacher evaluator ${created.evaluator.name} (${created.evaluator.department})`,
    });
  });

  const evaluators = await listPublicEvaluators();
  return NextResponse.json(
    { ok: true, evaluator: created.evaluator, evaluators },
    { status: 201 }
  );
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  let body: {
    id?: string;
    active?: boolean;
    name?: string;
    department?: string;
    specialty?: string;
    newPasscode?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const id = sanitizeText(body.id, 24);
  if (!isValidEvaluatorId(id)) {
    return NextResponse.json(
      { ok: false, error: "Valid Evaluator ID is required" },
      { status: 400 }
    );
  }

  const updated = await updateEvaluatorAccount({
    id,
    active: typeof body.active === "boolean" ? body.active : undefined,
    name: body.name !== undefined ? sanitizeText(body.name, 100) : undefined,
    department:
      body.department !== undefined ? sanitizeText(body.department, 80) : undefined,
    specialty:
      body.specialty !== undefined ? sanitizeText(body.specialty, 100) : undefined,
    newPasscode:
      body.newPasscode !== undefined ? String(body.newPasscode).trim() : undefined,
  });

  if (!updated.ok) {
    return NextResponse.json(
      { ok: false, error: updated.error },
      { status: updated.status }
    );
  }

  await mutateDatabase((db) => {
    for (const a of db.assignments) {
      if (a.evaluatorId === id) {
        a.evaluatorName = updated.evaluator.name;
      }
    }
    appendAuditLog(db, {
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "EVALUATOR_UPDATED",
      target: id,
      outcome: "success",
      detail: `Updated evaluator ${updated.evaluator.name} (active=${updated.evaluator.active}${body.newPasscode ? ", passcode rotated" : ""})`,
    });
  });

  const evaluators = await listPublicEvaluators();
  return NextResponse.json({ ok: true, evaluator: updated.evaluator, evaluators });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  let body: { id?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const id = sanitizeText(body.id, 24);
  if (!isValidEvaluatorId(id)) {
    return NextResponse.json(
      { ok: false, error: "Valid Evaluator ID required" },
      { status: 400 }
    );
  }

  const removed = await deleteEvaluatorAccount(id);
  if (!removed) {
    return NextResponse.json(
      { ok: false, error: "Evaluator not found" },
      { status: 404 }
    );
  }

  const database = await mutateDatabase((db) => {
    db.assignments = db.assignments.filter((a) => a.evaluatorId !== id);
    for (const sub of db.submissions) {
      syncAssignedEvaluatorsOnSubmission(db, sub);
    }
    appendAuditLog(db, {
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "EVALUATOR_DELETED",
      target: id,
      outcome: "success",
      detail: `Removed evaluator ${id} and cleared their open assignments`,
    });
    return db;
  });

  const evaluators = await listPublicEvaluators();
  return NextResponse.json({ ok: true, evaluators, database });
}
