/**
 * The personal exercise list for clients with `personalTools` on.
 *
 * The trainer's catalog grew many spellings of the same movement ("Incline DB
 * press", "incline db bench", "Incline Dumbbell Bench Press"…). For a personal
 * client every one of those is written under one clean name instead, so their
 * history reads cleanly and "last time" always finds the previous session.
 * The trainer's catalog itself is never touched.
 *
 * Pure module (no "@/" imports): the MCP server imports it too.
 */

function norm(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Clean name → every spelling that means it. The clean name itself is matched
 * too, case-insensitively, so lowercase history ("pec fly machine") is tidied.
 *
 * Keep in step with prisma/migrations/20261204120000_personal_tools (a test
 * checks), which applied this list to the history that existed at the time.
 */
export const MY_EXERCISE_GROUPS: Record<string, string[]> = {
  // Chest
  "Barbell Bench Press": ["bench press"],
  "Smith Machine Bench Press": ["Smith Machine Barbell Bench Press"],
  "Incline Smith Machine Press": ["incline smith machine bench"],
  "Incline Dumbbell Press": [
    "Incline DB press",
    "Incline Dumbbell Bench Press",
    "incline db bench",
    "incline dumbbell bench",
  ],
  "Dumbbell Bench Press": ["DB Bench Press"],
  "Pec Fly Machine": ["chest fly machine"],
  "Incline Push Ups": ["Incline Push Up"],
  // Back
  "Lat Pulldown": [],
  "Machine Row": ["Row Machine"],
  "Seated Cable Row": ["V Bar Seated Cable Rows", "v bar rows"],
  "Single Arm Dumbbell Row": ["Single Arm Dumbbell Rows", "DB Row"],
  "Cable Face Pulls": ["face pulls"],
  "Back Extension": [],
  // Shoulders
  "Barbell Overhead Press": ["Barbell Shoulder Press"],
  "Dumbbell Shoulder Press": [
    "db shoulder press",
    "Seated Dumbbell Shoulder Press",
    "Seated Dumbbell Shoulder Pres",
  ],
  "Shoulder Press Machine": ["machine shoulder press"],
  "Dumbbell Lateral Raise": ["DB lateral Raises"],
  // Arms
  "Dumbbell Bicep Curl": ["DB Bicep Curl", "Dumbbell Bicep Curls"],
  "Barbell Curl": ["Barbell Bicep Curl", "Barbell Curls"],
  "Dumbbell Hammer Curl": ["DB Hammer Curls", "Dumbbell Hammer Curls", "hammer curl"],
  "Reverse Curl": ["reverse bicep curls"],
  "Cable Bicep Curl": ["Cable Bicep Curls"],
  "Tricep Pushdown": [
    "Cable Tricep Pushdown",
    "Tricep Cable Pushdown",
    "Tricep Push down",
    "cable tricep",
  ],
  "Tricep Rope Pushdown": ["Tricep Rope Pushdowns"],
  "Overhead Cable Tricep Extension": ["cable overhead Tricep Extentions"],
  "Lying Dumbbell Tricep Extension": ["Lying DB Tricep Extension", "lying tricep extension"],
  "Tricep Extension Machine": ["Tricep Machine"],
  "Dumbbell Tricep Kickback": ["DB Tricep Kickbacks"],
  // Legs
  "Back Squat": ["Barbell Back Squat"],
  "High Bar Squat": ["Barbell High Bar Squat", "high bar squats"],
  "Barbell RDL": ["RDL"],
  "Trap Bar Deadlift": ["Trap bar deadlifts"],
  "Bulgarian Split Squat": ["Bulgarian Split Squats", "Rear Foot Elevated Split Squat"],
  "Split Squat": ["split squats"],
  "Leg Extension Machine": ["leg extension", "seated leg extension"],
  "Leg Curl Machine": ["Hamstring Curl Machine", "hamstring curls"],
  "Leg Press": ["machine leg press"],
  "Hack Squat Machine": ["hack squat machine press"],
  "Calf Raise": [],
  "Seated Calf Raise Machine": ["seated Calf Raise"],
  "Hip Thrust": ["Barbell Hip Thrust"],
  "Walking Lunges": [],
  "Adductor Machine": [],
  // Core / misc
  "Ab Crunch Machine": ["Ab Machine"],
  "Pallof Press": ["Cable Pallof Press", "pallor press"],
  "Landmine Press": ["landmind press"],
  "Tib Raise": ["tib raises", "Tim Raise"],
  "Wall Sit": ["wall sot"],
  "Broad Jumps": ["broad jump"],
  "Bird Dogs": ["Bird Dog"],
};

const CANONICAL_BY_KEY: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [clean, variants] of Object.entries(MY_EXERCISE_GROUPS)) {
    for (const v of [clean, ...variants]) map.set(norm(v), clean);
  }
  return map;
})();

/** The clean name for an exercise, or the name as typed (trimmed) if it isn't a known variant. */
export function canonicalExerciseName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  return CANONICAL_BY_KEY.get(norm(trimmed)) ?? trimmed;
}

/** Every [variant, clean name] pair, lowercased variant first — what the one-time cleanup applied. */
export function exerciseRenamePairs(): [string, string][] {
  return [...CANONICAL_BY_KEY.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/**
 * Looser key for "same exercise" checks on names the list doesn't know yet:
 * DB/BB spelled out, punctuation and spacing ignored, plurals folded.
 * "Incline DB press" and "incline dumbbell presses" share a key.
 */
export function looseExerciseKey(name: string): string {
  return canonicalExerciseName(name)
    .toLowerCase()
    .replace(/\bdb\b/g, "dumbbell")
    .replace(/\bbb\b/g, "barbell")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join("");
}

/** Lookup key for per-exercise settings (gym toggle, setup notes). */
export function exerciseSettingKey(name: string): string {
  return looseExerciseKey(name);
}

/**
 * Whether an exercise's weights are tracked separately at each gym, before the
 * owner flips it. Machines and cables differ gym to gym; plates, barbells and
 * dumbbells weigh the same everywhere (a Smith machine is loaded with plates).
 */
export function defaultPerGym(name: string): boolean {
  const n = name.toLowerCase();
  if (/\bsmith\b|plate[- ]?loaded|\bbarbell\b|\bdumbbell\b|\bdb\b|\bkettlebell\b|\bkb\b/.test(n)) return false;
  return /\bmachine\b|\bcable\b|pulldown|pull down|pushdown|push down|leg press|hack squat|pec deck|face pull|\bpulley\b|\bselectorized\b/.test(n);
}
