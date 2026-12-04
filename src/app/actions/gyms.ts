"use server";

import { prisma } from "@/lib/db";
import { assertPersonalOwner } from "@/lib/personal";
import { revalidateClientWorkoutViews } from "@/lib/revalidate-client";
import { exerciseSettingKey } from "@/lib/my-exercises";
import { sanitizeName } from "@/lib/sanitize";

export type GymActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const GYM_NAME_MAX = 40;
const SETUP_NOTE_MAX = 200;

async function guard(clientId: string): Promise<string | null> {
  try {
    await assertPersonalOwner(clientId);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Not allowed.";
  }
}

export async function addGym(
  clientId: string,
  name: string
): Promise<GymActionResult<{ gym: { id: string; name: string } }>> {
  const denied = await guard(clientId);
  if (denied) return { ok: false, error: denied };
  const clean = sanitizeName(name, GYM_NAME_MAX)?.trim();
  if (!clean) return { ok: false, error: "Give the gym a name." };
  const existing = await prisma.gym.findFirst({
    where: { clientId, name: { equals: clean, mode: "insensitive" } },
    select: { id: true, name: true },
  });
  if (existing) return { ok: true, gym: existing };
  const gym = await prisma.gym.create({
    data: { clientId, name: clean },
    select: { id: true, name: true },
  });
  revalidateClientWorkoutViews(clientId);
  return { ok: true, gym };
}

/** Where this workout is happening. Also makes that gym the default for next time. */
export async function setSessionGym(sessionId: string, gymId: string | null): Promise<GymActionResult> {
  const session = await prisma.workoutSession.findUnique({
    where: { id: sessionId },
    select: { clientId: true, finishedAt: true },
  });
  if (!session) return { ok: false, error: "Workout not found." };
  const denied = await guard(session.clientId);
  if (denied) return { ok: false, error: denied };
  if (gymId) {
    const gym = await prisma.gym.findFirst({ where: { id: gymId, clientId: session.clientId }, select: { id: true } });
    if (!gym) return { ok: false, error: "Gym not found." };
  }
  await prisma.$transaction([
    prisma.workoutSession.update({ where: { id: sessionId }, data: { gymId } }),
    ...(gymId ? [prisma.gym.update({ where: { id: gymId }, data: { lastUsedAt: new Date() } })] : []),
  ]);
  revalidateClientWorkoutViews(session.clientId);
  return { ok: true };
}

/** Flip whether an exercise's weights are tracked per gym. */
export async function setExercisePerGym(
  clientId: string,
  exerciseName: string,
  perGym: boolean
): Promise<GymActionResult> {
  const denied = await guard(clientId);
  if (denied) return { ok: false, error: denied };
  const exerciseKey = exerciseSettingKey(exerciseName);
  if (!exerciseKey) return { ok: false, error: "Exercise not found." };
  await prisma.clientExerciseSetting.upsert({
    where: { clientId_exerciseKey: { clientId, exerciseKey } },
    create: { clientId, exerciseKey, perGym },
    update: { perGym },
  });
  revalidateClientWorkoutViews(clientId);
  return { ok: true };
}

/** Save (or clear, with blank text) the machine setup for an exercise at a gym. */
export async function setGymSetupNote(
  gymId: string,
  exerciseName: string,
  note: string
): Promise<GymActionResult> {
  const gym = await prisma.gym.findUnique({ where: { id: gymId }, select: { clientId: true } });
  if (!gym) return { ok: false, error: "Gym not found." };
  const denied = await guard(gym.clientId);
  if (denied) return { ok: false, error: denied };
  const exerciseKey = exerciseSettingKey(exerciseName);
  const clean = note.replace(/\s+/g, " ").trim().slice(0, SETUP_NOTE_MAX);
  if (!clean) {
    await prisma.gymExerciseNote.deleteMany({ where: { gymId, exerciseKey } });
  } else {
    await prisma.gymExerciseNote.upsert({
      where: { gymId_exerciseKey: { gymId, exerciseKey } },
      create: { gymId, exerciseKey, note: clean },
      update: { note: clean },
    });
  }
  revalidateClientWorkoutViews(gym.clientId);
  return { ok: true };
}
