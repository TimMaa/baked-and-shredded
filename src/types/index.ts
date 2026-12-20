export type MuscleRatings = Record<string, number>;

/** How an Exercise is loaded. Drives the default target unit, display and progression. */
export type LoadType = "weighted" | "bodyweight" | "band" | "timed";

/** "kg": reps @ weight (null = bodyweight). "s": seconds, stored in the weight field. "band": reps @ band level 1-5, stored in the weight field. */
export type TargetUnit = "kg" | "s" | "band";

export interface Exercise {
  id?: number;
  name: string;
  description: string | null;
  tip: string | null;
  focusAreas: MuscleRatings;
  /** Equipment tags (lib/equipment.ts); [] = none needed, null = not tagged yet. */
  equipment: string[] | null;
  loadType: LoadType;
  /** True if each side is worked separately (e.g. single-arm row, dead bug) — a Set means one rep per side. */
  unilateral: boolean;
  createdAt: string;
  /** Set instead of deleting when the Exercise has Session history; hidden from pickers, kept for history. */
  archivedAt: string | null;
  /** "Don't suggest": never picked as a Rotating Exercise. Still usable by hand. Missing before DB v7. */
  noSuggest: boolean;
}

export interface Workout {
  id?: number;
  name: string;
  description: string | null;
  createdAt: string;
  archivedAt: string | null;
  /** Set on a Generated Workout (a started Session Plan, ADR 0006): hidden and frozen. "Save as workout" clears it. Missing before DB v7. */
  generatedAt: string | null;
}

export interface WorkoutExercise {
  id?: number;
  workoutId: number;
  exerciseId: number;
  sets: number;
  targetReps: number;
  targetWeight: number | null;
  targetUnit: TargetUnit;
  orderIndex: number;
  createdAt: string;
}

export interface Session {
  id?: number;
  workoutId: number;
  totalSetsPlanned: number;
  setsCompleted: number;
  startedAt: string;
  completedAt: string | null;
  rpe: number | null;
  notes: string | null;
  /** How you felt before a planned Session; null for older Sessions and saved Workouts. */
  readiness: Readiness | null;
  /** Feedback per Exercise id, given after its last Set. Missing before DB v9. */
  feedback: Record<number, Feedback>;
}

export const READINESS = ["rough", "normal", "fresh"] as const;
export type Readiness = (typeof READINESS)[number];

/** How an Exercise felt in a Session: too easy, right, too hard. */
export const FEEDBACK = ["easy", "right", "hard"] as const;
export type Feedback = (typeof FEEDBACK)[number];

export interface SessionSet {
  id?: number;
  sessionId: number;
  workoutExerciseId: number;
  exerciseId: number;
  setNumber: number;
  targetReps: number;
  targetWeight: number | null;
  targetUnit: TargetUnit;
  actualReps: number;
  actualWeight: number | null;
  status: "expected" | "deviation";
  completedAt: string;
}

export interface WorkoutWithExercises extends Workout {
  exercises: (WorkoutExercise & { exerciseName: string; focusAreas: MuscleRatings })[];
}

export interface SessionHistory {
  sessionId: number;
  workoutId: number;
  workoutName: string;
  /** Planned as a Session Plan (a Generated Workout) rather than a saved Workout. */
  generated: boolean;
  startedAt: string;
  completedAt: string | null;
  totalSetsPlanned: number;
  setsCompleted: number;
  expectedSets: number;
  deviationSets: number;
  completionRatePct: number;
  adherenceRatePct: number;
  durationSeconds: number;
}

export interface WorkoutAnalytics {
  workoutId: number;
  workoutName: string;
  sessionsCount: number;
  totalSetsLogged: number;
  avgCompletionRatePct: number;
  avgAdherenceRatePct: number;
  bestAdherenceRatePct: number;
  lastCompletedAt: string | null;
}

export interface ExerciseDeviationAnalytics {
  exerciseId: number;
  exerciseName: string;
  totalSetsLogged: number;
  expectedSets: number;
  deviationSets: number;
  deviationRatePct: number;
  avgWeightDelta: number | null;
  avgTimeDeltaSeconds: number | null;
}

export interface Activity {
  id?: number;
  name: string;
  durationMinutes: number;
  muscleGroups: MuscleRatings;
  performedAt: string;
  notes: string | null;
}

export interface UserPreferences {
  id: 1;
  /** Equipment tags (lib/equipment.ts). Free text before DB v6. */
  availableEquipment: string[];
  restTimerSeconds: number;
  /** Rest before a Set of a different Exercise (rotating, super-setting). Missing before 1.13. */
  switchRestSeconds: number;
  weeklyFrequencyGoal: number;
  /** Warm-up of every Session Plan. undefined = the default (Rope Skipping, if in the library), null = none. */
  warmupExerciseId?: number | null;
  /** The Anchor pool (3-6). undefined until the user has confirmed it once. */
  anchorExerciseIds?: number[];
  /** Target time of a Session Plan in minutes (20, 30 or 45). */
  targetMinutes: number;
  /** The user's weights, per Equipment tag (lib/load.ts). Missing before 1.12. */
  weightKits?: WeightKit[];
}

/** Weights the user owns for one Equipment tag: fixed weights, and/or a handle loaded with plates in pairs. */
export interface WeightKit {
  equipment: string;
  /** kg of the handle or bar; null = fixed weights only. */
  handle: number | null;
  /** Plate sizes in kg, loaded one per end. */
  plates: number[];
  /** Ready-made weights in kg. */
  fixed: number[];
}
