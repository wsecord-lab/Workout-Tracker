"use server";

import { prisma } from "@/lib/db";
import { assertClientAccess } from "@/lib/authz";
import { revalidateClientWorkoutViews } from "@/lib/revalidate-client";
import { parseCardioInput, type CardioInput, type CardioFields } from "@/lib/cardio";

export type CardioActionResult = { ok: true } | { ok: false; error: string };

async function sessionFor(sessionId: string) {
  const session = await prisma.workoutSession.findUnique({
    where: { id: sessionId },
    select: { id: true, clientId: true, kind: true, date: true },
  });
  if (!session) return null;
  await assertClientAccess(session.clientId);
  return session;
}

async function entryFor(entryId: string) {
  const entry = await prisma.cardioEntry.findUnique({
    where: { id: entryId },
    include: { session: { select: { clientId: true } } },
  });
  if (!entry) return null;
  await assertClientAccess(entry.session.clientId);
  return entry;
}

/** Add an activity (with its plan) to a cardio workout. */
export async function addCardioEntry(sessionId: string, input: CardioInput): Promise<CardioActionResult> {
  const parsed = parseCardioInput(input, { requireActivity: true });
  if (!parsed.ok) return parsed;
  const session = await sessionFor(sessionId);
  if (!session) return { ok: false, error: "Workout not found." };
  if (session.kind !== "CARDIO") return { ok: false, error: "This is a weights workout." };
  const max = await prisma.cardioEntry.aggregate({ where: { sessionId }, _max: { orderIndex: true } });
  await prisma.cardioEntry.create({
    data: {
      ...parsed.data,
      activity: parsed.data.activity!,
      sessionId,
      orderIndex: (max._max.orderIndex ?? -1) + 1,
    },
  });
  revalidateClientWorkoutViews(session.clientId);
  return { ok: true };
}

/** Change any of an entry's fields. Fields not passed are left alone. */
export async function updateCardioEntry(entryId: string, input: CardioInput): Promise<CardioActionResult> {
  const parsed = parseCardioInput(input);
  if (!parsed.ok) return parsed;
  const entry = await entryFor(entryId);
  if (!entry) return { ok: false, error: "Cardio entry not found." };
  await prisma.cardioEntry.update({ where: { id: entryId }, data: parsed.data });
  revalidateClientWorkoutViews(entry.session.clientId);
  return { ok: true };
}

/**
 * Check an entry off (or back on). Blank time/distance log the target, the way
 * a blank set logs its planned weight and reps.
 */
export async function setCardioEntryDone(
  entryId: string,
  done: boolean,
  actuals: CardioInput = {}
): Promise<CardioActionResult> {
  const parsed = parseCardioInput(actuals);
  if (!parsed.ok) return parsed;
  const entry = await entryFor(entryId);
  if (!entry) return { ok: false, error: "Cardio entry not found." };
  if (!done) {
    await prisma.cardioEntry.update({ where: { id: entryId }, data: { completedAt: null } });
  } else {
    const data: Partial<CardioFields> & { completedAt: Date; roundsDone?: number } = {
      ...parsed.data,
      completedAt: entry.completedAt ?? new Date(),
    };
    if (data.minutes == null && entry.minutes == null) {
      data.minutes = entry.rounds
        ? Math.round(((entry.rounds * ((entry.workSeconds ?? 0) + (entry.restSeconds ?? 0))) / 60) * 10) / 10 || null
        : entry.targetMinutes;
    }
    if (data.distanceMi == null && entry.distanceMi == null) data.distanceMi = entry.targetDistanceMi;
    if (entry.rounds && entry.roundsDone === 0) data.roundsDone = entry.rounds;
    await prisma.cardioEntry.update({ where: { id: entryId }, data });
  }
  revalidateClientWorkoutViews(entry.session.clientId);
  return { ok: true };
}

/** Interval tracker: how many rounds are done. */
export async function setCardioRoundsDone(entryId: string, roundsDone: number): Promise<CardioActionResult> {
  const entry = await entryFor(entryId);
  if (!entry) return { ok: false, error: "Cardio entry not found." };
  const max = entry.rounds ?? 0;
  if (!Number.isInteger(roundsDone) || roundsDone < 0 || roundsDone > max) {
    return { ok: false, error: "Invalid round." };
  }
  await prisma.cardioEntry.update({ where: { id: entryId }, data: { roundsDone } });
  revalidateClientWorkoutViews(entry.session.clientId);
  return { ok: true };
}

export async function deleteCardioEntry(entryId: string): Promise<CardioActionResult> {
  const entry = await entryFor(entryId);
  if (!entry) return { ok: false, error: "Cardio entry not found." };
  await prisma.cardioEntry.delete({ where: { id: entryId } });
  revalidateClientWorkoutViews(entry.session.clientId);
  return { ok: true };
}

export type LastCardio = {
  performedAt: string;
  entry: CardioFields & { roundsDone: number };
} | null;

/** The most recent completed entry of the same activity before this workout. */
export async function getLastCardio(sessionId: string, activity: string): Promise<LastCardio> {
  const session = await sessionFor(sessionId);
  if (!session) return null;
  const prior = await prisma.cardioEntry.findFirst({
    where: {
      activity: { equals: activity.trim(), mode: "insensitive" },
      completedAt: { not: null },
      session: { clientId: session.clientId, date: { lt: session.date }, id: { not: sessionId } },
    },
    orderBy: { session: { date: "desc" } },
    include: { session: { select: { date: true } } },
  });
  if (!prior) return null;
  const { session: s, ...entry } = prior;
  return { performedAt: s.date.toISOString(), entry };
}
