import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import {
  canonicalExerciseName,
  defaultPerGym,
  exerciseRenamePairs,
  looseExerciseKey,
  MY_EXERCISE_GROUPS,
} from "./my-exercises";

describe("canonicalExerciseName", () => {
  it("folds every spelling onto one clean name", () => {
    for (const v of ["Incline DB press", "incline db bench", "Incline Dumbbell Bench Press", "  incline   dumbbell bench "]) {
      expect(canonicalExerciseName(v)).toBe("Incline Dumbbell Press");
    }
    expect(canonicalExerciseName("Row Machine")).toBe("Machine Row");
    expect(canonicalExerciseName("V Bar Seated Cable Rows")).toBe("Seated Cable Row");
    expect(canonicalExerciseName("pec fly machine")).toBe("Pec Fly Machine");
  });

  it("leaves names it doesn't know alone (just tidies spacing)", () => {
    expect(canonicalExerciseName("  Neck Flexion   Machine ")).toBe("Neck Flexion Machine");
    expect(canonicalExerciseName("Wide grip lat pulldown")).toBe("Wide grip lat pulldown");
  });

  it("never maps one spelling to two clean names", () => {
    const seen = new Map<string, string>();
    for (const [clean, variants] of Object.entries(MY_EXERCISE_GROUPS)) {
      for (const v of [clean, ...variants]) {
        const key = v.trim().toLowerCase();
        expect(seen.get(key) ?? clean).toBe(clean);
        seen.set(key, clean);
      }
    }
  });
});

describe("looseExerciseKey", () => {
  it("matches near-spellings the list doesn't know", () => {
    expect(looseExerciseKey("Cable Lateral Raises")).toBe(looseExerciseKey("cable lateral raise"));
    expect(looseExerciseKey("DB Shrug")).toBe(looseExerciseKey("Dumbbell Shrugs"));
  });
  it("keeps different movements apart", () => {
    expect(looseExerciseKey("Cable Face Pulls")).not.toBe(looseExerciseKey("Banded Face Pulls"));
    expect(looseExerciseKey("Leg Curl Machine")).not.toBe(looseExerciseKey("Lying Hamstring Curl"));
    expect(looseExerciseKey("Tricep Pushdown")).not.toBe(looseExerciseKey("Tricep Rope Pushdown"));
  });
});

describe("defaultPerGym", () => {
  it("machines and cables are per gym", () => {
    for (const n of ["Leg Extension Machine", "Seated Cable Row", "Cable Face Pulls", "Lat Pulldown", "Machine Row", "Leg Press"]) {
      expect(defaultPerGym(n)).toBe(true);
    }
  });
  it("plates, barbells and dumbbells are the same everywhere (Smith machine included)", () => {
    for (const n of ["Smith Machine Bench Press", "Incline Dumbbell Press", "Back Squat", "Barbell RDL", "Hip Thrust"]) {
      expect(defaultPerGym(n)).toBe(false);
    }
  });
});

describe("one-time cleanup migration", () => {
  it("renames exactly the pairs in MY_EXERCISE_GROUPS", () => {
    const sql = readFileSync(
      resolve(__dirname, "../../prisma/migrations/20261204120000_personal_tools/migration.sql"),
      "utf8"
    );
    const rows = [...sql.matchAll(/^\s+\('((?:[^']|'')*)', '((?:[^']|'')*)'\)/gm)].map((m) => [
      m[1].replace(/''/g, "'"),
      m[2].replace(/''/g, "'"),
    ]);
    expect(rows).toEqual(exerciseRenamePairs());
  });
});
