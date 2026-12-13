import { expect, it } from "vitest";
import { calendarDaysAgo } from "./utils";

it("counts calendar days, not 24-hour blocks", () => {
  const lateLastNight = new Date(2026, 11, 12, 23, 0);
  const thisMorning = new Date(2026, 11, 13, 8, 0);
  expect(calendarDaysAgo(lateLastNight, thisMorning)).toBe(1);
  expect(calendarDaysAgo(new Date(2026, 11, 13, 0, 5), thisMorning)).toBe(0);
  expect(calendarDaysAgo(new Date(2026, 11, 6, 9, 0), thisMorning)).toBe(7);
});
