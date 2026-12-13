import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Local (not UTC) calendar date as "YYYY-MM-DD" — safe for day-bucketing across timezones. */
export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Whole local calendar days between `date` and `now` (yesterday 23:00 → 1 at 08:00 today). For labels; use hours for durations. */
export function calendarDaysAgo(date: Date | string, now: Date | number = Date.now()): number {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // round, not floor: a calendar day is 23 or 25 hours across DST changes
  return Math.round((midnight(new Date(now)) - midnight(new Date(date))) / 86400000);
}

/** Converts a "YYYY-MM-DD" local date key to an ISO timestamp at local noon, avoiding UTC-boundary day shifts. */
export function localDateKeyToISO(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).toISOString();
}

/** Formats a kg-unit target weight, making an unset weight explicit rather than silently omitting it. */
export function formatTargetWeight(targetWeight: number | null): string {
  return targetWeight == null ? "No target weight" : `${targetWeight} kg`;
}
