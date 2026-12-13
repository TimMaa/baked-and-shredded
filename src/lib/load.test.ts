import { describe, expect, it } from "vitest";
import { formatSet, inferLoadType, normalizeLoadData } from "./load";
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
    const r = normalizeLoadData({ exercises: [ex(1, "Band Row", { loadType: "weighted" })], workoutExercises: [we(1, 1, 5)], sessionSets: [], archivedWorkoutIds: new Set() });
    expect(r).toEqual({ exercises: [], workoutExercises: [] });
  });
  it("turns live band plans into Medium band and skips archived Workouts", () => {
    const r = normalizeLoadData({
      exercises: [ex(1, "Band Pull-Apart")],
      workoutExercises: [we(1, 1, 0, 1), we(2, 1, 0, 2)],
      sessionSets: [],
      archivedWorkoutIds: new Set([2]),
    });
    expect(r.workoutExercises).toEqual([expect.objectContaining({ id: 1, targetUnit: "band", targetWeight: 3 })]);
  });
  it("fills a missing weighted target from the latest logged weight", () => {
    const sets = [set(1, 20, "2026-01-01"), set(1, 25, "2026-02-01")];
    const r = normalizeLoadData({ exercises: [ex(1, "Goblet Squat", { equipment: ["Kettlebell"] })], workoutExercises: [we(1, 1, null)], sessionSets: sets, archivedWorkoutIds: new Set() });
    expect(r.workoutExercises[0].targetWeight).toBe(25);
  });
  it("never changes logged Sets", () => {
    const sets = [set(1, 72)];
    const copy = structuredClone(sets);
    normalizeLoadData({ exercises: [ex(1, "Push-Ups")], workoutExercises: [], sessionSets: sets, archivedWorkoutIds: new Set() });
    expect(sets).toEqual(copy);
  });
});

it("formats bodyweight Sets without the stored body mass", () => {
  expect(formatSet("kg", 12, 72, "bodyweight")).toBe("12 reps · Bodyweight");
  expect(formatSet("kg", 10, 15, "weighted")).toBe("10 reps @ 15 kg");
  expect(formatSet("band", 15, 4)).toBe("15 reps · Heavy band");
});
