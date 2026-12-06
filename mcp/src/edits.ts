import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { cleanRest, cleanWarmupItems, cleanTempo, newGroupId, normalizeSessionName } from "./data";
import { kgToLb } from "./metrics";
import {
  assertSessionEditable,
  enforceWriteLimit,
  recordChange,
  sameSnapshot,
} from "./safeguards";
import { clientScope, type Actor } from "./trainer";
import { canonicalExerciseName } from "../../src/lib/my-exercises";

const LB_PER_KG = 2.2046226218;

/** Tools whose changes `undo_ai_change` knows how to reverse. */
const UNDOABLE_TOOLS = new Set([
  "update_session",
  "update_set",
  "add_exercise_to_session",
  "set_session_warmup",
  "update_exercise",
]);

/** Rest + superset state of the exercises an update_exercise call touched. */
type ExerciseRestSnapshot = { exercises: { id: string; restSeconds: number | null; groupId: string | null }[] };

function restSnapshot(rows: { id: string; restSeconds: number | null; groupId: string | null }[]): ExerciseRestSnapshot {
  return {
    exercises: [...rows]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => ({ id: r.id, restSeconds: r.restSeconds, groupId: r.groupId })),
  };
}

type WarmupSnapshot = { items: { text: string; done: boolean }[] };

function warmupSnapshot(items: { text: string; doneAt: Date | null }[]): WarmupSnapshot {
  return { items: items.map((i) => ({ text: i.text, done: i.doneAt != null })) };
}

/**
 * Replace a workout's warmup checklist. Items keep their checked-off state when
 * the same text is still in the new list, so re-sending a list mid-warmup
 * doesn't undo progress.
 */
export async function setSessionWarmup(actor: Actor, args: { sessionId: string; items: string[] }) {
  const lines = cleanWarmupItems(args.items);
  await enforceWriteLimit(actor);
  const session = await findEditableSession(actor, args.sessionId);

  const { changeId, after } = await prisma.$transaction(async (tx) => {
    const current = await tx.sessionWarmupItem.findMany({
      where: { sessionId: session.id },
      orderBy: { orderIndex: "asc" },
      select: { text: true, doneAt: true },
    });
    const doneByText = new Map(current.filter((c) => c.doneAt).map((c) => [c.text, c.doneAt]));
    const next = lines.map((text, i) => ({
      sessionId: session.id,
      text,
      orderIndex: i,
      doneAt: doneByText.get(text) ?? null,
    }));
    await tx.sessionWarmupItem.deleteMany({ where: { sessionId: session.id } });
    if (next.length > 0) await tx.sessionWarmupItem.createMany({ data: next });
    const after = warmupSnapshot(next);
    const change = await recordChange(tx, actor, {
      tool: "set_session_warmup",
      entityType: "session",
      entityId: session.id,
      sessionId: session.id,
      before: warmupSnapshot(current),
      after,
    });
    return { changeId: change.id, after };
  });

  return {
    changeId,
    sessionId: session.id,
    warmup: after.items.map((i) => i.text),
    note: "Use undo_ai_change with this changeId to revert.",
  };
}

type SessionSnapshot = {
  name: string | null;
  normalizedName: string | null;
  notes: string | null;
  date: string;
};

type SetSnapshot = {
  weightKg: number;
  reps: number;
  plannedWeightKg: number | null;
  plannedReps: number | null;
  /** Missing on changes recorded before tempo existed. */
  tempo?: string | null;
};

function sessionSnapshot(s: {
  name: string | null;
  normalizedName: string | null;
  notes: string | null;
  date: Date;
}): SessionSnapshot {
  return {
    name: s.name,
    normalizedName: s.normalizedName,
    notes: s.notes,
    date: s.date.toISOString(),
  };
}

function setSnapshot(s: SetSnapshot): SetSnapshot {
  return {
    weightKg: s.weightKg,
    reps: s.reps,
    plannedWeightKg: s.plannedWeightKg,
    plannedReps: s.plannedReps,
    tempo: s.tempo ?? null,
  };
}

async function findEditableSession(actor: Actor, sessionId: string) {
  const session = await prisma.workoutSession.findFirst({
    where: { id: sessionId, client: clientScope(actor) },
    select: {
      id: true,
      name: true,
      normalizedName: true,
      notes: true,
      date: true,
      finishedAt: true,
      kind: true,
      client: { select: { personalTools: true } },
    },
  });
  if (!session) throw new Error(`Session ${sessionId} not found for this account.`);
  assertSessionEditable(session);
  return session;
}

export async function updateSession(
  actor: Actor,
  args: { sessionId: string; name?: string; date?: string; notes?: string }
) {
  if (args.name === undefined && args.date === undefined && args.notes === undefined) {
    throw new Error("Nothing to change. Provide name, date, or notes.");
  }
  await enforceWriteLimit(actor);
  const session = await findEditableSession(actor, args.sessionId);

  const data: Prisma.WorkoutSessionUpdateInput = {};
  if (args.name !== undefined) {
    const name = args.name.trim();
    if (!name) throw new Error("name cannot be empty.");
    data.name = name;
    data.normalizedName = normalizeSessionName(name);
  }
  if (args.date !== undefined) data.date = new Date(`${args.date}T12:00:00.000Z`);
  if (args.notes !== undefined) data.notes = args.notes.trim() || null;

  const { updated, changeId } = await prisma.$transaction(async (tx) => {
    const updated = await tx.workoutSession.update({
      where: { id: session.id },
      data,
      select: { id: true, name: true, normalizedName: true, notes: true, date: true },
    });
    const change = await recordChange(tx, actor, {
      tool: "update_session",
      entityType: "session",
      entityId: session.id,
      sessionId: session.id,
      before: sessionSnapshot(session),
      after: sessionSnapshot(updated),
    });
    return { updated, changeId: change.id };
  });

  return {
    changeId,
    sessionId: updated.id,
    name: updated.name,
    date: updated.date.toISOString().slice(0, 10),
    notes: updated.notes,
    note: "Use undo_ai_change with this changeId to revert.",
  };
}

export async function updateSet(
  actor: Actor,
  args: { setId: string; weightLb?: number; reps?: number; tempo?: string }
) {
  if (args.weightLb === undefined && args.reps === undefined && args.tempo === undefined) {
    throw new Error("Nothing to change. Provide weightLb, reps or tempo.");
  }
  const tempo = args.tempo !== undefined ? cleanTempo(args.tempo) : undefined;
  await enforceWriteLimit(actor);

  const set = await prisma.set.findFirst({
    where: {
      id: args.setId,
      exercise: { deletedAt: null, session: { client: clientScope(actor) } },
    },
    select: {
      id: true,
      weightKg: true,
      reps: true,
      plannedWeightKg: true,
      plannedReps: true,
      tempo: true,
      completedAt: true,
      exercise: { select: { sessionId: true, session: { select: { finishedAt: true } } } },
    },
  });
  if (!set) throw new Error(`Set ${args.setId} not found for this account.`);
  assertSessionEditable(set.exercise.session);
  if (set.completedAt) {
    throw new Error("This set was already performed, so it is locked. Only planned sets can be edited.");
  }

  const weightKg = args.weightLb !== undefined ? args.weightLb / LB_PER_KG : set.weightKg;
  const reps = args.reps ?? set.reps;

  const { updated, changeId } = await prisma.$transaction(async (tx) => {
    const updated = await tx.set.update({
      where: { id: set.id },
      data: {
        weightKg,
        reps,
        plannedWeightKg: weightKg,
        plannedReps: reps,
        ...(tempo !== undefined ? { tempo } : {}),
      },
      select: { id: true, weightKg: true, reps: true, plannedWeightKg: true, plannedReps: true, tempo: true },
    });
    const change = await recordChange(tx, actor, {
      tool: "update_set",
      entityType: "set",
      entityId: set.id,
      sessionId: set.exercise.sessionId,
      before: setSnapshot(set),
      after: setSnapshot(updated),
    });
    return { updated, changeId: change.id };
  });

  return {
    changeId,
    setId: updated.id,
    weightLb: kgToLb(updated.weightKg),
    reps: updated.reps,
    tempo: updated.tempo,
    note: "Use undo_ai_change with this changeId to revert.",
  };
}

export async function addExerciseToSession(
  actor: Actor,
  args: {
    sessionId: string;
    name: string;
    sets?: number;
    weightLb?: number;
    reps?: number;
    tempo?: string;
    restSeconds?: number;
    /** Put the new exercise in a superset with this existing exercise. */
    supersetWith?: string;
  }
) {
  const name = args.name.trim();
  if (!name) throw new Error("name is required.");
  const tempo = cleanTempo(args.tempo);
  const restSeconds = cleanRest(args.restSeconds);
  await enforceWriteLimit(actor);
  const session = await findEditableSession(actor, args.sessionId);
  if (session.kind === "CARDIO") {
    throw new Error("That's a cardio workout; exercises and sets go in weights workouts.");
  }
  // Personal-tools clients keep one clean name per exercise.
  const exerciseName = session.client.personalTools ? canonicalExerciseName(name) : name;

  const result = await prisma.$transaction(async (tx) => {
    const last = await tx.exercise.findFirst({
      where: { sessionId: session.id },
      orderBy: { orderIndex: "desc" },
      select: { orderIndex: true },
    });
    let groupId: string | null = null;
    let rest = restSeconds;
    if (args.supersetWith) {
      const partner = await tx.exercise.findFirst({
        where: { id: args.supersetWith, sessionId: session.id, deletedAt: null },
        select: { id: true, groupId: true, restSeconds: true },
      });
      if (!partner) throw new Error(`supersetWith: exercise ${args.supersetWith} is not in this workout.`);
      groupId = partner.groupId ?? newGroupId();
      if (!partner.groupId) {
        await tx.exercise.update({ where: { id: partner.id }, data: { groupId } });
      }
      // One rest per superset round: keep every member on the same value.
      rest = rest ?? partner.restSeconds;
      await tx.exercise.updateMany({ where: { sessionId: session.id, groupId, deletedAt: null }, data: { restSeconds: rest } });
    }
    const exercise = await tx.exercise.create({
      data: {
        sessionId: session.id,
        name: exerciseName,
        orderIndex: (last?.orderIndex ?? -1) + 1,
        groupId,
        restSeconds: rest,
      },
      select: { id: true },
    });

    const setIds: string[] = [];
    if (args.sets && args.sets > 0 && args.weightLb != null && args.reps != null) {
      const weightKg = args.weightLb / LB_PER_KG;
      for (let j = 0; j < args.sets; j++) {
        const s = await tx.set.create({
          data: {
            exerciseId: exercise.id,
            weightKg,
            reps: args.reps,
            plannedWeightKg: weightKg,
            plannedReps: args.reps,
            tempo,
            completedAt: null,
            orderIndex: j,
          },
          select: { id: true },
        });
        setIds.push(s.id);
      }
    }

    const change = await recordChange(tx, actor, {
      tool: "add_exercise_to_session",
      entityType: "exercise",
      entityId: exercise.id,
      sessionId: session.id,
      before: null,
      after: { name: exerciseName, setIds },
    });
    return { exerciseId: exercise.id, setIds, changeId: change.id };
  });

  return {
    ...result,
    note: "Use undo_ai_change with this changeId to remove it again.",
  };
}

/**
 * Change an exercise's planned rest and/or superset. In a superset the rest is
 * the rest after each round, so it's kept the same on every member.
 * supersetWith: an exercise id to pair with, or "" to take it out of its superset.
 */
export async function updateExercise(
  actor: Actor,
  args: { exerciseId: string; restSeconds?: number; supersetWith?: string }
) {
  if (args.restSeconds === undefined && args.supersetWith === undefined) {
    throw new Error("Nothing to change. Provide restSeconds or supersetWith.");
  }
  const restIn = args.restSeconds !== undefined ? cleanRest(args.restSeconds) : undefined;
  await enforceWriteLimit(actor);
  const exercise = await prisma.exercise.findFirst({
    where: { id: args.exerciseId, deletedAt: null, session: { client: clientScope(actor) } },
    select: { id: true, sessionId: true, groupId: true, restSeconds: true, name: true },
  });
  if (!exercise) throw new Error(`Exercise ${args.exerciseId} not found for this account.`);
  const session = await findEditableSession(actor, exercise.sessionId);
  if (args.supersetWith === exercise.id) throw new Error("An exercise can't be in a superset with itself.");

  const sessionRows = () =>
    prisma.exercise.findMany({
      where: { sessionId: session.id, deletedAt: null },
      select: { id: true, name: true, groupId: true, restSeconds: true },
    });
  const beforeRows = await sessionRows();

  // Work out the new group for this exercise.
  let groupId = exercise.groupId;
  let partnerUpdate: { id: string; groupId: string } | null = null;
  if (args.supersetWith !== undefined) {
    if (args.supersetWith === "") {
      groupId = null;
    } else {
      const partner = beforeRows.find((r) => r.id === args.supersetWith);
      if (!partner) throw new Error(`supersetWith: exercise ${args.supersetWith} is not in this workout.`);
      groupId = partner.groupId ?? newGroupId();
      if (!partner.groupId) partnerUpdate = { id: partner.id, groupId };
    }
  }
  const members = groupId
    ? beforeRows.filter((r) => r.groupId === groupId || r.id === exercise.id || r.id === partnerUpdate?.id)
    : [beforeRows.find((r) => r.id === exercise.id)!];
  const memberIds = members.map((m) => m.id);
  const rest =
    restIn !== undefined
      ? restIn
      : groupId
        ? members.reduce<number | null>((max, m) => (m.restSeconds == null ? max : max == null ? m.restSeconds : Math.max(max, m.restSeconds)), null)
        : exercise.restSeconds;

  const touched = new Set([exercise.id, ...memberIds, ...beforeRows.filter((r) => exercise.groupId && r.groupId === exercise.groupId).map((r) => r.id)]);
  const before = restSnapshot(beforeRows.filter((r) => touched.has(r.id)));

  const { changeId, after } = await prisma.$transaction(async (tx) => {
    if (partnerUpdate) await tx.exercise.update({ where: { id: partnerUpdate.id }, data: { groupId: partnerUpdate.groupId } });
    await tx.exercise.update({ where: { id: exercise.id }, data: { groupId } });
    await tx.exercise.updateMany({ where: { id: { in: memberIds } }, data: { restSeconds: rest } });
    const afterRows = await tx.exercise.findMany({
      where: { id: { in: [...touched] } },
      select: { id: true, groupId: true, restSeconds: true },
    });
    const after = restSnapshot(afterRows);
    const change = await recordChange(tx, actor, {
      tool: "update_exercise",
      entityType: "exercise",
      entityId: exercise.id,
      sessionId: session.id,
      before,
      after,
    });
    return { changeId: change.id, after };
  });

  const names = new Map(beforeRows.map((r) => [r.id, r.name]));
  return {
    changeId,
    exerciseId: exercise.id,
    restSeconds: rest,
    superset: groupId ? memberIds.map((id) => names.get(id)) : null,
    changed: after.exercises.length,
    note: "Use undo_ai_change with this changeId to revert.",
  };
}

export async function listChanges(actor: Actor, limit: number) {
  const rows = await prisma.mcpChange.findMany({
    where: { userId: actor.id },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 50),
  });
  return rows.map((r) => ({
    changeId: r.id,
    when: r.createdAt.toISOString(),
    tool: r.tool,
    entityType: r.entityType,
    entityId: r.entityId,
    sessionId: r.sessionId,
    before: r.before,
    after: r.after,
    undone: r.undoneAt != null,
    undoable: UNDOABLE_TOOLS.has(r.tool) && r.undoneAt == null,
  }));
}

export async function undoChange(actor: Actor, changeId: string) {
  const change = await prisma.mcpChange.findFirst({ where: { id: changeId, userId: actor.id } });
  if (!change) throw new Error(`Change ${changeId} not found.`);
  if (change.undoneAt) throw new Error("This change was already undone.");
  if (!UNDOABLE_TOOLS.has(change.tool)) {
    throw new Error(
      "This kind of change (creating a new workout) can't be undone by the AI. Delete it in the app if you don't want it."
    );
  }

  if (change.tool === "update_session") {
    const session = await findEditableSession(actor, change.entityId);
    if (!sameSnapshot(sessionSnapshot(session), change.after)) {
      throw new Error(
        "This workout was changed again after the AI edit, so undo would overwrite newer changes. Nothing was changed."
      );
    }
    const before = change.before as SessionSnapshot;
    await prisma.$transaction([
      prisma.workoutSession.update({
        where: { id: session.id },
        data: {
          name: before.name,
          normalizedName: before.normalizedName,
          notes: before.notes,
          date: new Date(before.date),
        },
      }),
      prisma.mcpChange.update({ where: { id: change.id }, data: { undoneAt: new Date() } }),
    ]);
    return { undone: change.id, restored: "workout name, date and notes" };
  }

  if (change.tool === "set_session_warmup") {
    const session = await findEditableSession(actor, change.entityId);
    const current = await prisma.sessionWarmupItem.findMany({
      where: { sessionId: session.id },
      orderBy: { orderIndex: "asc" },
      select: { text: true, doneAt: true },
    });
    // Compare text only: checking items off during the warmup isn't a conflicting edit.
    const texts = (snap: WarmupSnapshot) => snap.items.map((i) => i.text);
    if (!sameSnapshot(texts(warmupSnapshot(current)), texts(change.after as WarmupSnapshot))) {
      throw new Error(
        "This warmup was changed again after the AI edit, so undo would overwrite newer changes. Nothing was changed."
      );
    }
    const before = change.before as WarmupSnapshot;
    const now = new Date();
    await prisma.$transaction([
      prisma.sessionWarmupItem.deleteMany({ where: { sessionId: session.id } }),
      prisma.sessionWarmupItem.createMany({
        data: before.items.map((item, i) => ({
          sessionId: session.id,
          text: item.text,
          orderIndex: i,
          doneAt: item.done ? now : null,
        })),
      }),
      prisma.mcpChange.update({ where: { id: change.id }, data: { undoneAt: new Date() } }),
    ]);
    return { undone: change.id, restored: "warmup checklist" };
  }

  if (change.tool === "update_exercise") {
    const before = change.before as ExerciseRestSnapshot;
    const afterSnap = change.after as ExerciseRestSnapshot;
    const ids = afterSnap.exercises.map((e) => e.id);
    const rows = await prisma.exercise.findMany({
      where: { id: { in: ids }, deletedAt: null, session: { client: clientScope(actor) } },
      select: { id: true, groupId: true, restSeconds: true, session: { select: { finishedAt: true } } },
    });
    if (rows.length !== ids.length) throw new Error("An exercise in this change was removed, so it can't be undone.");
    for (const r of rows) assertSessionEditable(r.session);
    if (!sameSnapshot(restSnapshot(rows), afterSnap)) {
      throw new Error(
        "These exercises were changed again after the AI edit, so undo would overwrite newer changes. Nothing was changed."
      );
    }
    await prisma.$transaction([
      ...before.exercises.map((e) =>
        prisma.exercise.update({ where: { id: e.id }, data: { groupId: e.groupId, restSeconds: e.restSeconds } })
      ),
      prisma.mcpChange.update({ where: { id: change.id }, data: { undoneAt: new Date() } }),
    ]);
    return { undone: change.id, restored: "rest and superset" };
  }

  if (change.tool === "update_set") {
    const set = await prisma.set.findFirst({
      where: {
        id: change.entityId,
        exercise: { deletedAt: null, session: { client: clientScope(actor) } },
      },
      select: {
        id: true,
        weightKg: true,
        reps: true,
        plannedWeightKg: true,
        plannedReps: true,
        tempo: true,
        completedAt: true,
        exercise: { select: { session: { select: { finishedAt: true } } } },
      },
    });
    if (!set) throw new Error("That set no longer exists.");
    assertSessionEditable(set.exercise.session);
    if (set.completedAt) throw new Error("This set was performed since the edit, so it is locked.");
    // Changes logged before tempo existed have no tempo key; those sets had none.
    if (!sameSnapshot(setSnapshot(set), { tempo: null, ...(change.after as SetSnapshot) })) {
      throw new Error(
        "This set was changed again after the AI edit, so undo would overwrite newer changes. Nothing was changed."
      );
    }
    const before = change.before as SetSnapshot;
    await prisma.$transaction([
      prisma.set.update({ where: { id: set.id }, data: before }),
      prisma.mcpChange.update({ where: { id: change.id }, data: { undoneAt: new Date() } }),
    ]);
    return { undone: change.id, restored: "set weight, reps and tempo" };
  }

  // add_exercise_to_session: hide the exercise the AI added (soft removal, rows stay in the database).
  const exercise = await prisma.exercise.findFirst({
    where: { id: change.entityId, deletedAt: null, session: { client: clientScope(actor) } },
    select: {
      id: true,
      session: { select: { finishedAt: true } },
      sets: { select: { completedAt: true } },
    },
  });
  if (!exercise) throw new Error("That exercise is already gone.");
  assertSessionEditable(exercise.session);
  if (exercise.sets.some((s) => s.completedAt)) {
    throw new Error("Sets in this exercise were performed, so it can't be removed by the AI.");
  }
  await prisma.$transaction([
    prisma.exercise.update({ where: { id: exercise.id }, data: { deletedAt: new Date() } }),
    prisma.mcpChange.update({ where: { id: change.id }, data: { undoneAt: new Date() } }),
  ]);
  return { undone: change.id, restored: "exercise removed from the workout" };
}
