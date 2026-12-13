import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Matches the DB_NAME constant in ./db.
const DB_NAME = "baked-and-shredded";

async function loadDb() {
  // db.ts memoizes its IndexedDB connection in a module-level singleton
  // (`dbPromise`). Reset the module registry so each test gets a fresh
  // singleton, paired with deleting the underlying fake-indexeddb database
  // in afterEach so tests don't see state left behind by earlier tests.
  vi.resetModules();
  return import("./db");
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error as Error);
    req.onblocked = () => resolve();
  });
}

let db: Awaited<ReturnType<typeof loadDb>>;

beforeEach(async () => {
  db = await loadDb();
});

afterEach(async () => {
  const conn = await db.getDb();
  conn.close();
  await deleteDatabase();
});

describe("createSession", () => {
  it("does not create a second Active Session for the same workout", async () => {
    const first = await db.createSession(1, 10);
    expect(first.status).toBe("created");

    const second = await db.createSession(1, 10);
    expect(second.status).toBe("conflict");
    if (second.status !== "conflict") throw new Error("expected conflict");
    expect(second.session.workoutId).toBe(1);
    expect(second.session.totalSetsPlanned).toBe(10);
    expect(second.session.completedAt).toBeNull();

    const all = await db.getAllSessions();
    expect(all).toHaveLength(1);
  });

  it("does not create a second Active Session for a different workout", async () => {
    const first = await db.createSession(1, 10);
    if (first.status !== "created") throw new Error("expected created");

    const second = await db.createSession(2, 5);
    expect(second.status).toBe("conflict");
    if (second.status !== "conflict") throw new Error("expected conflict");
    expect(second.session.id).toBe(first.sessionId);
    expect(second.session.workoutId).toBe(1);

    const all = await db.getAllSessions();
    expect(all).toHaveLength(1);
    expect(all[0].workoutId).toBe(1);
  });

  it("allows starting a new session once the Active Session completes", async () => {
    const first = await db.createSession(1, 10);
    if (first.status !== "created") throw new Error("expected created");
    await db.completeSession(first.sessionId, 10);

    const second = await db.createSession(2, 5);
    expect(second.status).toBe("created");

    const all = await db.getAllSessions();
    expect(all).toHaveLength(2);
  });
});

const exerciseInput = (name: string) => ({
  name, description: null, tip: null, focusAreas: {}, equipment: null, unilateral: false, loadType: "weighted" as const,
});

async function logCompletedSession(workoutId: number, workoutExerciseId: number, exerciseId: number, reps: number) {
  const created = await db.createSession(workoutId, 1);
  if (created.status !== "created") throw new Error("expected created");
  await db.logSessionSet({
    sessionId: created.sessionId, workoutExerciseId, exerciseId, setNumber: 1,
    targetReps: reps, targetWeight: 10, targetUnit: "kg", actualReps: reps, actualWeight: 10, status: "expected",
  });
  await db.completeSession(created.sessionId, 1);
  return created.sessionId;
}

describe("getRecentPerformances", () => {
  it("returns an Exercise's history across Workouts, newest first, ignoring the Active Session", async () => {
    const squat = await db.createExercise(exerciseInput("Goblet Squat"));
    const workoutA = await db.createWorkout({ name: "A", description: null });
    const workoutB = await db.createWorkout({ name: "B", description: null });
    const weA = await db.addWorkoutExercise({ workoutId: workoutA, exerciseId: squat, sets: 1, targetReps: 10, targetWeight: 10, targetUnit: "kg", orderIndex: 0 });
    const weB = await db.addWorkoutExercise({ workoutId: workoutB, exerciseId: squat, sets: 1, targetReps: 12, targetWeight: 10, targetUnit: "kg", orderIndex: 0 });

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    const first = await logCompletedSession(workoutA, weA, squat, 10);
    vi.setSystemTime(new Date("2026-12-05T10:00:00Z"));
    const second = await logCompletedSession(workoutB, weB, squat, 12);
    vi.useRealTimers();
    const active = await db.createSession(workoutA, 1);
    if (active.status !== "created") throw new Error("expected created");
    await db.logSessionSet({
      sessionId: active.sessionId, workoutExerciseId: weA, exerciseId: squat, setNumber: 1,
      targetReps: 10, targetWeight: 10, targetUnit: "kg", actualReps: 8, actualWeight: 10, status: "deviation",
    });

    const performances = await db.getRecentPerformances(squat);

    expect(performances.map((p) => p.sessionId)).toEqual([second, first]);
    expect(performances[0].sets[0].actualReps).toBe(12);
  });
});

describe("deleteExercise", () => {
  it("archives an Exercise with history, keeps it in archived Workouts and removes it from active ones", async () => {
    const squat = await db.createExercise(exerciseInput("Goblet Squat"));
    const oldWorkout = await db.createWorkout({ name: "Old", description: null });
    const current = await db.createWorkout({ name: "Current", description: null });
    const weOld = await db.addWorkoutExercise({ workoutId: oldWorkout, exerciseId: squat, sets: 1, targetReps: 10, targetWeight: 10, targetUnit: "kg", orderIndex: 0 });
    await db.addWorkoutExercise({ workoutId: current, exerciseId: squat, sets: 1, targetReps: 10, targetWeight: 10, targetUnit: "kg", orderIndex: 0 });
    await logCompletedSession(oldWorkout, weOld, squat, 10);
    await db.deleteWorkout(oldWorkout); // archived: has a Session

    await db.deleteExercise(squat);

    expect((await db.getExercise(squat))?.archivedAt).toBeTruthy();
    expect(await db.getActiveExercises()).toEqual([]);
    expect(await db.getWorkoutExercises(current)).toEqual([]);
    expect((await db.getWorkoutExercises(oldWorkout)).map((we) => we.id)).toEqual([weOld]);
  });

  it("deletes an Exercise without history", async () => {
    const id = await db.createExercise(exerciseInput("Unused"));
    await db.deleteExercise(id);
    expect(await db.getExercise(id)).toBeUndefined();
  });
});

describe("deleteWorkout", () => {
  it("hard-deletes a Workout without Sessions, including its Workout Exercises", async () => {
    const ex = await db.createExercise(exerciseInput("Row"));
    const w = await db.createWorkout({ name: "Unused", description: null });
    await db.addWorkoutExercise({ workoutId: w, exerciseId: ex, sets: 1, targetReps: 10, targetWeight: 10, targetUnit: "kg", orderIndex: 0 });

    await db.deleteWorkout(w);

    expect(await db.getWorkout(w)).toBeUndefined();
    expect(await db.getWorkoutExercises(w)).toEqual([]);
  });
});

describe("updateExercise", () => {
  it("moves live plans to the new load type's unit and leaves archived ones and Sets alone", async () => {
    const exerciseId = await db.createExercise({ ...exerciseInput("Mini Band Walk"), loadType: "bodyweight" });
    const live = await db.createWorkout({ name: "Live", description: null });
    const old = await db.createWorkout({ name: "Old", description: null });
    await db.addWorkoutExercise({ workoutId: live, exerciseId, sets: 3, targetReps: 12, targetWeight: 72, targetUnit: "kg", orderIndex: 0 });
    await db.addWorkoutExercise({ workoutId: old, exerciseId, sets: 3, targetReps: 12, targetWeight: 72, targetUnit: "kg", orderIndex: 0 });
    const conn = await db.getDb();
    await conn.put("workouts", { ...(await conn.get("workouts", old))!, archivedAt: "2026-12-01" });

    const ex = (await db.getExercise(exerciseId))!;
    await db.updateExercise({ ...ex, loadType: "band" });

    const plans = await conn.getAllFromIndex("workoutExercises", "byExercise", exerciseId);
    expect(plans.map((p) => `${p.workoutId}:${p.targetUnit}:${p.targetWeight}`).sort()).toEqual([`${live}:band:3`, `${old}:kg:72`].sort());
  });
});


describe("Generated Workouts (ADR 0006)", () => {
  async function setup() {
    const exerciseId = await db.createExercise({ name: "Row", description: null, tip: null, focusAreas: {}, equipment: [], unilateral: false, loadType: "weighted" });
    const templateId = await db.createWorkout({ name: "Pull", description: null });
    const generatedId = await db.createWorkout({ name: "Built session", description: null, generatedAt: "2026-12-13T10:00:00Z" });
    for (const workoutId of [templateId, generatedId]) {
      await db.addWorkoutExercise({ workoutId, exerciseId, sets: 3, targetReps: 10, targetWeight: 20, targetUnit: "kg", orderIndex: 0 });
    }
    return { exerciseId, templateId, generatedId };
  }

  it("are not templates and stay frozen when an Exercise changes or goes", async () => {
    const { exerciseId, templateId, generatedId } = await setup();
    expect(db.isTemplate(await db.getWorkout(templateId))).toBe(true);
    expect(db.isTemplate(await db.getWorkout(generatedId))).toBe(false);

    await db.updateExercise({ ...(await db.getExercise(exerciseId))!, loadType: "band" });
    expect((await db.getWorkoutExercises(templateId))[0].targetUnit).toBe("band");
    expect((await db.getWorkoutExercises(generatedId))[0].targetUnit).toBe("kg");

    await db.deleteExercise(exerciseId);
    expect(await db.getWorkoutExercises(templateId)).toHaveLength(0);
    expect(await db.getWorkoutExercises(generatedId)).toHaveLength(1);
  });

  it("a Session ended without Sets is deleted with its Generated Workout; a saved Workout stays", async () => {
    const { templateId, generatedId } = await setup();
    for (const workoutId of [generatedId, templateId]) {
      const started = await db.createSession(workoutId, 3);
      if (started.status !== "created") throw new Error("not created");
      await db.discardSession(started.sessionId);
    }
    expect(await db.getAllSessions()).toHaveLength(0);
    expect(await db.getWorkout(generatedId)).toBeUndefined();
    expect(await db.getWorkoutExercises(generatedId)).toHaveLength(0);
    expect(await db.getWorkout(templateId)).toBeDefined();
  });

  it("Save as workout turns a Generated Workout into a named template", async () => {
    const { generatedId } = await setup();
    await db.saveAsWorkout(generatedId, "Pull B");
    const w = await db.getWorkout(generatedId);
    expect(w).toMatchObject({ name: "Pull B", generatedAt: null });
    expect(db.isTemplate(w)).toBe(true);
  });
});
