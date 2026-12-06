import { randomBytes } from "node:crypto";
import { prisma } from "./db";
import { cleanRestSeconds } from "../../src/lib/rest";
import { parseWarmupLines, WARMUP_ITEMS_MAX } from "../../src/lib/session-warmup";
import { parseTempo } from "../../src/lib/tempo";
import { canonicalExerciseName } from "../../src/lib/my-exercises";
import { parseCardioInput, type CardioFields, type CardioInput } from "../../src/lib/cardio";

/** Validate an AI-supplied rest (whole seconds, 5–900; 0 or null = no plan). */
export function cleanRest(input: number | null | undefined): number | null {
  const r = cleanRestSeconds(input ?? null);
  if (!r.ok) throw new Error(`Invalid restSeconds ${input}: ${r.error}`);
  return r.seconds;
}

/** Superset group id, same format the app mints. */
export function newGroupId(): string {
  return `grp_${randomBytes(8).toString("hex")}`;
}

/** Validate an AI-supplied tempo ("3-1-1", 0–10 or X per phase). Blank → null. */
export function cleanTempo(input: string | null | undefined): string | null {
  const parsed = parseTempo(input ?? null);
  if (!parsed.ok) {
    throw new Error(`Invalid tempo "${input}": ${parsed.error} Use eccentric-isometric-concentric, e.g. 3-1-1.`);
  }
  return parsed.tempo;
}
import { enforceWriteLimit, recordChange } from "./safeguards";
import { aggregateProgress, kgToLb, rangeStart, type MetricsRangeKey } from "./metrics";
import {
  assertClientOwned,
  assertTrainer,
  clientScope,
  trainerIdFor,
  type Actor as TrainerContext,
} from "./trainer";

/** Clean AI-supplied warmup lines the same way the app cleans typed ones. */
export function cleanWarmupItems(items: string[]): string[] {
  const lines = items.flatMap((i) => parseWarmupLines(i));
  if (lines.length > WARMUP_ITEMS_MAX) {
    throw new Error(`A warmup can have up to ${WARMUP_ITEMS_MAX} items.`);
  }
  return lines;
}

export function normalizeExerciseName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeSessionName(name: string | null | undefined): string | null {
  if (name == null) return null;
  const n = name.trim().replace(/\s+/g, " ").toLowerCase();
  return n.length ? n : null;
}

export async function listClients(trainer: TrainerContext) {
  const clients = await prisma.client.findMany({
    where: clientScope(trainer),
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      age: true,
      bodyWeightKg: true,
      sessions: {
        orderBy: { date: "desc" },
        take: 1,
        select: {
          id: true,
          name: true,
          date: true,
          startedAt: true,
          finishedAt: true,
          pausedAt: true,
        },
      },
    },
  });

  return clients.map((c) => {
    const last = c.sessions[0] ?? null;
    return {
      id: c.id,
      name: c.name,
      age: c.age,
      bodyWeightLb: kgToLb(c.bodyWeightKg),
      lastSession: last
        ? {
            id: last.id,
            name: last.name,
            date: last.date.toISOString().slice(0, 10),
            inProgress: Boolean(last.startedAt && !last.finishedAt),
            paused: Boolean(last.pausedAt && !last.finishedAt),
          }
        : null,
    };
  });
}

export async function getClient(trainer: TrainerContext, clientId: string) {
  await assertClientOwned(trainer, clientId);
  const client = await prisma.client.findUniqueOrThrow({
    where: { id: clientId },
    select: {
      id: true,
      name: true,
      age: true,
      heightCm: true,
      bodyWeightKg: true,
    },
  });
  return {
    ...client,
    heightIn: Math.round((client.heightCm / 2.54) * 10) / 10,
    bodyWeightLb: kgToLb(client.bodyWeightKg),
  };
}

export async function listSessions(
  trainer: TrainerContext,
  clientId: string,
  limit: number
) {
  await assertClientOwned(trainer, clientId);
  const sessions = await prisma.workoutSession.findMany({
    where: { clientId },
    orderBy: { date: "desc" },
    take: Math.min(Math.max(limit, 1), 50),
    select: {
      id: true,
      name: true,
      date: true,
      startedAt: true,
      finishedAt: true,
      pausedAt: true,
      notes: true,
      kind: true,
      plannedDate: true,
      gym: { select: { name: true } },
      _count: { select: { exercises: true, cardioEntries: true } },
    },
  });
  return sessions.map((s) => ({
    id: s.id,
    name: s.name,
    type: s.kind === "CARDIO" ? "cardio" : "weights",
    date: s.date.toISOString().slice(0, 10),
    ...(s.plannedDate ? { plannedFor: s.plannedDate.toISOString().slice(0, 10) } : {}),
    ...(s.gym ? { gym: s.gym.name } : {}),
    exerciseCount: s._count.exercises,
    ...(s.kind === "CARDIO" ? { cardioCount: s._count.cardioEntries } : {}),
    inProgress: Boolean(s.startedAt && !s.finishedAt),
    paused: Boolean(s.pausedAt && !s.finishedAt),
    finished: Boolean(s.finishedAt),
    notes: s.notes,
  }));
}

export async function getSession(trainer: TrainerContext, sessionId: string) {
  const session = await prisma.workoutSession.findFirst({
    where: {
      id: sessionId,
      client: clientScope(trainer),
    },
    select: {
      id: true,
      name: true,
      date: true,
      notes: true,
      startedAt: true,
      finishedAt: true,
      pausedAt: true,
      kind: true,
      plannedDate: true,
      gym: { select: { name: true } },
      cardioEntries: { orderBy: { orderIndex: "asc" } },
      client: { select: { id: true, name: true } },
      warmupItems: { orderBy: { orderIndex: "asc" }, select: { text: true, doneAt: true } },
      exercises: {
        where: { deletedAt: null },
        orderBy: { orderIndex: "asc" },
        select: {
          id: true,
          name: true,
          orderIndex: true,
          groupId: true,
          restSeconds: true,
          sets: {
            orderBy: { orderIndex: "asc" },
            select: {
              id: true,
              weightKg: true,
              reps: true,
              plannedWeightKg: true,
              plannedReps: true,
              tempo: true,
              completedAt: true,
              orderIndex: true,
            },
          },
        },
      },
    },
  });
  if (!session) throw new Error(`Session ${sessionId} not found for this account.`);

  return {
    id: session.id,
    name: session.name,
    type: session.kind === "CARDIO" ? "cardio" : "weights",
    date: session.date.toISOString().slice(0, 10),
    ...(session.plannedDate ? { plannedFor: session.plannedDate.toISOString().slice(0, 10) } : {}),
    ...(session.gym ? { gym: session.gym.name } : {}),
    notes: session.notes,
    warmup: session.warmupItems.map((w) => ({ text: w.text, done: w.doneAt != null })),
    ...(session.kind === "CARDIO"
      ? { cardio: session.cardioEntries.map((c) => ({ ...cardioOut(c), done: c.completedAt != null })) }
      : {}),
    client: session.client,
    inProgress: Boolean(session.startedAt && !session.finishedAt),
    paused: Boolean(session.pausedAt && !session.finishedAt),
    finished: Boolean(session.finishedAt),
    exercises: session.exercises.map((ex) => ({
      id: ex.id,
      name: ex.name,
      orderIndex: ex.orderIndex,
      groupId: ex.groupId,
      restSeconds: ex.restSeconds,
      sets: ex.sets.map((s) => ({
        id: s.id,
        orderIndex: s.orderIndex,
        weightLb: kgToLb(s.weightKg),
        reps: s.reps,
        plannedWeightLb:
          s.plannedWeightKg != null ? kgToLb(s.plannedWeightKg) : null,
        plannedReps: s.plannedReps,
        tempo: s.tempo,
        completed: s.completedAt != null,
      })),
    })),
  };
}

export async function getProgress(
  trainer: TrainerContext,
  clientId: string,
  range: MetricsRangeKey
) {
  await assertClientOwned(trainer, clientId);
  const since = rangeStart(range);
  const sessions = await prisma.workoutSession.findMany({
    where: { clientId, date: { gte: since } },
    select: {
      date: true,
      exercises: {
        where: { deletedAt: null },
        select: {
          name: true,
          sets: {
            select: { weightKg: true, reps: true, completedAt: true },
          },
        },
      },
    },
  });
  const progress = aggregateProgress(sessions);
  return {
    clientId,
    range,
    since: since.toISOString().slice(0, 10),
    totalVolumeLbReps: Math.round(progress.totalVolumeKgReps * 2.2046226218),
    exercises: progress.exercises.map((e) => ({
      name: e.name,
      bestE1RMLb: kgToLb(e.bestE1RMKg),
      bestWeightLb: kgToLb(e.bestWeightKg),
      bestSetVolumeLbReps: Math.round(e.bestSetVolume * 2.2046226218),
      prSessionDate: e.prSessionDate,
    })),
  };
}

export async function listTemplates(trainer: TrainerContext, includeArchived: boolean) {
  assertTrainer(trainer);
  const templates = await prisma.workoutTemplate.findMany({
    where: {
      trainerId: trainer.id,
      ...(includeArchived ? {} : { isArchived: false }),
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      isArchived: true,
      updatedAt: true,
      _count: { select: { items: true } },
    },
  });
  return templates.map((t) => ({
    id: t.id,
    name: t.name,
    isArchived: t.isArchived,
    itemCount: t._count.items,
    updatedAt: t.updatedAt.toISOString(),
  }));
}

export async function getTemplate(trainer: TrainerContext, templateId: string) {
  assertTrainer(trainer);
  const template = await prisma.workoutTemplate.findFirst({
    where: { id: templateId, trainerId: trainer.id },
    select: {
      id: true,
      name: true,
      isArchived: true,
      items: {
        orderBy: { orderIndex: "asc" },
        select: {
          orderIndex: true,
          exerciseName: true,
          plannedSetCount: true,
          plannedWeightKg: true,
          plannedReps: true,
        },
      },
    },
  });
  if (!template) throw new Error(`Template ${templateId} not found.`);
  return {
    id: template.id,
    name: template.name,
    isArchived: template.isArchived,
    items: template.items.map((i) => ({
      orderIndex: i.orderIndex,
      exerciseName: i.exerciseName,
      plannedSetCount: i.plannedSetCount,
      plannedWeightLb:
        i.plannedWeightKg != null ? kgToLb(i.plannedWeightKg) : null,
      plannedReps: i.plannedReps,
    })),
  };
}

export async function createSessionFromTemplate(
  trainer: TrainerContext,
  args: {
    clientId: string;
    templateId: string;
    sessionName?: string;
    date?: string;
  }
) {
  assertTrainer(trainer);
  await assertClientOwned(trainer, args.clientId);
  const template = await prisma.workoutTemplate.findFirst({
    where: {
      id: args.templateId,
      trainerId: trainer.id,
      isArchived: false,
    },
    include: { items: { orderBy: { orderIndex: "asc" } } },
  });
  if (!template) throw new Error("Template not found or archived.");
  const personal = await isPersonalClient(args.clientId);
  await enforceWriteLimit(trainer);

  const name = args.sessionName?.trim() || template.name;
  const date = args.date ? new Date(`${args.date}T12:00:00.000Z`) : new Date();

  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.workoutSession.create({
      data: {
        clientId: args.clientId,
        name,
        normalizedName: normalizeSessionName(name),
        date,
      },
      select: { id: true },
    });
    await recordChange(tx, trainer, {
      tool: "create_session_from_template",
      entityType: "session",
      entityId: created.id,
      sessionId: created.id,
      after: { name, date: date.toISOString(), templateId: template.id },
    });

    for (let i = 0; i < template.items.length; i++) {
      const item = template.items[i];
      const exercise = await tx.exercise.create({
        data: {
          sessionId: created.id,
          name: personal ? canonicalExerciseName(item.exerciseName) : item.exerciseName,
          orderIndex: i,
        },
        select: { id: true },
      });
      if (
        item.plannedSetCount != null &&
        item.plannedSetCount > 0 &&
        item.plannedWeightKg != null &&
        item.plannedReps != null
      ) {
        await tx.set.createMany({
          data: Array.from({ length: item.plannedSetCount }, (_, j) => ({
            exerciseId: exercise.id,
            weightKg: item.plannedWeightKg!,
            reps: item.plannedReps!,
            plannedWeightKg: item.plannedWeightKg!,
            plannedReps: item.plannedReps!,
            completedAt: null,
            orderIndex: j,
          })),
        });
      }
    }
    return created;
  });

  return {
    sessionId: session.id,
    name,
    date: date.toISOString().slice(0, 10),
    templateId: template.id,
    exerciseCount: template.items.length,
  };
}

export type PlannedExerciseInput = {
  name: string;
  sets?: number;
  /** Planned weight in pounds (UI units). */
  weightLb?: number;
  reps?: number;
  /** "eccentric-isometric-concentric", e.g. "3-1-1". Applied to every planned set. */
  tempo?: string;
  /** Rest after each set (seconds). In a superset: rest after each round. */
  restSeconds?: number;
  /** Exercises sharing a label (e.g. "A") are one superset, done back to back. */
  superset?: string;
};

/**
 * Group ids and rest per planned exercise. Exercises with the same superset
 * label share a group; the group's rest is the longest rest given for any of
 * them, kept the same on every member (the app rests after the round).
 */
export function planGroupsAndRest(exercises: PlannedExerciseInput[]): { groupId: string | null; restSeconds: number | null }[] {
  const rests = exercises.map((ex) => cleanRest(ex.restSeconds));
  const labels = exercises.map((ex) => ex.superset?.trim().toUpperCase() || null);
  const counts = new Map<string, number>();
  for (const l of labels) if (l) counts.set(l, (counts.get(l) ?? 0) + 1);
  const ids = new Map<string, string>();
  const groupRest = new Map<string, number | null>();
  labels.forEach((l, i) => {
    if (!l || (counts.get(l) ?? 0) < 2) return;
    if (!ids.has(l)) ids.set(l, newGroupId());
    const r = rests[i];
    const prev = groupRest.get(l) ?? null;
    groupRest.set(l, r == null ? prev : prev == null ? r : Math.max(prev, r));
  });
  return exercises.map((_, i) => {
    const l = labels[i];
    if (l && ids.has(l)) return { groupId: ids.get(l)!, restSeconds: groupRest.get(l) ?? null };
    return { groupId: null, restSeconds: rests[i] };
  });
}

export async function createPlannedSession(
  trainer: TrainerContext,
  args: {
    clientId: string;
    sessionName: string;
    date?: string;
    notes?: string;
    warmup?: string[];
    /** "weights" (default) or "cardio". A workout is one or the other. */
    type?: "weights" | "cardio";
    exercises?: PlannedExerciseInput[];
    cardio?: PlannedCardioInput[];
  }
) {
  await assertClientOwned(trainer, args.clientId);
  const isCardio = args.type === "cardio";
  const exercisesIn = args.exercises ?? [];
  const cardioIn = args.cardio ?? [];
  if (isCardio) {
    if (exercisesIn.length) throw new Error("A cardio workout has no exercises. Put activities in `cardio`.");
    if (!cardioIn.length) throw new Error("Provide at least one cardio activity.");
  } else {
    if (cardioIn.length) throw new Error('Cardio activities need type: "cardio" (a workout is weights or cardio, not both).');
    if (!exercisesIn.length) throw new Error("Provide at least one exercise.");
  }
  const cardioRows = cardioIn.map((c, i) => cleanCardio(c, i));
  const personal = await isPersonalClient(args.clientId);

  const name = args.sessionName.trim();
  if (!name) throw new Error("sessionName is required.");
  const date = args.date ? new Date(`${args.date}T12:00:00.000Z`) : new Date();
  const warmup = cleanWarmupItems(args.warmup ?? []);
  const tempos = exercisesIn.map((ex) => cleanTempo(ex.tempo));
  const grouping = planGroupsAndRest(exercisesIn);
  await enforceWriteLimit(trainer);

  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.workoutSession.create({
      data: {
        clientId: args.clientId,
        name,
        normalizedName: normalizeSessionName(name),
        date,
        notes: args.notes?.trim() || null,
        kind: isCardio ? "CARDIO" : "WEIGHTS",
      },
      select: { id: true },
    });
    await recordChange(tx, trainer, {
      tool: "create_planned_session",
      entityType: "session",
      entityId: created.id,
      sessionId: created.id,
      after: { name, date: date.toISOString() },
    });

    if (warmup.length > 0) {
      await tx.sessionWarmupItem.createMany({
        data: warmup.map((text, i) => ({ sessionId: created.id, text, orderIndex: i })),
      });
    }

    if (cardioRows.length > 0) {
      await tx.cardioEntry.createMany({
        data: cardioRows.map((c, i) => ({ ...c, sessionId: created.id, orderIndex: i })),
      });
    }

    for (let i = 0; i < exercisesIn.length; i++) {
      const ex = exercisesIn[i];
      const exerciseName = ex.name.trim();
      if (!exerciseName) continue;
      const exercise = await tx.exercise.create({
        data: {
          sessionId: created.id,
          name: personal ? canonicalExerciseName(exerciseName) : exerciseName,
          orderIndex: i,
          groupId: grouping[i].groupId,
          restSeconds: grouping[i].restSeconds,
        },
        select: { id: true },
      });

      const setCount = ex.sets ?? 0;
      const weightLb = ex.weightLb;
      const reps = ex.reps;
      if (setCount > 0 && weightLb != null && reps != null) {
        const weightKg = weightLb / 2.2046226218;
        await tx.set.createMany({
          data: Array.from({ length: setCount }, (_, j) => ({
            exerciseId: exercise.id,
            weightKg,
            reps,
            plannedWeightKg: weightKg,
            plannedReps: reps,
            tempo: tempos[i],
            completedAt: null,
            orderIndex: j,
          })),
        });
      }
    }

    return created;
  });

  return {
    sessionId: session.id,
    name,
    date: date.toISOString().slice(0, 10),
    type: isCardio ? "cardio" : "weights",
    ...(isCardio ? { cardioCount: cardioRows.length } : { exerciseCount: exercisesIn.length }),
    note: isCardio
      ? "Cardio targets are a plan — open the workout in the app to log it."
      : "Planned sets are incomplete targets — open the session in the app to run the workout.",
  };
}

export async function listCatalog(trainer: TrainerContext) {
  // A personal-tools client gets their own clean list, not the trainer's catalog.
  if (trainer.role === "CLIENT") {
    const own = await prisma.client.findFirst({
      where: { userId: trainer.id, personalTools: true },
      select: { id: true },
    });
    if (own) {
      const rows = await prisma.exercise.findMany({
        where: { deletedAt: null, session: { clientId: own.id } },
        distinct: ["name"],
        select: { name: true },
      });
      const names = [...new Set(rows.map((r) => canonicalExerciseName(r.name)))].sort((a, b) =>
        a.localeCompare(b, "en", { sensitivity: "base" })
      );
      return names.map((name) => ({ id: `my:${name}`, name, normalizedName: normalizeExerciseName(name) }));
    }
  }
  const catalogOwnerId = await trainerIdFor(trainer);
  if (!catalogOwnerId) return [];
  const items = await prisma.trainerExerciseCatalogItem.findMany({
    where: { trainerId: catalogOwnerId, isArchived: false },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
    take: 500,
  });
  return items.map((i) => ({
    id: i.id,
    name: i.name,
    normalizedName: normalizeExerciseName(i.name),
  }));
}

async function isPersonalClient(clientId: string): Promise<boolean> {
  const c = await prisma.client.findUnique({ where: { id: clientId }, select: { personalTools: true } });
  return c?.personalTools === true;
}

/** One planned cardio activity, as the AI describes it. */
export type PlannedCardioInput = {
  activity: string;
  minutes?: number;
  distanceMi?: number;
  inclinePct?: number;
  speedMph?: number;
  level?: number;
  rounds?: number;
  workSeconds?: number;
  restSeconds?: number;
  workLevel?: number;
  restLevel?: number;
  notes?: string;
};

function cleanCardio(c: PlannedCardioInput, i: number): Partial<CardioFields> & { activity: string } {
  const input: CardioInput = {
    activity: c.activity,
    targetMinutes: c.minutes,
    targetDistanceMi: c.distanceMi,
    inclinePct: c.inclinePct,
    speedMph: c.speedMph,
    level: c.level,
    rounds: c.rounds,
    workSeconds: c.workSeconds,
    restSeconds: c.restSeconds,
    workLevel: c.workLevel,
    restLevel: c.restLevel,
    notes: c.notes,
  };
  const parsed = parseCardioInput(input, { requireActivity: true });
  if (!parsed.ok) throw new Error(`Cardio activity ${i + 1}: ${parsed.error}`);
  return parsed.data as Partial<CardioFields> & { activity: string };
}

function cardioOut(c: CardioFields & { roundsDone: number }) {
  const drop = <T extends Record<string, unknown>>(o: T) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as Partial<T>;
  return drop({
    activity: c.activity,
    targetMinutes: c.targetMinutes,
    targetDistanceMi: c.targetDistanceMi,
    inclinePct: c.inclinePct,
    speedMph: c.speedMph,
    level: c.level,
    rounds: c.rounds,
    workSeconds: c.workSeconds,
    restSeconds: c.restSeconds,
    workLevel: c.workLevel,
    restLevel: c.restLevel,
    roundsDone: c.rounds ? c.roundsDone : null,
    minutes: c.minutes,
    distanceMi: c.distanceMi,
    rpe: c.rpe,
    notes: c.notes,
  });
}
