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
});
