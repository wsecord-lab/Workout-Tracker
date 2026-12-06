import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ prisma: {} }));

import { cleanRest, planGroupsAndRest } from "./data";

describe("planGroupsAndRest", () => {
  it("keeps rest on plain exercises", () => {
    const out = planGroupsAndRest([{ name: "Squat", restSeconds: 180 }, { name: "RDL" }]);
    expect(out).toEqual([
      { groupId: null, restSeconds: 180 },
      { groupId: null, restSeconds: null },
    ]);
  });

  it("puts exercises with the same label in one superset with the longest rest", () => {
    const out = planGroupsAndRest([
      { name: "Incline DB Press", superset: "A", restSeconds: 90 },
      { name: "Lat Pulldown", superset: "a" },
      { name: "Machine Row", superset: "B", restSeconds: 60 },
      { name: "Pec Fly", superset: "B", restSeconds: 75 },
    ]);
    expect(out[0].groupId).toBeTruthy();
    expect(out[0].groupId).toBe(out[1].groupId);
    expect(out[2].groupId).toBe(out[3].groupId);
    expect(out[0].groupId).not.toBe(out[2].groupId);
    expect(out.map((o) => o.restSeconds)).toEqual([90, 90, 75, 75]);
  });

  it("ignores a label used only once", () => {
    expect(planGroupsAndRest([{ name: "Curl", superset: "C", restSeconds: 60 }])).toEqual([
      { groupId: null, restSeconds: 60 },
    ]);
  });

  it("rejects bad rest values", () => {
    expect(() => planGroupsAndRest([{ name: "Squat", restSeconds: 2 }])).toThrow(/restSeconds/);
    expect(cleanRest(0)).toBeNull();
  });
});
