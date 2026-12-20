import type { Exercise, LoadType, SessionSet, TargetUnit, WeightKit, WorkoutExercise } from "@/types";
import { normalizeEquipment } from "@/lib/equipment";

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

/**
 * A whole target or logged Set: "10 reps @ 15 kg", "12 reps · Bodyweight", "45s", "15 reps · Medium band".
 * Unilateral: reps or seconds are per side, "10 reps / side @ 7.5 kg", "30s / side" (both sides make one Set).
 */
export function formatSet(unit: TargetUnit, reps: number, weight: number | null, loadType?: LoadType, unilateral = false): string {
  const side = unilateral ? " / side" : "";
  if (unit === "s") return formatLoad(unit, weight) + side;
  const load = formatLoad(unit, weight, loadType);
  const w = effectiveWeight(loadType, unit, weight);
  return unit === "kg" && w != null && w > 0 ? `${reps} reps${side} @ ${load}` : `${reps} reps${side} · ${load}`;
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


/** Heaviest weight a Weight kit is worked out to. */
const MAX_KIT_KG = 200;

/** Cleaned kg values: positive numbers, rounded to 10 g, de-duplicated, sorted. */
function cleanKg(values: unknown): number[] {
  if (!Array.isArray(values)) return [];
  const kg = values.map(Number).filter((v) => Number.isFinite(v) && v > 0 && v <= MAX_KIT_KG).map((v) => Math.round(v * 100) / 100);
  return [...new Set(kg)].sort((a, b) => a - b);
}

/** Weight kits from storage or an older backup: anything malformed is dropped. */
export function normalizeWeightKits(raw: unknown): WeightKit[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((k) => {
    if (!k || typeof k !== "object") return [];
    const [equipment] = normalizeEquipment([k.equipment]);
    const handle = Number(k.handle) > 0 ? cleanKg([k.handle])[0] ?? null : null;
    return equipment ? [{ equipment, handle, plates: cleanKg(k.plates), fixed: cleanKg(k.fixed) }] : [];
  });
}

/**
 * Every weight a kit can make, sorted: its fixed weights, plus the handle with any plates loaded in pairs
 * (one per end, never unevenly). Plates count as unlimited, up to MAX_KIT_KG.
 */
export function kitWeights(kit: WeightKit): number[] {
  const out = [...kit.fixed];
  if (kit.handle != null) {
    // Per-end plate sums in units of 10 g that can be stacked from the plate sizes.
    const plates = kit.plates.map((p) => Math.round(p * 100));
    const maxSide = Math.floor(((MAX_KIT_KG - kit.handle) * 100) / 2);
    const reachable = new Array<boolean>(Math.max(maxSide + 1, 1)).fill(false);
    reachable[0] = true;
    for (let i = 1; i <= maxSide; i++) reachable[i] = plates.some((p) => p <= i && reachable[i - p]);
    reachable.forEach((ok, side) => { if (ok) out.push(Math.round(kit.handle! * 100 + 2 * side) / 100); });
  }
  return cleanKg(out);
}

/**
 * The weights a weighted Exercise can use: those of the kits matching its Equipment tags. Untagged or empty tags use
 * every kit (a weighted Exercise always needs some weight). null when no kit applies: progression keeps fixed steps.
 */
export function weightsFor(exercise: Pick<Exercise, "equipment"> | undefined, kits: WeightKit[] | undefined): number[] | null {
  if (!exercise || !kits?.length) return null;
  const matching = !exercise.equipment?.length ? kits : kits.filter((k) => exercise.equipment!.includes(k.equipment));
  return matching.length ? cleanKg(matching.flatMap(kitWeights)) : null;
}

/** The heaviest of `weights` at most `kg` (7.5 for 8.5), or `kg` itself when it's below all of them. */
export function buildableWeight(kg: number, weights: number[]): number {
  return weights.filter((w) => w <= kg + 1e-9).at(-1) ?? kg;
}

/** The heaviest of `weights` below `kg`, or null at the bottom of the kit. */
export function previousWeight(kg: number, weights: number[]): number | null {
  return weights.filter((w) => w < kg - 1e-9).at(-1) ?? null;
}

/** The lightest of `weights` above `kg`, or null at the top of the kit. */
export function nextWeight(kg: number, weights: number[]): number | null {
  return weights.find((w) => w > kg + 1e-9) ?? null;
}

/**
 * How to make `kg` with the kits matching an Exercise: a fixed weight ("3 kg dumbbell") or the handle with the fewest
 * plates per end ("2.5 + 1.25 per end", "handle only"). null when no kit makes it.
 */
export function howToLoad(kg: number, exercise: Pick<Exercise, "equipment"> | undefined, kits: WeightKit[] | undefined): string | null {
  if (!exercise || !kits?.length || !(kg > 0)) return null;
  const matching = !exercise.equipment?.length ? kits : kits.filter((k) => exercise.equipment!.includes(k.equipment));
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const fixed = matching.find((k) => k.fixed.some((w) => near(w, kg)));
  if (fixed) return `${kg} kg ${fixed.equipment}`;
  for (const kit of matching) {
    if (kit.handle == null) continue;
    const side = Math.round(((kg - kit.handle) * 100) / 2);
    if (side < 0) continue;
    if (side === 0) return `${kit.equipment} handle only`;
    // Fewest plates per end, in units of 10 g; plates[i] = the last plate added to reach i.
    const sizes = kit.plates.map((p) => Math.round(p * 100));
    const count = new Array<number>(side + 1).fill(Infinity);
    const last = new Array<number>(side + 1).fill(0);
    count[0] = 0;
    for (let i = 1; i <= side; i++) {
      for (const p of sizes) {
        if (p <= i && count[i - p] + 1 < count[i]) { count[i] = count[i - p] + 1; last[i] = p; }
      }
    }
    if (count[side] === Infinity) continue;
    const plates: number[] = [];
    for (let i = side; i > 0; i -= last[i]) plates.push(last[i] / 100);
    return `${plates.sort((a, b) => b - a).join(" + ")} per end`;
  }
  return null;
}
