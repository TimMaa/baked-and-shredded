import { openDB, type IDBPDatabase } from "idb";
import { FEEDBACK } from "@/types";
import type {
  Exercise,
  Workout,
  WorkoutExercise,
  Session,
  SessionSet,
  Activity,
  UserPreferences,
  Readiness,
  Feedback,
} from "@/types";
import { normalizeLoadData, planForLoadType } from "@/lib/load";
import { normalizeEquipment, parseEquipmentText } from "@/lib/equipment";
import { normalizeWeightKits } from "@/lib/load";

interface BakedDB {
  exercises: {
    key: number;
    value: Exercise;
  };
  workouts: {
    key: number;
    value: Workout;
  };
  workoutExercises: {
    key: number;
    value: WorkoutExercise;
    indexes: { byWorkout: number; byExercise: number };
  };
  sessions: {
    key: number;
    value: Session;
    indexes: { byWorkout: number; byStartedAt: string };
  };
  sessionSets: {
    key: number;
    value: SessionSet;
    indexes: { bySession: number; byExercise: number };
  };
  activities: {
    key: number;
    value: Activity;
    indexes: { byPerformedAt: string };
  };
  userPreferences: {
    key: number;
    value: UserPreferences;
  };
}

const DB_NAME = "baked-and-shredded";
const DB_VERSION = 9;

let dbPromise: Promise<IDBPDatabase<BakedDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<BakedDB>> {
  if (!dbPromise) {
    let opened = false;
    dbPromise = openDB<BakedDB>(DB_NAME, DB_VERSION, {
      // A newer version waits for this (older) page's connection: reload, which closes it and loads the new code.
      // Without this, a second open copy of the app keeps the new one hanging with no error (v1.8.0, blank screen).
      blocking() {
        location.reload();
      },
      // This page waits for an older copy that can't step aside (it predates `blocking`): say so instead of hanging.
      blocked() {
        setTimeout(() => {
          if (!opened) window.showCrash?.("The app is still open somewhere else with an older version (another tab or window). Close it, or force close the app, then open it again.");
        }, 3000);
      },
      terminated() {
        dbPromise = null; // the browser closed the connection: reopen on next use
      },
      async upgrade(db, oldVersion, _newVersion, transaction) {
        if (oldVersion < 1) {
          const exercises = db.createObjectStore("exercises", {
            keyPath: "id",
            autoIncrement: true,
          });
          void exercises;

          const workouts = db.createObjectStore("workouts", {
            keyPath: "id",
            autoIncrement: true,
          });
          void workouts;

          const workoutExercises = db.createObjectStore("workoutExercises", {
            keyPath: "id",
            autoIncrement: true,
          });
          workoutExercises.createIndex("byWorkout", "workoutId");
          workoutExercises.createIndex("byExercise", "exerciseId");

          const sessions = db.createObjectStore("sessions", {
            keyPath: "id",
            autoIncrement: true,
          });
          sessions.createIndex("byWorkout", "workoutId");
          sessions.createIndex("byStartedAt", "startedAt");

          const sessionSets = db.createObjectStore("sessionSets", {
            keyPath: "id",
            autoIncrement: true,
          });
          sessionSets.createIndex("bySession", "sessionId");
          sessionSets.createIndex("byExercise", "exerciseId");
        }

        if (oldVersion < 2) {
          const activities = db.createObjectStore("activities", {
            keyPath: "id",
            autoIncrement: true,
          });
          activities.createIndex("byPerformedAt", "performedAt");

          // A personalRecords store was created here until v6; it was never written and v6 deletes it.

          db.createObjectStore("userPreferences", {
            keyPath: "id",
          });
        }

        if (oldVersion < 3) {
          const store = transaction.objectStore("exercises");
          for (const exercise of await store.getAll()) {
            if (exercise.unilateral === undefined) {
              exercise.unilateral = false;
              await store.put(exercise);
            }
          }
        }

        if (oldVersion < 4) {
          const store = transaction.objectStore("exercises");
          for (const exercise of await store.getAll()) {
            if (exercise.archivedAt === undefined) {
              exercise.archivedAt = null;
              await store.put(exercise);
            }
          }
        }

        if (oldVersion < 5) {
          // Load type on every Exercise; normalise bodyweight/band loads (see lib/load.ts).
          const workouts = await transaction.objectStore("workouts").getAll();
          const changed = normalizeLoadData({
            exercises: await transaction.objectStore("exercises").getAll(),
            workoutExercises: await transaction.objectStore("workoutExercises").getAll(),
            sessionSets: await transaction.objectStore("sessionSets").getAll(),
            frozenWorkoutIds: new Set(workouts.filter(isFrozen).map((w) => w.id!)),
          });
          for (const e of changed.exercises) await transaction.objectStore("exercises").put(e);
          for (const w of changed.workoutExercises) await transaction.objectStore("workoutExercises").put(w);
        }

        if (oldVersion < 6) {
          // personalRecords was never written (PRs come from Sets). Available equipment becomes a tag list.
          const untyped = db as unknown as IDBPDatabase;
          if (untyped.objectStoreNames.contains("personalRecords")) untyped.deleteObjectStore("personalRecords");
          const prefs = transaction.objectStore("userPreferences");
          const current = await prefs.get(1);
          if (current) await prefs.put(normalizePreferences(current));
        }

        if (oldVersion < 7) {
          // Generated Workouts and "don't suggest" (ADR 0006). Reads stay tolerant for older backups.
          for (const w of await transaction.objectStore("workouts").getAll()) {
            if (w.generatedAt === undefined) await transaction.objectStore("workouts").put({ ...w, generatedAt: null });
          }
          for (const e of await transaction.objectStore("exercises").getAll()) {
            if (e.noSuggest === undefined) await transaction.objectStore("exercises").put({ ...e, noSuggest: false });
          }
        }

        if (oldVersion < 8) {
          // Readiness check-in: older Sessions have none. Reads stay tolerant for older backups.
          for (const s of await transaction.objectStore("sessions").getAll()) {
            if (s.readiness === undefined) await transaction.objectStore("sessions").put({ ...s, readiness: null });
          }
        }

        if (oldVersion < 9) {
          // Feedback per Exercise (too easy / right / too hard): older Sessions have none. Reads stay tolerant.
          for (const s of await transaction.objectStore("sessions").getAll()) {
            if (s.feedback === undefined) await transaction.objectStore("sessions").put({ ...s, feedback: {} });
          }
        }
      },
    }).then((db) => {
      opened = true;
      return db;
    });
  }
  return dbPromise;
}

// --- Workout predicates (ADR 0006): use these, never read archivedAt/generatedAt directly. ---

/** A Workout the user picks and edits: not archived, not generated. Library, pickers, recommendation. */
export function isTemplate(w: Workout | undefined): boolean {
  return !!w && !w.archivedAt && !w.generatedAt;
}

/** A Workout whose plan must never change: archived, or a Generated Workout (it records what a Session planned). */
export function isFrozen(w: Workout | undefined): boolean {
  return !!w && (!!w.archivedAt || !!w.generatedAt);
}

// --- Exercises ---

export async function createExercise(
  exercise: Omit<Exercise, "id" | "createdAt" | "archivedAt" | "noSuggest"> & { noSuggest?: boolean }
): Promise<number> {
  const db = await getDb();
  return db.add("exercises", {
    noSuggest: false,
    ...exercise,
    createdAt: new Date().toISOString(),
    archivedAt: null,
  } as Exercise) as Promise<number>;
}

/** All Exercises, including archived ones, so history can resolve names. Use getActiveExercises() for pickers. */
export async function getAllExercises(): Promise<Exercise[]> {
  const db = await getDb();
  const all = await db.getAll("exercises");
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

/** Exercises that aren't archived. Older imported records without archivedAt count as active. */
export async function getActiveExercises(): Promise<Exercise[]> {
  return (await getAllExercises()).filter((e) => !e.archivedAt);
}

export async function getExercise(id: number): Promise<Exercise | undefined> {
  const db = await getDb();
  return db.get("exercises", id);
}

/** Saves an Exercise. A changed load type moves its plans in templates to the new unit (ADR 0004); frozen Workouts keep theirs. */
export async function updateExercise(exercise: Exercise): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["exercises", "workoutExercises", "workouts"], "readwrite");
  const before = await tx.objectStore("exercises").get(exercise.id!);
  await tx.objectStore("exercises").put(exercise);
  if (before && before.loadType !== exercise.loadType) {
    for (const we of await tx.objectStore("workoutExercises").index("byExercise").getAll(exercise.id!)) {
      const workout = await tx.objectStore("workouts").get(we.workoutId);
      const moved = !isFrozen(workout) && planForLoadType(we, exercise.loadType);
      if (moved) await tx.objectStore("workoutExercises").put(moved);
    }
  }
  await tx.done;
}

/**
 * Removes the Exercise from all templates (frozen Workouts keep it). If it has Session history it is
 * archived (kept so history resolves), otherwise deleted.
 */
export async function deleteExercise(id: number): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["exercises", "workoutExercises", "workouts", "sessionSets"], "readwrite");
  const hasHistory = (await tx.objectStore("sessionSets").index("byExercise").count(id)) > 0;

  for (const we of await tx.objectStore("workoutExercises").index("byExercise").getAll(id)) {
    const workout = await tx.objectStore("workouts").get(we.workoutId);
    if (!isFrozen(workout)) await tx.objectStore("workoutExercises").delete(we.id!);
  }

  const exercise = await tx.objectStore("exercises").get(id);
  if (exercise && hasHistory) {
    exercise.archivedAt = new Date().toISOString();
    await tx.objectStore("exercises").put(exercise);
  } else if (exercise) {
    await tx.objectStore("exercises").delete(id);
  }
  await tx.done;
}

// --- Workouts ---

export async function createWorkout(
  workout: Omit<Workout, "id" | "createdAt" | "archivedAt" | "generatedAt"> & { generatedAt?: string | null }
): Promise<number> {
  const db = await getDb();
  return db.add("workouts", {
    generatedAt: null,
    ...workout,
    createdAt: new Date().toISOString(),
    archivedAt: null,
  } as Workout) as Promise<number>;
}

export async function getAllWorkouts(): Promise<Workout[]> {
  const db = await getDb();
  const all = await db.getAll("workouts");
  return all.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function getWorkout(id: number): Promise<Workout | undefined> {
  const db = await getDb();
  return db.get("workouts", id);
}

export async function updateWorkout(workout: Workout): Promise<void> {
  const db = await getDb();
  await db.put("workouts", workout);
}

/** "Save as workout": a Generated Workout becomes a named template (and editable from then on). */
export async function saveAsWorkout(workoutId: number, name: string): Promise<void> {
  const db = await getDb();
  const workout = await db.get("workouts", workoutId);
  if (workout) await db.put("workouts", { ...workout, name, generatedAt: null });
}

/** Archives a Workout with Session history (keeping its Workout Exercises so past Sessions resolve), otherwise deletes it. */
export async function deleteWorkout(id: number): Promise<void> {
  const db = await getDb();
  const sessions = await db.getAllFromIndex("sessions", "byWorkout", id);
  if (sessions.length > 0) {
    const workout = await db.get("workouts", id);
    if (workout) {
      workout.archivedAt = new Date().toISOString();
      await db.put("workouts", workout);
    }
    return;
  }
  const tx = db.transaction(["workouts", "workoutExercises"], "readwrite");
  for (const we of await tx.objectStore("workoutExercises").index("byWorkout").getAll(id)) {
    await tx.objectStore("workoutExercises").delete(we.id!);
  }
  await tx.objectStore("workouts").delete(id);
  await tx.done;
}

// --- Workout Exercises ---

export async function addWorkoutExercise(
  we: Omit<WorkoutExercise, "id" | "createdAt">
): Promise<number> {
  const db = await getDb();
  return db.add("workoutExercises", {
    ...we,
    createdAt: new Date().toISOString(),
  } as WorkoutExercise) as Promise<number>;
}

export async function getWorkoutExercises(
  workoutId: number
): Promise<WorkoutExercise[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("workoutExercises", "byWorkout", workoutId);
  return all.sort((a, b) => a.orderIndex - b.orderIndex);
}

export async function deleteWorkoutExercise(id: number): Promise<void> {
  const db = await getDb();
  await db.delete("workoutExercises", id);
}

export async function updateWorkoutExercise(we: WorkoutExercise): Promise<void> {
  const db = await getDb();
  await db.put("workoutExercises", we);
}

export async function reorderWorkoutExercises(
  workoutId: number,
  orderedIds: number[]
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("workoutExercises", "readwrite");
  const store = tx.objectStore("workoutExercises");
  for (let i = 0; i < orderedIds.length; i++) {
    const item = await store.get(orderedIds[i]);
    if (item && item.workoutId === workoutId) {
      item.orderIndex = i;
      await store.put(item);
    }
  }
  await tx.done;
}

// --- Sessions ---

export type CreateSessionResult =
  | { status: "created"; sessionId: number }
  | { status: "conflict"; session: Session };

export async function createSession(
  workoutId: number,
  totalSetsPlanned: number,
  readiness: Readiness | null = null
): Promise<CreateSessionResult> {
  const activeSession = await getActiveSession();
  if (activeSession) {
    return { status: "conflict", session: activeSession };
  }

  const db = await getDb();
  const sessionId = (await db.add("sessions", {
    workoutId,
    totalSetsPlanned,
    setsCompleted: 0,
    startedAt: new Date().toISOString(),
    completedAt: null,
    readiness,
    feedback: {},
  } as Session)) as number;
  return { status: "created", sessionId };
}

export async function completeSession(
  sessionId: number,
  setsCompleted: number
): Promise<void> {
  const db = await getDb();
  const session = await db.get("sessions", sessionId);
  if (session) {
    session.setsCompleted = setsCompleted;
    session.completedAt = new Date().toISOString();
    await db.put("sessions", session);
  }
}

/** Deletes a Session with its Sets, and its Workout too if that was a Generated Workout used by no other Session (ADR 0006). Also ends a Session without Sets. */
export async function discardSession(sessionId: number): Promise<void> {
  const db = await getDb();
  const session = await db.get("sessions", sessionId);
  if (!session) return;
  await deleteSession(sessionId);
  const workout = await db.get("workouts", session.workoutId);
  if (workout?.generatedAt && (await db.countFromIndex("sessions", "byWorkout", workout.id!)) === 0) await deleteWorkout(workout.id!);
}

export async function deleteSession(sessionId: number): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["sessions", "sessionSets"], "readwrite");
  const setsIdx = tx.objectStore("sessionSets").index("bySession");
  for (const set of await setsIdx.getAll(sessionId)) {
    await tx.objectStore("sessionSets").delete(set.id!);
  }
  await tx.objectStore("sessions").delete(sessionId);
  await tx.done;
}

// --- Session Sets ---

export async function logSessionSet(
  set: Omit<SessionSet, "id" | "completedAt">
): Promise<number> {
  const db = await getDb();
  return db.add("sessionSets", {
    ...set,
    completedAt: new Date().toISOString(),
  } as SessionSet) as Promise<number>;
}

export async function getSessionSets(sessionId: number): Promise<SessionSet[]> {
  const db = await getDb();
  return db.getAllFromIndex("sessionSets", "bySession", sessionId);
}

export interface ExercisePerformance {
  sessionId: number;
  sessionDate: string;
  sets: SessionSet[];
  feedback: Feedback | null;
}

/**
 * The most recent completed Sessions in which this Exercise was performed, newest first,
 * regardless of which Workout it was in.
 */
export async function getRecentPerformances(exerciseId: number, limit = 5): Promise<ExercisePerformance[]> {
  const db = await getDb();
  const sets = await db.getAllFromIndex("sessionSets", "byExercise", exerciseId);
  const bySession = new Map<number, SessionSet[]>();
  for (const set of sets) {
    const list = bySession.get(set.sessionId) ?? [];
    list.push(set);
    bySession.set(set.sessionId, list);
  }

  const performances: ExercisePerformance[] = [];
  for (const [sessionId, sessionSets] of bySession) {
    const session = await db.get("sessions", sessionId);
    if (!session?.completedAt) continue;
    sessionSets.sort((a, b) => a.completedAt.localeCompare(b.completedAt));
    performances.push({ sessionId, sessionDate: session.completedAt, sets: sessionSets, feedback: normalizeFeedback(session.feedback)[exerciseId] ?? null });
  }
  return performances
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))
    .slice(0, limit);
}

// --- Active Session ---

/** Feedback for an Exercise in a Session (one tap after its last Set); tapping again replaces it. */
export async function setExerciseFeedback(sessionId: number, exerciseId: number, feedback: Feedback): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("sessions", "readwrite");
  const session = await tx.store.get(sessionId);
  if (session) await tx.store.put({ ...session, feedback: { ...normalizeFeedback(session.feedback), [exerciseId]: feedback } });
  await tx.done;
}

/** Feedback from storage or an older backup: unknown values dropped, missing means none. */
export function normalizeFeedback(raw: unknown): Record<number, Feedback> {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(Object.entries(raw).filter(([id, f]) => Number(id) > 0 && FEEDBACK.includes(f))) as Record<number, Feedback>;
}

export async function getActiveSession(): Promise<Session | undefined> {
  const db = await getDb();
  const all = await db.getAll("sessions");
  return all.find((s) => s.completedAt === null);
}

// --- Analytics ---

export async function getAllSessions(): Promise<Session[]> {
  const db = await getDb();
  return db.getAll("sessions");
}

export async function getAllSessionSets(): Promise<SessionSet[]> {
  const db = await getDb();
  return db.getAll("sessionSets");
}

// --- Activities ---

export async function createActivity(
  activity: Omit<Activity, "id">
): Promise<number> {
  const db = await getDb();
  return db.add("activities", activity as Activity) as Promise<number>;
}

export async function getAllActivities(): Promise<Activity[]> {
  const db = await getDb();
  const all = await db.getAll("activities");
  return all.sort(
    (a, b) => new Date(b.performedAt).getTime() - new Date(a.performedAt).getTime()
  );
}

export async function deleteActivity(id: number): Promise<void> {
  const db = await getDb();
  await db.delete("activities", id);
}


// --- User Preferences ---

const DEFAULT_PREFERENCES: UserPreferences = {
  id: 1,
  availableEquipment: [],
  restTimerSeconds: 90,
  switchRestSeconds: 30,
  weeklyFrequencyGoal: 3,
  targetMinutes: 30,
};

export async function getUserPreferences(): Promise<UserPreferences> {
  const db = await getDb();
  const prefs = await db.get("userPreferences", 1);
  return prefs ? normalizePreferences(prefs) : DEFAULT_PREFERENCES;
}

/** Older records (and backups) hold available equipment as free text; it's a tag list since v6. Weight kits are new in 1.12. */
export function normalizePreferences(prefs: UserPreferences): UserPreferences {
  const raw = prefs.availableEquipment as unknown;
  return {
    ...DEFAULT_PREFERENCES,
    ...prefs,
    availableEquipment: typeof raw === "string" ? parseEquipmentText(raw) : normalizeEquipment(raw),
    weightKits: normalizeWeightKits(prefs.weightKits),
  };
}

export async function saveUserPreferences(prefs: UserPreferences): Promise<void> {
  const db = await getDb();
  await db.put("userPreferences", { ...prefs, id: 1 });
}
