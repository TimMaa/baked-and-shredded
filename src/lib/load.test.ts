import { describe, expect, it } from "vitest";
import { formatSet, howToLoad, inferLoadType, kitWeights, normalizeLoadData, normalizeWeightKits, weightsFor } from "./load";
import type { Exercise, SessionSet, WorkoutExercise } from "@/types";

const ex = (id: number, name: string, extra: Partial<Exercise> = {}) =>
  ({ id, name, description: null, tip: null, focusAreas: {}, equipment: null, unilateral: false, createdAt: "", archivedAt: null, ...extra }) as Exercise;
const set = (exerciseId: number, actualWeight: number | null, completedAt = "2026-01-01", targetUnit = "kg") =>
  ({ exerciseId, actualWeight, completedAt, targetUnit, actualReps: 10, sessionId: 1, setNumber: 1 }) as unknown as SessionSet;
const we = (id: number, exerciseId: number, targetWeight: number | null, workoutId = 1, targetUnit = "kg") =>
  ({ id, workoutId, exerciseId, targetWeight, targetUnit, sets: 3, targetReps: 10, order: 0 }) as unknown as WorkoutExercise;

describe("inferLoadType", () => {
  it("100 kg squat without equipment is weighted", () => {
    expect(inferLoadType(ex(1, "Back Squat"), [], [set(1, 100), set(1, 100)])).toBe("weighted");
  });
  it("push-ups logged at body mass recently are bodyweight, whatever came before", () => {
    const old = Array.from({ length: 40 }, () => set(1, 7.5, "2025-12-01"));
    const sets = [...old, ...[72, 72, 71, 71, 72, 72, 71, 72, 72, 72].map((w) => set(1, w, "2026-08-01"))];
    expect(inferLoadType(ex(1, "Push-Ups"), [], sets)).toBe("bodyweight");
  });
  it("45 kg dumbbell work is weighted", () => {
    expect(inferLoadType(ex(1, "Row", { equipment: ["Dumbbells"] }), [], [set(1, 45)])).toBe("weighted");
  });
  it("band in the name is band", () => {
    expect(inferLoadType(ex(1, "Band Pull-Apart"), [], [set(1, 0)])).toBe("band");
  });
  it("newest use in seconds is timed", () => {
    expect(inferLoadType(ex(1, "Plank"), [], [set(1, 45, "2026-01-01", "s")])).toBe("timed");
  });
  it("unused Exercises fall back to the name", () => {
    expect(inferLoadType(ex(1, "Kettlebell Swing"), [], [])).toBe("weighted");
    expect(inferLoadType(ex(1, "Bird-Dog"), [], [])).toBe("bodyweight");
  });
});

describe("normalizeLoadData", () => {
  it("leaves Exercises that already have a load type alone", () => {
    const r = normalizeLoadData({ exercises: [ex(1, "Band Row", { loadType: "weighted" })], workoutExercises: [we(1, 1, 5)], sessionSets: [], frozenWorkoutIds: new Set() });
    expect(r).toEqual({ exercises: [], workoutExercises: [] });
  });
  it("turns live band plans into Medium band and skips archived Workouts", () => {
    const r = normalizeLoadData({
      exercises: [ex(1, "Band Pull-Apart")],
      workoutExercises: [we(1, 1, 0, 1), we(2, 1, 0, 2)],
      sessionSets: [],
      frozenWorkoutIds: new Set([2]),
    });
    expect(r.workoutExercises).toEqual([expect.objectContaining({ id: 1, targetUnit: "band", targetWeight: 3 })]);
  });
  it("fills a missing weighted target from the latest logged weight", () => {
    const sets = [set(1, 20, "2026-01-01"), set(1, 25, "2026-02-01")];
    const r = normalizeLoadData({ exercises: [ex(1, "Goblet Squat", { equipment: ["Kettlebell"] })], workoutExercises: [we(1, 1, null)], sessionSets: sets, frozenWorkoutIds: new Set() });
    expect(r.workoutExercises[0].targetWeight).toBe(25);
  });
  it("never changes logged Sets", () => {
    const sets = [set(1, 72)];
    const copy = structuredClone(sets);
    normalizeLoadData({ exercises: [ex(1, "Push-Ups")], workoutExercises: [], sessionSets: sets, frozenWorkoutIds: new Set() });
    expect(sets).toEqual(copy);
  });
});

it("formats bodyweight Sets without the stored body mass", () => {
  expect(formatSet("kg", 12, 72, "bodyweight")).toBe("12 reps · Bodyweight");
  expect(formatSet("kg", 10, 15, "weighted")).toBe("10 reps @ 15 kg");
  expect(formatSet("band", 15, 4)).toBe("15 reps · Heavy band");
});

describe("weight kits", () => {
  const dumbbell = { equipment: "dumbbell", handle: 2.5, plates: [1.25, 2.5], fixed: [1, 2, 3] };

  it("a handle loads plates in pairs, plus the fixed weights", () => {
    expect(kitWeights(dumbbell).slice(0, 8)).toEqual([1, 2, 2.5, 3, 5, 7.5, 10, 12.5]);
    expect(kitWeights({ equipment: "barbell", handle: 20, plates: [5], fixed: [] }).slice(0, 3)).toEqual([20, 30, 40]);
    expect(kitWeights({ equipment: "kettlebell", handle: null, plates: [4], fixed: [8, 12] })).toEqual([8, 12]);
  });

  it("an Exercise uses the kits of its tags; untagged or empty uses all; no match means none", () => {
    expect(weightsFor({ equipment: ["dumbbell", "bench"] }, [dumbbell])?.[4]).toBe(5);
    expect(weightsFor({ equipment: null }, [dumbbell])?.[0]).toBe(1);
    expect(weightsFor({ equipment: [] }, [dumbbell])?.[0]).toBe(1);
    expect(weightsFor({ equipment: ["kettlebell"] }, [dumbbell])).toBeNull();
  });

  it("older or broken records are cleaned, not rejected", () => {
    expect(normalizeWeightKits(undefined)).toEqual([]);
    expect(normalizeWeightKits([{ equipment: "Dumbbells", handle: "2.5", plates: [2.5, -1, "x", 1.25], fixed: null }, { equipment: "" }, 3]))
      .toEqual([{ equipment: "dumbbell", handle: 2.5, plates: [1.25, 2.5], fixed: [] }]);
  });
});

it("unilateral targets read per side", () => {
  expect(formatSet("kg", 10, 7.5, "weighted", true)).toBe("10 reps / side @ 7.5 kg");
  expect(formatSet("kg", 12, null, "bodyweight", true)).toBe("12 reps / side · Bodyweight");
  expect(formatSet("s", 1, 30, "timed", true)).toBe("30s / side");
});

describe("how to load a weight", () => {
  const kits = [{ equipment: "dumbbell", handle: 2.5, plates: [1.25, 2.5], fixed: [1, 2, 3] }];
  const db = { equipment: ["dumbbell"] };

  it("fewest plates per end, or a fixed weight, or the bare handle", () => {
    expect(howToLoad(7.5, db, kits)).toBe("2.5 per end");
    expect(howToLoad(10, db, kits)).toBe("2.5 + 1.25 per end");
    expect(howToLoad(15, db, kits)).toBe("2.5 + 2.5 + 1.25 per end");
    expect(howToLoad(3, db, kits)).toBe("3 kg dumbbell");
    expect(howToLoad(2.5, db, kits)).toBe("dumbbell handle only");
  });

  it("nothing when no kit makes it or applies", () => {
    expect(howToLoad(8.5, db, kits)).toBeNull();
    expect(howToLoad(10, { equipment: ["kettlebell"] }, kits)).toBeNull();
    expect(howToLoad(10, db, [])).toBeNull();
  });
});
