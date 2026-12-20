import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DB_NAME = "baked-and-shredded";

let db: typeof import("./db");
let transfer: typeof import("./dataTransfer");

beforeEach(async () => {
  vi.resetModules();
  db = await import("./db");
  transfer = await import("./dataTransfer");
});

afterEach(async () => {
  (await db.getDb()).close();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
});

const exportFile = (data: object) =>
  new File([JSON.stringify({ version: 2, exportedAt: "2026-12-13T00:00:00Z", data })], "export.json");

const validData = {
  exercises: [{ id: 7, name: "Goblet Squat", focusAreas: {}, equipment: null, unilateral: false, description: null, tip: null, createdAt: "2026-01-01" }],
  workouts: [],
  workoutExercises: [],
  sessions: [],
  sessionSets: [],
  // Older backups carry the never-written personalRecords store.
  personalRecords: [{ id: 1, exerciseId: 7, type: "weight", value: 20, sessionId: 1, achievedAt: "2026-01-01" }],
};

async function seedExercise() {
  await db.createExercise({ name: "Existing", description: null, tip: null, focusAreas: {}, equipment: null, unilateral: false, loadType: "weighted" });
}

describe("importData", () => {
  it("leaves existing data intact when a required store is missing", async () => {
    await seedExercise();
    const { sessions: _omit, ...missingSessions } = validData;

    const result = await transfer.importData(exportFile(missingSessions));

    expect(result.success).toBe(false);
    expect((await db.getAllExercises()).map((e) => e.name)).toEqual(["Existing"]);
  });

  it("leaves existing data intact when a record is malformed", async () => {
    await seedExercise();

    const result = await transfer.importData(exportFile({ ...validData, sessionSets: [{ sessionId: 1 }] }));

    expect(result.success).toBe(false);
    expect((await db.getAllExercises()).map((e) => e.name)).toEqual(["Existing"]);
  });

  it("replaces all data with a valid file", async () => {
    await seedExercise();

    const result = await transfer.importData(exportFile(validData));

    expect(result.success).toBe(true);
    expect((await db.getAllExercises()).map((e) => e.name)).toEqual(["Goblet Squat"]);
    // Older backups have no archivedAt: those Exercises must count as active.
    expect((await db.getActiveExercises()).map((e) => e.name)).toEqual(["Goblet Squat"]);
    expect((await db.getAllExercises())[0].loadType).toBe("bodyweight"); // older backup without loadType
  });

  it("restores an older backup with free-text equipment as tags", async () => {
    const result = await transfer.importData(exportFile({ ...validData, userPreferences: [{ id: 1, availableEquipment: "Dumbbells, bench" }] }));

    expect(result.success).toBe(true);
    expect((await db.getUserPreferences()).availableEquipment).toEqual(["dumbbell", "bench"]);
    expect((await db.getAllExercises())[0].equipment).toBeNull(); // untagged stays untagged
    expect((await db.getUserPreferences()).weightKits).toEqual([]); // older backup without Weight kits
    expect((await db.getUserPreferences()).switchRestSeconds).toBe(30); // … or a switch rest
  });

  it("restores Weight kits", async () => {
    const weightKits = [{ equipment: "dumbbell", handle: 2.5, plates: [1.25, 2.5], fixed: [1, 2, 3] }];
    const result = await transfer.importData(exportFile({ ...validData, userPreferences: [{ id: 1, availableEquipment: [], weightKits }] }));

    expect(result.success).toBe(true);
    expect((await db.getUserPreferences()).weightKits).toEqual(weightKits);
  });

  it("restores an older backup without generated Workouts or 'don't suggest' as templates and suggestible", async () => {
    const result = await transfer.importData(exportFile({ ...validData, workouts: [{ id: 1, name: "Push", description: null, createdAt: "", archivedAt: null }] }));

    expect(result.success).toBe(true);
    expect(db.isTemplate(await db.getWorkout(1))).toBe(true);
    expect((await db.getAllExercises())[0].noSuggest).toBeFalsy();
  });

  it("restores Sessions from an older backup without readiness, and keeps a valid one", async () => {
    const base = { workoutId: 1, totalSetsPlanned: 3, setsCompleted: 3, startedAt: "", completedAt: "", rpe: null, notes: null };
    const result = await transfer.importData(exportFile({ ...validData, sessions: [{ id: 1, ...base }, { id: 2, ...base, readiness: "rough" }, { id: 3, ...base, readiness: "meh" }] }));

    expect(result.success).toBe(true);
    expect((await db.getAllSessions()).map((s) => s.readiness)).toEqual([null, "rough", null]);
    expect((await db.getAllSessions()).map((s) => s.feedback)).toEqual([{}, {}, {}]); // older backup without feedback
  });

  it("restores feedback, dropping values the app doesn't know", async () => {
    const base = { workoutId: 1, totalSetsPlanned: 3, setsCompleted: 3, startedAt: "", completedAt: "", rpe: null, notes: null, readiness: null };
    const result = await transfer.importData(exportFile({ ...validData, sessions: [{ id: 1, ...base, feedback: { 2: "hard", 3: "meh", x: "easy" } }] }));

    expect(result.success).toBe(true);
    expect((await db.getAllSessions())[0].feedback).toEqual({ 2: "hard" });
  });

  it("rejects a file with a unit the app doesn't know", async () => {
    await seedExercise();
    const bad = { ...validData, workoutExercises: [{ id: 1, workoutId: 1, exerciseId: 7, sets: 3, targetReps: 10, targetWeight: 5, targetUnit: "lbs", order: 0 }] };

    const result = await transfer.importData(exportFile(bad));

    expect(result.success).toBe(false);
    expect((await db.getAllExercises()).map((e) => e.name)).toEqual(["Existing"]);
  });

  it("infers a load type again when the stored one is unknown", async () => {
    const data = { ...validData, exercises: [{ ...validData.exercises[0], name: "Kettlebell Swing", loadType: "heavy" }] };

    expect((await transfer.importData(exportFile(data))).success).toBe(true);
    expect((await db.getAllExercises())[0].loadType).toBe("weighted");
  });
});
