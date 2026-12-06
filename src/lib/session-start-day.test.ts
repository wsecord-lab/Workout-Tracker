import { describe, expect, it } from "vitest";
import { moveToStartDay, startDayToSend } from "./session-start-day";

describe("startDayToSend", () => {
  it("is null when started on the planned day or not started", () => {
    expect(startDayToSend(new Date(2026, 11, 4, 12), new Date(2026, 11, 4, 7))).toBeNull();
    expect(startDayToSend(new Date(2026, 11, 4, 12), null)).toBeNull();
  });
  it("is the local start day when it differs", () => {
    expect(startDayToSend(new Date(2026, 11, 3, 12), new Date(2026, 11, 4, 23, 50))).toBe("2026-12-04");
  });
});

describe("moveToStartDay", () => {
  const date = new Date(2026, 11, 3, 12);
  const startedAt = new Date(2026, 11, 4, 18);
  it("moves to local noon of the start day and remembers the planned day", () => {
    expect(moveToStartDay({ date, startedAt, plannedDate: null, startedDateKey: "2026-12-04" })).toEqual({
      date: new Date(2026, 11, 4, 12),
      plannedDate: date,
    });
  });
  it("keeps the original planned day across repeat moves", () => {
    const original = new Date(2026, 11, 1, 12);
    expect(moveToStartDay({ date, startedAt, plannedDate: original, startedDateKey: "2026-12-04" })?.plannedDate).toBe(original);
  });
  it("ignores a day that isn't near the real start time", () => {
    expect(moveToStartDay({ date, startedAt, plannedDate: null, startedDateKey: "2026-12-20" })).toBeNull();
    expect(moveToStartDay({ date, startedAt, plannedDate: null, startedDateKey: "junk" })).toBeNull();
    expect(moveToStartDay({ date, startedAt: null, plannedDate: null, startedDateKey: "2026-12-04" })).toBeNull();
  });
});
