import type { Exercise, LoadType, SessionSet, TargetUnit, WorkoutExercise } from "@/types";

/** Band resistance levels 1-5. For unit "band", a target/actual "weight" holds the level. */
export const BAND_LEVELS = ["Extra light", "Light", "Medium", "Heavy", "Extra heavy"] as const;
export const DEFAULT_BAND_LEVEL = 3;
const DEFAULT_SECONDS = 30;

export const LOAD_TYPE_LABELS: Record<LoadType, string> = {
  weighted: "Weighted",
  bodyweight: "Bodyweight",
  band: "Band",
  timed: "Timed",
};

export const LOAD_TYPES = Object.keys(LOAD_TYPE_LABELS) as LoadType[];
export const TARGET_UNITS: TargetUnit[] = ["kg", "s", "band"];

export function unitForLoadType(loadType: LoadType): TargetUnit {
  return loadType === "timed" ? "s" : loadType === "band" ? "band" : "kg";
}

export function bandLevelName(level: number | null): string {
  return level != null && level >= 1 && level <= 5 ? `${BAND_LEVELS[level - 1]} band` : "Band";
}

/** The load part of a target or logged Set: "15 kg", "Bodyweight", "45s", "Heavy band". */
export function formatLoad(unit: TargetUnit, weight: number | null, loadType?: LoadType): string {
  if (unit === "s") return `${weight ?? 0}s`;
  if (unit === "band") return bandLevelName(weight);
  weight = effectiveWeight(loadType, unit, weight);
  if (weight != null && weight > 0) return `${weight} kg`;
  return loadType === "weighted" ? "No target weight" : "Bodyweight";
}

/** A whole target or logged Set: "10 reps @ 15 kg", "12 reps · Bodyweight", "45s", "15 reps · Medium band". */
export function formatSet(unit: TargetUnit, reps: number, weight: number | null, loadType?: LoadType): string {
  if (unit === "s") return formatLoad(unit, weight);
  const load = formatLoad(unit, weight, loadType);
  const w = effectiveWeight(loadType, unit, weight);
  return unit === "kg" && w != null && w > 0 ? `${reps} reps @ ${load}` : `${reps} reps · ${load}`;
}

// --- Migration: infer each Exercise's load type (DB v5, also run on import). Never rewrites logged Sets. ---

// ponytail: heuristic for this app's history, where bodyweight was sometimes logged as body mass (71/72 kg).
// An Exercise counts as bodyweight only if ≥80% of its 10 most recent kg loads look like body mass. When in doubt
// it's weighted: a wrong guess costs one tap in the Exercise form and loses nothing (ADR 0004).
const BODY_MASS_MIN_KG = 55;
const BODY_MASS_MAX_KG = 90;
const BODY_MASS_SHARE = 0.8;
const RECENT_LOADS = 10;
const WEIGHTED_EQUIPMENT = /dumbbell|kettlebell|barbell|\bweights?\b|plate|cable|machine/i;
const WEIGHTED_NAME = /dumbbell|kettlebell|barbell|weighted/i;

interface LoadData {
  exercises: Exercise[];
  workoutExercises: WorkoutExercise[];
  sessionSets: SessionSet[];
}

/** Load type guessed from the name alone (unused Exercises, or an invalid AI answer). */
export function loadTypeFromName(name: string): LoadType {
  if (/\bband/i.test(name)) return "band";
  return WEIGHTED_NAME.test(name) ? "weighted" : "bodyweight";
}

export function inferLoadType(exercise: Exercise, wes: WorkoutExercise[], sets: SessionSet[]): LoadType {
  const byNewest = <T extends { createdAt?: string; completedAt?: string }>(a: T, b: T) =>
    (b.createdAt ?? b.completedAt ?? "").localeCompare(a.createdAt ?? a.completedAt ?? "");
  const latestUnit = [...wes].sort(byNewest)[0]?.targetUnit ?? [...sets].sort(byNewest)[0]?.targetUnit;

  if (latestUnit === "s") return "timed";
  if (latestUnit === "band" || /\bband/i.test(exercise.name)) return "band";
  if (exercise.equipment?.some((e) => WEIGHTED_EQUIPMENT.test(e))) return "weighted";
  if (wes.length === 0 && sets.length === 0) return loadTypeFromName(exercise.name);

  // Recent use decides, like the timed rule: Push-Ups went 72 → 7.5 → 72 kg over the years.
  const loads = [
    ...wes.filter((w) => w.targetUnit === "kg").map((w) => ({ at: w.createdAt ?? "", kg: w.targetWeight })),
    ...sets.filter((s) => s.targetUnit === "kg").map((s) => ({ at: s.completedAt, kg: s.actualWeight })),
  ]
    .filter((l) => l.kg != null && l.kg > 0)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, RECENT_LOADS)
    .map((l) => l.kg);
  if (loads.length === 0) return "bodyweight";
  const bodyMass = loads.filter((w) => w >= BODY_MASS_MIN_KG && w <= BODY_MASS_MAX_KG).length;
  return bodyMass / loads.length >= BODY_MASS_SHARE ? "bodyweight" : "weighted";
}

/** A plan (Workout Exercise) moved to the unit of a load type, or null if it's already in that unit. Logged Sets never move. */
export function planForLoadType(we: WorkoutExercise, loadType: LoadType): WorkoutExercise | null {
  const unit = unitForLoadType(loadType);
  if (we.targetUnit === unit) return null;
  if (unit === "band") return { ...we, targetUnit: unit, targetWeight: DEFAULT_BAND_LEVEL };
  if (unit === "s") return { ...we, targetUnit: unit, targetReps: 1, targetWeight: DEFAULT_SECONDS };
  return { ...we, targetUnit: unit, targetWeight: null };
}

/**
 * Sets a load type on every Exercise that lacks one and adjusts *plans* (Workout Exercises of non-frozen Workouts) to match.
 * Returns only changed records. Logged Sets are never changed: a Set's unit is fixed when it's logged (ADR 0004).
 * - band: kg plans become unit "band" at Medium
 * - weighted: a missing plan target is filled from the latest logged weight
 * - bodyweight: nothing is rewritten; weights are ignored at display and logging time
 */
export function normalizeLoadData(data: LoadData & { frozenWorkoutIds: Set<number> }): Omit<LoadData, "sessionSets"> {
  const { exercises, workoutExercises, sessionSets, frozenWorkoutIds } = data;
  const changed: Omit<LoadData, "sessionSets"> = { exercises: [], workoutExercises: [] };

  for (const exercise of exercises) {
    if (exercise.loadType) continue;
    const wes = workoutExercises.filter((w) => w.exerciseId === exercise.id);
    const sets = sessionSets.filter((s) => s.exerciseId === exercise.id);
    const loadType = inferLoadType(exercise, wes, sets);
    changed.exercises.push({ ...exercise, loadType });

    const plans = wes.filter((w) => !frozenWorkoutIds.has(w.workoutId) && w.targetUnit === "kg");
    if (loadType === "band") {
      for (const w of plans) changed.workoutExercises.push(planForLoadType(w, loadType)!);
    } else if (loadType === "weighted") {
      const latest = sets
        .filter((s) => s.targetUnit === "kg" && s.actualWeight != null && s.actualWeight > 0)
        .sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0]?.actualWeight;
      if (latest != null) {
        for (const w of plans) if (w.targetWeight == null) changed.workoutExercises.push({ ...w, targetWeight: latest });
      }
    }
  }
  return changed;
}

/** The weight to plan and log with: bodyweight Exercises ignore any stored weight (e.g. old body-mass entries). */
export function effectiveWeight(loadType: LoadType | undefined, unit: TargetUnit, weight: number | null): number | null {
  return loadType === "bodyweight" && unit === "kg" ? null : weight;
}
