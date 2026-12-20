import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, expect, it, vi } from "vitest";

const DB_NAME = "baked-and-shredded";
const STORES = ["exercises", "workouts", "workoutExercises", "sessions", "sessionSets", "activities", "personalRecords", "userPreferences"];

afterEach(async () => {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
});

it("v4 migration marks existing Exercises as not archived", async () => {
  // A v3 database with an Exercise saved before archivedAt existed.
  const v3 = await openDB(DB_NAME, 3, {
    upgrade(db) {
      for (const name of STORES) db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
    },
  });
  await v3.add("exercises", { name: "Goblet Squat", focusAreas: {}, unilateral: false, createdAt: "2025-09-05" });
  v3.close();

  vi.resetModules();
  const db = await import("./db");
  const [exercise] = await db.getAllExercises();

  expect(exercise.archivedAt).toBeNull();
  expect(await db.getActiveExercises()).toHaveLength(1);
  (await db.getDb()).close();
});

it("v5 migration gives every Exercise a load type without touching Sets", async () => {
  const v4 = await openDB(DB_NAME, 4, {
    upgrade(db) {
      for (const name of STORES) db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
    },
  });
  await v4.add("exercises", { id: 1, name: "Push-Ups", focusAreas: {}, unilateral: false, archivedAt: null, createdAt: "" });
  await v4.add("exercises", { id: 2, name: "Band Pull-Apart", focusAreas: {}, unilateral: false, archivedAt: null, createdAt: "" });
  await v4.add("workouts", { id: 1, name: "Push", archivedAt: null });
  await v4.add("workoutExercises", { id: 1, workoutId: 1, exerciseId: 2, targetUnit: "kg", targetWeight: 0, sets: 3, targetReps: 15 });
  await v4.add("sessionSets", { id: 1, exerciseId: 1, targetUnit: "kg", actualWeight: 72, completedAt: "2026-01-01" });
  v4.close();

  vi.resetModules();
  const db = await import("./db");
  const exercises = await db.getAllExercises();
  expect(Object.fromEntries(exercises.map((e) => [e.name, e.loadType]))).toEqual({ "Push-Ups": "bodyweight", "Band Pull-Apart": "band" });
  const conn = await db.getDb();
  expect(await conn.get("workoutExercises", 1)).toMatchObject({ targetUnit: "band", targetWeight: 3 });
  expect(await conn.get("sessionSets", 1)).toMatchObject({ targetUnit: "kg", actualWeight: 72 });
  conn.close();
});

it("v6 migration turns free-text equipment into tags and drops personalRecords", async () => {
  const v5 = await openDB(DB_NAME, 5, {
    upgrade(db) {
      for (const name of STORES) db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
    },
  });
  await v5.add("userPreferences", { id: 1, availableEquipment: "Dumbbells, resistance bands\npull-up bar" });
  v5.close();

  vi.resetModules();
  const db = await import("./db");
  const conn = await db.getDb();
  expect((await conn.get("userPreferences", 1)).availableEquipment).toEqual(["dumbbell", "resistance band", "pull-up bar"]);
  expect(conn.objectStoreNames.contains("personalRecords" as never)).toBe(false);
  conn.close();
});

it("v7 migration marks Workouts as not generated and Exercises as suggestible", async () => {
  const v6 = await openDB(DB_NAME, 6, {
    upgrade(db) {
      for (const name of STORES.filter((s) => s !== "personalRecords")) db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
    },
  });
  await v6.add("workouts", { id: 1, name: "Push", archivedAt: null, createdAt: "" });
  await v6.add("exercises", { id: 1, name: "Push-Ups", focusAreas: {}, unilateral: false, archivedAt: null, loadType: "bodyweight", createdAt: "" });
  v6.close();

  vi.resetModules();
  const db = await import("./db");
  expect(await db.getWorkout(1)).toMatchObject({ generatedAt: null });
  expect(db.isTemplate(await db.getWorkout(1))).toBe(true);
  expect(await db.getExercise(1)).toMatchObject({ noSuggest: false });
  (await db.getDb()).close();
});

it("v8 migration gives older Sessions no readiness", async () => {
  const v7 = await openDB(DB_NAME, 7, {
    upgrade(db) {
      for (const name of STORES.filter((s) => s !== "personalRecords")) db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
    },
  });
  await v7.add("sessions", { id: 1, workoutId: 1, totalSetsPlanned: 3, setsCompleted: 3, startedAt: "", completedAt: "", rpe: null, notes: null });
  v7.close();

  vi.resetModules();
  const db = await import("./db");
  const conn = await db.getDb();
  expect(await conn.get("sessions", 1)).toMatchObject({ readiness: null, setsCompleted: 3 });
  conn.close();
});

it("v9 migration gives older Sessions no feedback, and feedback can be given", async () => {
  const v8 = await openDB(DB_NAME, 8, {
    upgrade(db) {
      for (const name of STORES.filter((s) => s !== "personalRecords")) db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
    },
  });
  await v8.add("sessions", { id: 1, workoutId: 1, totalSetsPlanned: 3, setsCompleted: 3, startedAt: "", completedAt: "", rpe: null, notes: null, readiness: null });
  v8.close();

  vi.resetModules();
  const db = await import("./db");
  const conn = await db.getDb();
  expect(await conn.get("sessions", 1)).toMatchObject({ feedback: {}, readiness: null });
  await db.setExerciseFeedback(1, 7, "hard");
  await db.setExerciseFeedback(1, 8, "easy");
  await db.setExerciseFeedback(1, 7, "right"); // tapping again replaces it
  expect((await conn.get("sessions", 1))?.feedback).toEqual({ 7: "right", 8: "easy" });
  conn.close();
});
