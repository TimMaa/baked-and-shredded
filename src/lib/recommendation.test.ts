import { describe, expect, it } from "vitest";
import { rankWorkouts, type WorkoutCandidate } from "./recommendation";
import { calendarDaysAgo } from "./utils";
import type { MuscleRecovery } from "./recovery";

const recovery = (statuses: Record<string, MuscleRecovery["status"]>): MuscleRecovery[] =>
  Object.entries(statuses).map(([group, status]) => ({ group, status, load: 0, hoursSinceWorked: null, sources: [] }));

const legs: WorkoutCandidate = { id: 1, name: "Legs", exercises: [{ focusAreas: { Quads: 5, Glutes: 4 }, sets: 4 }], lastDoneDaysAgo: 2 };
const upper: WorkoutCandidate = { id: 2, name: "Upper", exercises: [{ focusAreas: { Chest: 5, Triceps: 3 }, sets: 4 }], lastDoneDaysAgo: 2 };

describe("rankWorkouts", () => {
  it("prefers the Workout whose muscle groups are fresh", () => {
    const ranked = rankWorkouts([legs, upper], recovery({ Quads: "fatigued", Glutes: "fatigued", Chest: "fresh", Triceps: "fresh" }));
    expect(ranked[0].workoutName).toBe("Upper");
    expect(ranked[0].reason).toBe("Chest and Triceps are fresh. Last done 2 days ago.");
  });

  it("breaks ties by how long ago a Workout was done", () => {
    const ranked = rankWorkouts([legs, { ...upper, lastDoneDaysAgo: 9 }], recovery({}));
    expect(ranked[0].workoutName).toBe("Upper");
  });

  it("mentions muscle groups that are still recovering", () => {
    const [only] = rankWorkouts([legs], recovery({ Quads: "recovering", Glutes: "fresh" }));
    expect(only.reason).toBe("Glutes is fresh, Quads still recovering. Last done 2 days ago.");
  });

  it("treats a never-done Workout as maximally due", () => {
    const ranked = rankWorkouts([legs, { ...upper, lastDoneDaysAgo: null }], recovery({}));
    expect(ranked[0].workoutName).toBe("Upper");
    expect(ranked[0].reason).toMatch(/Not done yet\.$/);
  });

  it("says 'yesterday' for a Session late last night, checked early this morning", () => {
    const daysAgo = calendarDaysAgo(new Date(2026, 11, 12, 23, 0), new Date(2026, 11, 13, 8, 0));
    const [only] = rankWorkouts([{ ...legs, lastDoneDaysAgo: daysAgo }], recovery({}));
    expect(only.reason).toMatch(/Last done yesterday\.$/);
  });
});
