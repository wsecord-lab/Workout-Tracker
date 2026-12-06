import { describe, expect, it } from "vitest";
import { formatCardioResult, formatCardioTarget, parseCardioInput, type CardioFields } from "./cardio";

const blank: CardioFields = {
  activity: "Incline Treadmill",
  targetMinutes: null, targetDistanceMi: null, inclinePct: null, speedMph: null, level: null,
  rounds: null, workSeconds: null, restSeconds: null, workLevel: null, restLevel: null,
  minutes: null, distanceMi: null, rpe: null, notes: null,
};

describe("parseCardioInput", () => {
  it("returns only the fields given, blanks as null", () => {
    expect(parseCardioInput({ inclinePct: "12", speedMph: "" })).toEqual({ ok: true, data: { inclinePct: 12, speedMph: null } });
  });
  it("requires an activity when adding", () => {
    expect(parseCardioInput({ targetMinutes: 40 }, { requireActivity: true }).ok).toBe(false);
  });
  it("rejects out-of-range and fractional rounds", () => {
    expect(parseCardioInput({ rpe: 11 }).ok).toBe(false);
    expect(parseCardioInput({ rounds: 2.5 }).ok).toBe(false);
    expect(parseCardioInput({ speedMph: "fast" }).ok).toBe(false);
  });
});

describe("formatting", () => {
  it("describes steady and interval plans", () => {
    expect(formatCardioTarget({ ...blank, targetMinutes: 40, targetDistanceMi: 2 })).toBe("40 min · 2 mi");
    expect(formatCardioTarget({ ...blank, rounds: 8, workSeconds: 30, restSeconds: 90 })).toBe("8 × 30s / 1:30");
  });
  it("describes what was done", () => {
    expect(formatCardioResult({ ...blank, minutes: 40, distanceMi: 2.1, inclinePct: 12, speedMph: 3, rpe: 6 })).toBe(
      "40 min · 2.1 mi · 12% @ 3.0 mph · RPE 6"
    );
    expect(formatCardioResult({ ...blank, rounds: 8, roundsDone: 5, minutes: 16 })).toBe("5/8 rounds · 16 min");
  });
});
