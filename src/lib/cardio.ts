/**
 * Cardio entries: one activity in a cardio workout (incline treadmill, bike
 * intervals…). Plain numbers in US units: minutes, miles, mph, percent incline,
 * machine level. Pure module (no "@/" imports): the MCP server imports it too.
 */

export const CARDIO_ACTIVITIES = [
  "Incline Treadmill",
  "Treadmill",
  "Run",
  "Walk",
  "Bike",
  "Rower",
  "Stairmaster",
  "Elliptical",
] as const;

export const CARDIO_ACTIVITY_MAX = 60;
export const CARDIO_NOTES_MAX = 500;

export type CardioFields = {
  activity: string;
  targetMinutes: number | null;
  targetDistanceMi: number | null;
  inclinePct: number | null;
  speedMph: number | null;
  level: number | null;
  rounds: number | null;
  workSeconds: number | null;
  restSeconds: number | null;
  workLevel: number | null;
  restLevel: number | null;
  minutes: number | null;
  distanceMi: number | null;
  rpe: number | null;
  notes: string | null;
};

type NumberRule = { min: number; max: number; integer?: boolean; label: string };

export const CARDIO_NUMBER_RULES: Record<Exclude<keyof CardioFields, "activity" | "notes">, NumberRule> = {
  targetMinutes: { min: 0, max: 600, label: "Target time" },
  targetDistanceMi: { min: 0, max: 200, label: "Target distance" },
  inclinePct: { min: -10, max: 40, label: "Incline" },
  speedMph: { min: 0, max: 30, label: "Speed" },
  level: { min: 0, max: 100, label: "Level" },
  rounds: { min: 1, max: 100, integer: true, label: "Rounds" },
  workSeconds: { min: 1, max: 3600, integer: true, label: "Work time" },
  restSeconds: { min: 0, max: 3600, integer: true, label: "Rest time" },
  workLevel: { min: 0, max: 100, label: "Work level" },
  restLevel: { min: 0, max: 100, label: "Rest level" },
  minutes: { min: 0, max: 600, label: "Time" },
  distanceMi: { min: 0, max: 200, label: "Distance" },
  rpe: { min: 1, max: 10, label: "Effort (RPE)" },
};

export type CardioInput = Partial<Record<keyof CardioFields, string | number | null | undefined>>;

/**
 * Validate a partial cardio update. Only keys present in `input` are returned,
 * so an edit to one box never clears the others. Blank → null.
 */
export function parseCardioInput(
  input: CardioInput,
  opts: { requireActivity?: boolean } = {}
): { ok: true; data: Partial<CardioFields> } | { ok: false; error: string } {
  const data: Partial<CardioFields> = {};

  if ("activity" in input || opts.requireActivity) {
    const activity = String(input.activity ?? "").replace(/\s+/g, " ").trim().slice(0, CARDIO_ACTIVITY_MAX);
    if (!activity) return { ok: false, error: "Pick an activity." };
    data.activity = activity;
  }
  if ("notes" in input) {
    const notes = String(input.notes ?? "").trim().slice(0, CARDIO_NOTES_MAX);
    data.notes = notes || null;
  }
  for (const [key, rule] of Object.entries(CARDIO_NUMBER_RULES) as [keyof typeof CARDIO_NUMBER_RULES, NumberRule][]) {
    if (!(key in input)) continue;
    const raw = input[key];
    if (raw == null || String(raw).trim() === "") {
      data[key] = null;
      continue;
    }
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isFinite(n) || n < rule.min || n > rule.max || (rule.integer && !Number.isInteger(n))) {
      return {
        ok: false,
        error: `${rule.label} must be ${rule.integer ? "a whole number " : ""}between ${rule.min} and ${rule.max}.`,
      };
    }
    data[key] = n;
  }
  return { ok: true, data };
}

export function isIntervalEntry(e: { rounds: number | null }): boolean {
  return e.rounds != null && e.rounds > 0;
}

function trimNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

export function formatSeconds(s: number): string {
  if (s >= 60 && s % 60 === 0) return `${s / 60} min`;
  if (s > 60) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return `${s}s`;
}

/** "12% @ 3.0 mph · level 8" — the machine settings, or null when none are set. */
export function formatCardioSettings(e: Pick<CardioFields, "inclinePct" | "speedMph" | "level">): string | null {
  const parts: string[] = [];
  if (e.inclinePct != null && e.speedMph != null) parts.push(`${trimNumber(e.inclinePct)}% @ ${e.speedMph.toFixed(1)} mph`);
  else if (e.inclinePct != null) parts.push(`${trimNumber(e.inclinePct)}% incline`);
  else if (e.speedMph != null) parts.push(`${e.speedMph.toFixed(1)} mph`);
  if (e.level != null) parts.push(`level ${trimNumber(e.level)}`);
  return parts.length ? parts.join(" · ") : null;
}

/** "8 × 30s / 90s" for an interval entry. */
export function formatIntervals(
  e: Pick<CardioFields, "rounds" | "workSeconds" | "restSeconds">
): string | null {
  if (!e.rounds) return null;
  const work = e.workSeconds != null ? formatSeconds(e.workSeconds) : "?";
  const rest = e.restSeconds != null ? ` / ${formatSeconds(e.restSeconds)}` : "";
  return `${e.rounds} × ${work}${rest}`;
}

/** The plan, e.g. "40 min · 2 mi" or "8 × 30s / 90s". */
export function formatCardioTarget(e: CardioFields): string | null {
  const intervals = formatIntervals(e);
  if (intervals) return intervals;
  const parts: string[] = [];
  if (e.targetMinutes != null) parts.push(`${trimNumber(e.targetMinutes)} min`);
  if (e.targetDistanceMi != null) parts.push(`${trimNumber(e.targetDistanceMi)} mi`);
  return parts.length ? parts.join(" · ") : null;
}

/** What was done, e.g. "40 min · 2.1 mi · 12% @ 3.0 mph · RPE 6". Null when nothing is logged. */
export function formatCardioResult(e: CardioFields & { roundsDone?: number }): string | null {
  const parts: string[] = [];
  if (e.rounds && e.roundsDone != null) parts.push(`${e.roundsDone}/${e.rounds} rounds`);
  if (e.minutes != null) parts.push(`${trimNumber(e.minutes)} min`);
  if (e.distanceMi != null) parts.push(`${trimNumber(e.distanceMi)} mi`);
  const settings = formatCardioSettings(e);
  if (settings) parts.push(settings);
  if (e.rpe != null) parts.push(`RPE ${trimNumber(e.rpe)}`);
  return parts.length ? parts.join(" · ") : null;
}

export function cardioIcon(activity: string): string {
  const a = activity.toLowerCase();
  if (/bike|cycle|spin|assault/.test(a)) return "🚴";
  if (/row/.test(a)) return "🚣";
  if (/stair|step/.test(a)) return "🪜";
  if (/swim/.test(a)) return "🏊";
  if (/run|sprint|jog/.test(a)) return "🏃";
  return "🚶";
}
