import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getClientAccessForApi } from "@/lib/authz";
import { normalizeExerciseName } from "@/lib/normalize-exercise-name";
import { COMPLETED_SET_WHERE } from "@/lib/sets";
import { canonicalExerciseName, defaultPerGym, exerciseSettingKey, looseExerciseKey } from "@/lib/my-exercises";

/** Extra context for personal-tools clients: gyms and setup notes. */
export type PersonalLastTime = {
  /** This exercise's weights are tracked per gym. */
  perGym: boolean;
  /** The gym "last time" is from (per-gym exercises at a known gym). Null = any gym. */
  gymName: string | null;
  /** Most recent result at each other gym (null name = before gyms were tracked). */
  others: { gymName: string | null; performedAt: string; weight: number; reps: number }[];
  /** Saved machine setup at this gym. */
  setupNote: string | null;
};

export type PreviousSessionBestResponse =
  | {
      found: true;
      performedAt: string;
      weight: number;
      reps: number;
      rpe: number | null;
      notes: string | null;
      /** How many sets of this exercise were completed in that prior session. */
      setCount: number;
      personal?: PersonalLastTime;
    }
  | { found: false; personal?: PersonalLastTime };

type SetLike = { weightKg: number; reps: number; rpe: number | null; notes: string | null; createdAt: Date };

/** Best: highest weight, tie-break reps, then createdAt */
function bestOf<T extends SetLike>(sets: T[]): T {
  return sets.slice().sort((a, b) => {
    if (a.weightKg !== b.weightKg) return b.weightKg - a.weightKg;
    if (a.reps !== b.reps) return b.reps - a.reps;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  })[0];
}

/**
 * GET /api/clients/:clientId/exercises/previous-session-best
 * Query: sessionDate (ISO), catalogExerciseId? (optional), exerciseName? (optional).
 * At least one of catalogExerciseId or exerciseName required.
 * Returns set count + best set from the most recent prior session where the
 * client actually performed this exercise.
 * RBAC: the owning trainer, or the client themselves.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: clientId } = await context.params;
  const access = await getClientAccessForApi(clientId);
  if (!access.allowed) {
    const message =
      access.status === 401 ? "Unauthorized" : access.status === 404 ? "Client not found" : "Forbidden";
    return NextResponse.json({ error: message }, { status: access.status });
  }

  const sessionDateParam = request.nextUrl.searchParams.get("sessionDate");
  const catalogExerciseId = request.nextUrl.searchParams.get("catalogExerciseId") ?? undefined;
  const exerciseName = request.nextUrl.searchParams.get("exerciseName") ?? undefined;

  if (!sessionDateParam?.trim()) {
    return NextResponse.json(
      { error: "sessionDate is required (ISO date string)" },
      { status: 400 }
    );
  }
  const sessionDate = new Date(sessionDateParam);
  if (Number.isNaN(sessionDate.getTime())) {
    return NextResponse.json(
      { error: "Invalid sessionDate" },
      { status: 400 }
    );
  }
  if (!catalogExerciseId && !exerciseName?.trim()) {
    return NextResponse.json(
      { error: "At least one of catalogExerciseId or exerciseName is required" },
      { status: 400 }
    );
  }

  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { personalTools: true },
  });
  if (client?.personalTools && exerciseName?.trim()) {
    return personalLastTime({
      clientId,
      sessionDate,
      exerciseName: exerciseName.trim(),
      gymId: request.nextUrl.searchParams.get("gymId") || null,
    });
  }

  const normalizedInputName = exerciseName?.trim()
    ? normalizeExerciseName(exerciseName)
    : "";

  function exerciseMatches(ex: { catalogExerciseId: string | null; name: string }): boolean {
    if (catalogExerciseId && ex.catalogExerciseId === catalogExerciseId) return true;
    if (normalizedInputName && normalizeExerciseName(ex.name) === normalizedInputName) return true;
    return false;
  }

  // Fetch recent prior sessions and find the first that contains this exercise
  const priorSessions = await prisma.workoutSession.findMany({
    where: {
      clientId,
      date: { lt: sessionDate },
    },
    orderBy: { date: "desc" },
    take: 20,
    include: {
      exercises: {
        where: { deletedAt: null },
        include: { sets: { where: COMPLETED_SET_WHERE } },
      },
    },
  });

  // Require sets, not just a matching exercise. Matching on presence alone let a
  // session that merely listed the exercise (now: one that only *planned* it)
  // shadow the real history behind it and report "no previous history".
  const priorSession = priorSessions.find((s) =>
    s.exercises.filter(exerciseMatches).some((ex) => ex.sets.length > 0)
  );
  if (!priorSession) {
    return NextResponse.json<PreviousSessionBestResponse>({ found: false });
  }

  const matchingExercises = priorSession.exercises.filter(exerciseMatches);
  const allSets = matchingExercises.flatMap((ex) => ex.sets);
  const best = bestOf(allSets);

  return NextResponse.json<PreviousSessionBestResponse>(
    {
      found: true,
      performedAt: priorSession.date.toISOString(),
      weight: best.weightKg,
      reps: best.reps,
      rpe: best.rpe ?? null,
      notes: best.notes ?? null,
      setCount: allSets.length,
    },
    // Clients now hit this too — one request per exercise per render.
    { headers: { "Cache-Control": "private, max-age=60" } }
  );
}

/**
 * Personal-tools clients: names match across spellings ("Incline DB press" =
 * "Incline Dumbbell Press"), and per-gym exercises look only at the same gym.
 */
async function personalLastTime(args: {
  clientId: string;
  sessionDate: Date;
  exerciseName: string;
  gymId: string | null;
}) {
  const key = looseExerciseKey(args.exerciseName);
  const [setting, gym] = await Promise.all([
    prisma.clientExerciseSetting.findUnique({
      where: { clientId_exerciseKey: { clientId: args.clientId, exerciseKey: exerciseSettingKey(args.exerciseName) } },
      select: { perGym: true },
    }),
    args.gymId
      ? prisma.gym.findFirst({
          where: { id: args.gymId, clientId: args.clientId },
          select: {
            id: true,
            name: true,
            setupNotes: { where: { exerciseKey: exerciseSettingKey(args.exerciseName) }, select: { note: true } },
          },
        })
      : null,
  ]);
  const perGym = setting?.perGym ?? defaultPerGym(canonicalExerciseName(args.exerciseName));

  const priorSessions = await prisma.workoutSession.findMany({
    where: { clientId: args.clientId, date: { lt: args.sessionDate } },
    orderBy: { date: "desc" },
    take: 80,
    select: {
      date: true,
      gymId: true,
      gym: { select: { name: true } },
      exercises: {
        where: { deletedAt: null },
        select: { name: true, sets: { where: COMPLETED_SET_WHERE } },
      },
    },
  });
  const hits = priorSessions
    .map((s) => ({
      session: s,
      sets: s.exercises.filter((ex) => looseExerciseKey(ex.name) === key).flatMap((ex) => ex.sets),
    }))
    .filter((h) => h.sets.length > 0);

  const scoped = perGym && gym;
  const pick = scoped ? hits.find((h) => h.session.gymId === gym.id) : hits[0];

  const others: PersonalLastTime["others"] = [];
  if (scoped) {
    const seen = new Set<string>([gym.id]);
    for (const h of hits) {
      const k = h.session.gymId ?? "";
      if (seen.has(k)) continue;
      seen.add(k);
      const b = bestOf(h.sets);
      others.push({
        gymName: h.session.gym?.name ?? null,
        performedAt: h.session.date.toISOString(),
        weight: b.weightKg,
        reps: b.reps,
      });
    }
  }

  const personal: PersonalLastTime = {
    perGym,
    gymName: scoped ? gym.name : null,
    others,
    setupNote: gym?.setupNotes[0]?.note ?? null,
  };
  const headers = { "Cache-Control": "private, no-store" };
  if (!pick) {
    return NextResponse.json<PreviousSessionBestResponse>({ found: false, personal }, { headers });
  }
  const best = bestOf(pick.sets);
  return NextResponse.json<PreviousSessionBestResponse>(
    {
      found: true,
      performedAt: pick.session.date.toISOString(),
      weight: best.weightKg,
      reps: best.reps,
      rpe: best.rpe ?? null,
      notes: best.notes ?? null,
      setCount: pick.sets.length,
      personal,
    },
    { headers }
  );
}
