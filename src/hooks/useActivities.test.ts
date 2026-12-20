import { describe, it, expect } from "vitest";
import { recentActivities } from "./useActivities";
import type { Activity } from "@/types";

const act = (name: string, day: number): Activity => ({
  name, durationMinutes: 60, muscleGroups: {}, performedAt: `2026-12-${String(day).padStart(2, "0")}T18:00:00.000Z`, notes: null,
});

describe("recentActivities", () => {
  it("keeps the last 4 distinct names, most recent first, ignoring case", () => {
    const all = [act("Football", 20), act("Yoga", 19), act("football ", 18), act("Run", 17), act("Climb", 16), act("Swim", 15)];
    expect(recentActivities(all).map((a) => [a.name, a.performedAt.slice(8, 10)])).toEqual([
      ["Football", "20"], ["Yoga", "19"], ["Run", "17"], ["Climb", "16"],
    ]);
  });
});
