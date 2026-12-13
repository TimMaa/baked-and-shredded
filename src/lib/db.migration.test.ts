import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, expect, it, vi } from "vitest";

const DB_NAME = "baked-and-shredded";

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
      db.createObjectStore("exercises", { keyPath: "id", autoIncrement: true });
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
