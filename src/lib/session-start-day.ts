import { parseCalendarDateKeyToLocalNoon } from "@/lib/calendar-date";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The browser-side half: local YYYY-MM-DD of a moment. */
export function localDateKey(d: Date | string): string {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

/**
 * The day to send when finishing: the local day the workout was started, but
 * only when it differs from the day it's filed under. Null = leave it.
 */
export function startDayToSend(sessionDate: Date | string, startedAt: Date | string | null): string | null {
  if (!startedAt) return null;
  const started = localDateKey(startedAt);
  return started === localDateKey(sessionDate) ? null : started;
}

/**
 * Server side: the date change for a finished workout that was started on a
 * different day than planned. The planned day is kept in plannedDate (first
 * move only), so the move is visible and reversible. Null = no change.
 *
 * The day comes from the browser (it knows the athlete's time zone); it must be
 * within a day of the real start time, so a bad value can't fling a workout
 * anywhere else.
 */
export function moveToStartDay(args: {
  date: Date;
  startedAt: Date | null;
  plannedDate: Date | null;
  startedDateKey: string | null;
}): { date: Date; plannedDate: Date } | null {
  if (!args.startedAt || !args.startedDateKey) return null;
  const target = parseCalendarDateKeyToLocalNoon(args.startedDateKey);
  if (!target) return null;
  if (Math.abs(target.getTime() - args.startedAt.getTime()) > 1.5 * DAY_MS) return null;
  if (target.getTime() === args.date.getTime()) return null;
  return { date: target, plannedDate: args.plannedDate ?? args.date };
}
