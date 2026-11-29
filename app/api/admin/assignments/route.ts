import { NextResponse } from "next/server";
import {
  getPublicEvaluatorById,
  listPublicEvaluators,
  requireApiAuth,
} from "@/lib/security/auth";
import {
  isValidEvaluatorId,
  isValidTeamId,
  sanitizeText,
} from "@/lib/security/validate";
import {
  appendAuditLog,
  mutateDatabase,
  readDatabase,
  syncAssignedEvaluatorsOnSubmission,
} from "@/lib/storage";
import type { TeamAssignment } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;
  const db = await readDatabase();
  return NextResponse.json({ ok: true, assignments: db.assignments });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  let body: {
    mode?: "assign" | "auto-distribute";
    teamId?: string;
    evaluatorId?: string;
    priority?: "Normal" | "High" | "Urgent";
    notes?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const priority =
    body.priority === "Urgent" || body.priority === "High"
      ? body.priority
      : "Normal";
  const notes = sanitizeText(body.notes ?? "", 400);

  if (body.mode === "auto-distribute") {
    const activeEvaluators = (await listPublicEvaluators()).filter((e) => e.active);
    if (activeEvaluators.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "No active Teacher Evaluators exist. Add at least one teacher first.",
        },
        { status: 400 }
      );
    }

    const result = await mutateDatabase((db) => {
      const assignedTeams = new Set(db.assignments.map((a) => a.teamId));
      const unassigned = db.submissions.filter(
        (s) => !assignedTeams.has(s.Team_ID)
      );
      if (unassigned.length === 0) {
        return { assignedCount: 0, database: db };
      }

      const loadCount = new Map<string, number>();
      for (const ev of activeEvaluators) {
        loadCount.set(
          ev.id,
          db.assignments.filter(
            (a) => a.evaluatorId === ev.id && a.status !== "Evaluated"
          ).length
        );
      }

      const now = new Date().toISOString();
      let count = 0;

      for (const team of unassigned) {
        const chosen = [...activeEvaluators].sort(
          (a, b) => (loadCount.get(a.id) ?? 0) - (loadCount.get(b.id) ?? 0)
        )[0];

        const entry: TeamAssignment = {
          id: `${team.Team_ID}::${chosen.id}`,
          teamId: team.Team_ID,
          evaluatorId: chosen.id,
          evaluatorName: chosen.name,
          priority,
          status: "Assigned",
          assignedBy: auth.session.sub,
          assignedAt: now,
          updatedAt: now,
          notes,
        };
        db.assignments.push(entry);
        syncAssignedEvaluatorsOnSubmission(db, team);
        loadCount.set(chosen.id, (loadCount.get(chosen.id) ?? 0) + 1);
        count += 1;
      }

      appendAuditLog(db, {
        actorRole: "admin",
        actorId: auth.session.sub,
        action: "TEAMS_AUTO_DISTRIBUTED",
        target: "assignments",
        outcome: "success",
        detail: `Balanced ${count} unassigned team(s) across ${activeEvaluators.length} active evaluator(s)`,
      });

      return { assignedCount: count, database: db };
    });

    return NextResponse.json({ ok: true, ...result });
  }

  // Single manual assignment
  const teamId = sanitizeText(body.teamId, 32);
  const evaluatorId = sanitizeText(body.evaluatorId, 24);
  if (!isValidTeamId(teamId) || !isValidEvaluatorId(evaluatorId)) {
    return NextResponse.json(
      { ok: false, error: "Valid teamId and evaluatorId are required" },
      { status: 400 }
    );
  }

  const evaluator = await getPublicEvaluatorById(evaluatorId);
  if (!evaluator || !evaluator.active) {
    return NextResponse.json(
      { ok: false, error: "Evaluator not found or inactive" },
      { status: 404 }
    );
  }

  const outcome = await mutateDatabase((db) => {
    const team = db.submissions.find((s) => s.Team_ID === teamId);
    if (!team) {
      return { ok: false as const, error: `Team '${teamId}' not found` };
    }

    const now = new Date().toISOString();
    const recordId = `${teamId}::${evaluatorId}`;
    const existingIdx = db.assignments.findIndex((a) => a.id === recordId);

    const assignment: TeamAssignment = {
      id: recordId,
      teamId,
      evaluatorId,
      evaluatorName: evaluator.name,
      priority,
      status:
        existingIdx >= 0 ? db.assignments[existingIdx].status : "Assigned",
      assignedBy: auth.session.sub,
      assignedAt:
        existingIdx >= 0 ? db.assignments[existingIdx].assignedAt : now,
      updatedAt: now,
      notes,
    };

    if (existingIdx >= 0) {
      db.assignments[existingIdx] = assignment;
    } else {
      db.assignments.push(assignment);
    }

    syncAssignedEvaluatorsOnSubmission(db, team);

    appendAuditLog(db, {
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "TEAM_ASSIGNED",
      target: `${teamId} -> ${evaluatorId}`,
      outcome: "success",
      detail: `Assigned ${teamId} to ${evaluator.name} (${priority})`,
    });

    return { ok: true as const, assignment, database: db };
  });

  if (!outcome.ok) {
    return NextResponse.json(
      { ok: false, error: outcome.error },
      { status: 404 }
    );
  }
  return NextResponse.json({
    ok: true,
    assignment: outcome.assignment,
    database: outcome.database,
  });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, ["admin"]);
  if (!auth.ok) return auth.response;

  let body: { teamId?: string; evaluatorId?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const teamId = sanitizeText(body.teamId, 32);
  const evaluatorId = sanitizeText(body.evaluatorId, 24);
  const recordId = `${teamId}::${evaluatorId}`;

  const database = await mutateDatabase((db) => {
    db.assignments = db.assignments.filter((a) => a.id !== recordId);
    const sub = db.submissions.find((s) => s.Team_ID === teamId);
    if (sub) syncAssignedEvaluatorsOnSubmission(db, sub);
    appendAuditLog(db, {
      actorRole: "admin",
      actorId: auth.session.sub,
      action: "TEAM_UNASSIGNED",
      target: `${teamId} x ${evaluatorId}`,
      outcome: "success",
      detail: `Removed assignment ${teamId} from ${evaluatorId}`,
    });
    return db;
  });

  return NextResponse.json({ ok: true, database });
}
