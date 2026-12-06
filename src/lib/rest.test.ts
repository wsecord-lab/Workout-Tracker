import { describe, expect, it } from "vitest";
import {
  cleanRestSeconds,
  formatRest,
  resolveGroupRest,
  resolveRest,
  restAfterCheck,
  restHistoryKey,
  type RestExercise,
} from "./rest";

const sets = (done: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({ done: i < done }));

function ex(id: string, over: Partial<RestExercise> = {}): RestExercise {
  return { id, name: id, groupId: null, restSeconds: null, sets: sets(0, 3), ...over };
}

describe("formatRest", () => {
  it("formats short rests in seconds and longer ones in minutes", () => {
    expect(formatRest(45)).toBe("45s");
    expect(formatRest(60)).toBe("1m");
    expect(formatRest(90)).toBe("90s");
    expect(formatRest(120)).toBe("2m");
    expect(formatRest(150)).toBe("2m 30s");
    expect(formatRest(300)).toBe("5m");
  });
});

describe("cleanRestSeconds", () => {
  it("treats blank and zero as no plan", () => {
    expect(cleanRestSeconds(null)).toEqual({ ok: true, seconds: null });
    expect(cleanRestSeconds("")).toEqual({ ok: true, seconds: null });
    expect(cleanRestSeconds(0)).toEqual({ ok: true, seconds: null });
  });
  it("accepts whole seconds in range, including numeric strings", () => {
    expect(cleanRestSeconds(90)).toEqual({ ok: true, seconds: 90 });
    expect(cleanRestSeconds("180")).toEqual({ ok: true, seconds: 180 });
  });
  it("rejects fractions and out-of-range values", () => {
    expect(cleanRestSeconds(90.5).ok).toBe(false);
    expect(cleanRestSeconds(2).ok).toBe(false);
    expect(cleanRestSeconds(901).ok).toBe(false);
    expect(cleanRestSeconds("abc").ok).toBe(false);
  });
});

describe("resolveRest", () => {
  it("prefers the planned rest", () => {
    expect(resolveRest({ name: "Squat", restSeconds: 180 }, { squat: 120 })).toEqual({
      seconds: 180,
      source: "planned",
    });
  });
  it("falls back to last time for the same lift, matching loosely", () => {
    const last = { [restHistoryKey("Incline DB Press")]: 120 };
    expect(resolveRest({ name: "incline dumbbell press", restSeconds: null }, last)).toEqual({
      seconds: 120,
      source: "last",
    });
  });
  it("uses the default when nothing is known", () => {
    expect(resolveRest({ name: "Squat", restSeconds: null }, {}, 75)).toEqual({ seconds: 75, source: "default" });
  });
});

describe("restAfterCheck", () => {
  it("rests for the exercise's own time when it's not in a superset", () => {
    const list = [ex("Squat", { restSeconds: 180, sets: sets(1, 3) })];
    expect(restAfterCheck(list, "Squat", {})).toEqual({
      kind: "rest",
      seconds: 180,
      source: "planned",
      exerciseIds: ["Squat"],
      label: "Squat",
    });
  });

  it("goes straight to the next exercise mid-round in a superset", () => {
    const list = [
      ex("A", { groupId: "g", restSeconds: 90, sets: sets(1, 3) }),
      ex("B", { groupId: "g", restSeconds: 90, sets: sets(0, 3) }),
    ];
    expect(restAfterCheck(list, "A", {})).toEqual({ kind: "next", nextExerciseId: "B", nextName: "B" });
  });

  it("starts the round's rest once every exercise has done the round", () => {
    const list = [
      ex("A", { groupId: "g", restSeconds: 90, sets: sets(1, 3) }),
      ex("B", { groupId: "g", restSeconds: 90, sets: sets(1, 3) }),
    ];
    expect(restAfterCheck(list, "B", {})).toMatchObject({ kind: "rest", seconds: 90, exerciseIds: ["A", "B"], label: "Superset" });
  });

  it("works when the superset is done out of order", () => {
    const list = [
      ex("A", { groupId: "g", sets: sets(1, 3) }),
      ex("B", { groupId: "g", sets: sets(2, 3) }),
    ];
    // B is a round ahead: after B's 2nd set, A still owes round 2.
    expect(restAfterCheck(list, "B", {})).toEqual({ kind: "next", nextExerciseId: "A", nextName: "A" });
  });

  it("doesn't wait on an exercise that has fewer sets than the round", () => {
    const list = [
      ex("A", { groupId: "g", sets: sets(2, 2) }),
      ex("B", { groupId: "g", sets: sets(3, 3) }),
    ];
    expect(restAfterCheck(list, "B", {})).toMatchObject({ kind: "rest" });
  });

  it("ignores exercises outside the superset", () => {
    const list = [
      ex("Squat", { sets: sets(0, 3) }),
      ex("A", { groupId: "g", sets: sets(1, 3) }),
      ex("B", { groupId: "g", sets: sets(1, 3) }),
    ];
    expect(restAfterCheck(list, "B", {})).toMatchObject({ kind: "rest", exerciseIds: ["A", "B"] });
  });

  it("returns null for an unknown exercise", () => {
    expect(restAfterCheck([], "nope", {})).toBeNull();
  });
});

describe("resolveGroupRest", () => {
  it("uses the longest planned rest in the group", () => {
    const members = [ex("A", { restSeconds: 60 }), ex("B", { restSeconds: 90 }), ex("C")];
    expect(resolveGroupRest(members, {})).toEqual({ seconds: 90, source: "planned" });
  });
  it("falls back to last time, then the default", () => {
    expect(resolveGroupRest([ex("A"), ex("B")], { [restHistoryKey("B")]: 75 })).toEqual({ seconds: 75, source: "last" });
    expect(resolveGroupRest([ex("A"), ex("B")], {}, 90)).toEqual({ seconds: 90, source: "default" });
  });
});
