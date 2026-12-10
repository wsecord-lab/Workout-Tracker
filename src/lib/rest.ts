/**
 * Planned rest between sets. Pure helpers shared by the app and the MCP server
 * (no "@/" imports so the MCP build can import this file directly).
 */
import { looseExerciseKey } from "./my-exercises";

/** Choices offered in the app. Any whole number of seconds up to the max is valid. */
export const REST_PRESETS = [30, 45, 60, 75, 90, 120, 150, 180, 240, 300] as const;
/** Used when an exercise has no planned rest and no history. */
export const DEFAULT_REST_SECONDS = 90;
export const MAX_REST_SECONDS = 900;

/** 45 → "45s", 90 → "90s", 120 → "2m", 150 → "2m 30s". */
export function formatRest(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 120 && s % 60 !== 0) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r === 0 ? `${m}m` : `${m}m ${r}s`;
}

export type CleanRest = { ok: true; seconds: number | null } | { ok: false; error: string };

/** Blank / null / 0 clears the plan. Otherwise a whole number of seconds, 5–900. */
export function cleanRestSeconds(value: unknown): CleanRest {
  if (value === null || value === undefined || value === "" || value === 0) return { ok: true, seconds: null };
  const n = typeof value === "string" ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isInteger(n)) {
    return { ok: false, error: "Rest must be a whole number of seconds." };
  }
  if (n < 5 || n > MAX_REST_SECONDS) {
    return { ok: false, error: `Rest must be between 5 and ${MAX_REST_SECONDS} seconds.` };
  }
  return { ok: true, seconds: n };
}

/** Key for "the same lift" when looking up the rest used last time. */
export function restHistoryKey(exerciseName: string): string {
  return looseExerciseKey(exerciseName);
}

export type RestSource = "planned" | "last" | "default";

export type ResolvedRest = { seconds: number; source: RestSource };

/** Planned rest, else the rest used for this lift last time, else the default. */
export function resolveRest(
  exercise: { name: string; restSeconds: number | null | undefined },
  lastRest: Record<string, number>,
  fallback: number = DEFAULT_REST_SECONDS
): ResolvedRest {
  if (exercise.restSeconds != null && exercise.restSeconds > 0) {
    return { seconds: exercise.restSeconds, source: "planned" };
  }
  const last = lastRest[restHistoryKey(exercise.name)];
  if (last != null && last > 0) return { seconds: last, source: "last" };
  return { seconds: fallback, source: "default" };
}

export type RestExercise = {
  id: string;
  name: string;
  groupId: string | null;
  restSeconds: number | null | undefined;
  /** Sets in order, with whether each is done (after the check that just happened). */
  sets: { done: boolean }[];
};

export type RestPlan =
  | {
      kind: "rest";
      seconds: number;
      source: RestSource;
      /** Exercises this rest belongs to (the whole superset for a round). */
      exerciseIds: string[];
      /** "Squat", or "Superset" for a round. */
      label: string;
    }
  /** Mid-superset: go straight to the next exercise, no countdown. */
  | { kind: "next"; nextExerciseId: string; nextName: string };

/** Members of a superset, in workout order. A lone exercise is its own group. */
function groupOf(exercises: RestExercise[], ex: RestExercise): RestExercise[] {
  if (!ex.groupId) return [ex];
  return exercises.filter((e) => e.groupId === ex.groupId);
}

function doneCount(ex: RestExercise): number {
  return ex.sets.filter((s) => s.done).length;
}

/** The rest a superset uses: the longest planned/last rest among its exercises. */
export function resolveGroupRest(
  members: RestExercise[],
  lastRest: Record<string, number>,
  fallback: number = DEFAULT_REST_SECONDS
): ResolvedRest {
  const resolved = members.map((m) => resolveRest(m, lastRest, fallback));
  const rank: Record<RestSource, number> = { planned: 0, last: 1, default: 2 };
  const best = Math.min(...resolved.map((r) => rank[r.source]));
  const pool = resolved.filter((r) => rank[r.source] === best);
  return { seconds: Math.max(...pool.map((r) => r.seconds)), source: pool[0].source };
}

/**
 * What happens after a set of `exerciseId` is checked off.
 *
 * - A normal exercise rests for its own rest.
 * - In a superset there's no rest between exercises: once every exercise in
 *   the group has done this round, the round's rest starts. Until then the
 *   next exercise in the round is named instead. An exercise with fewer sets
 *   than the round number counts as done for that round.
 */
export function restAfterCheck(
  exercises: RestExercise[],
  exerciseId: string,
  lastRest: Record<string, number>,
  fallback: number = DEFAULT_REST_SECONDS
): RestPlan | null {
  const ex = exercises.find((e) => e.id === exerciseId);
  if (!ex) return null;
  const members = groupOf(exercises, ex);

  if (members.length > 1) {
    const round = doneCount(ex);
    const behind = (m: RestExercise) => doneCount(m) < Math.min(round, m.sets.length);
    const start = members.indexOf(ex);
    // Next in the round after this one, wrapping around the group.
    for (let k = 1; k < members.length; k++) {
      const m = members[(start + k) % members.length];
      if (behind(m)) return { kind: "next", nextExerciseId: m.id, nextName: m.name };
    }
    const r = resolveGroupRest(members, lastRest, fallback);
    return { kind: "rest", ...r, exerciseIds: members.map((m) => m.id), label: "Superset" };
  }

  const r = resolveRest(ex, lastRest, fallback);
  return { kind: "rest", ...r, exerciseIds: [ex.id], label: ex.name };
}
