import { buildableWeight, nextWeight, previousWeight } from "@/lib/load";
import type { Feedback, TargetUnit } from "@/types";

// Adaptive targets from an Exercise's recent Performances. Pure: used by the live Session hint and the Session Planner.

export interface PreviousPerformance {
  sets: { setNumber: number; actualReps: number; actualWeight: number | null }[];
  sessionDate: string;
  /** Too easy / right / too hard, tapped after the Exercise's last Set; null if not given. */
  feedback?: Feedback | null;
}

export interface ProgressionSuggestion {
  suggestedWeight: number | null;
  suggestedReps: number;
  /** Why, in a few words: "hit it twice", "too hard last time". */
  reason: string;
  direction: "up" | "down" | "hold";
}

/** Weighted Exercises: reps climb to the top of the range, then the weight steps up and reps restart at the bottom. */
export const REP_RANGE = { min: 8, max: 12 } as const;
/** Reps after stepping down to a lighter weight. */
const REPS_AFTER_DROP = 10;
const SECONDS_STEP = 5;
const TOP_BAND = 5;

type Target = { reps: number; weight: number | null };

/**
 * One step up: weighted +1 rep within the range, then the next weight (from the Weight kit, else +1/+2.5 kg) at the
 * bottom of the range, or +1 rep at the kit's heaviest. Bodyweight +1 rep, timed +5 s, band one level, then +1 rep.
 */
export function stepUp(unit: TargetUnit, { reps, weight }: Target, weights: number[] | null): Target {
  if (unit === "s") return { reps, weight: (weight ?? 30) + SECONDS_STEP };
  if (unit === "band") return weight != null && weight < TOP_BAND ? { reps, weight: weight + 1 } : { reps: reps + 1, weight };
  if (weight == null || weight <= 0 || reps < REP_RANGE.max) return { reps: reps + 1, weight };
  const next = weights ? nextWeight(weight, weights) : weight + (weight >= 20 ? 2.5 : 1);
  return next == null ? { reps: reps + 1, weight } : { reps: REP_RANGE.min, weight: next };
}

/** One step down, the mirror of stepUp: −1 rep, or the previous weight once at the bottom of the range; −5 s; a lighter band. */
export function stepDown(unit: TargetUnit, { reps, weight }: Target, weights: number[] | null): Target {
  if (unit === "s") return { reps, weight: Math.max(SECONDS_STEP, (weight ?? 30) - SECONDS_STEP) };
  if (unit === "band") return weight != null && weight > 1 ? { reps, weight: weight - 1 } : { reps: Math.max(1, reps - 1), weight };
  if (weight == null || weight <= 0 || reps > REP_RANGE.min) return { reps: Math.max(1, reps - 1), weight };
  const prev = weights ? previousWeight(weight, weights) : weight - (weight > 20 ? 2.5 : 1);
  return prev == null || prev <= 0 ? { reps: Math.max(1, reps - 1), weight } : { reps: REPS_AFTER_DROP, weight: prev };
}

/**
 * The next target from recent Performances (newest first; the planner leaves out rough days):
 * - "too hard" last time, or missed twice in a row: one step down.
 * - "too easy" last time (and the target was hit): one step up at once.
 * - otherwise hit twice in a row: one step up; a miss in the last two: hold.
 */
export function computeProgression(
  recentSessions: PreviousPerformance[],
  targetReps: number,
  targetWeight: number | null,
  targetUnit: TargetUnit,
  /** The weights the Exercise can use (weightsFor), or null for fixed steps. */
  weights: number[] | null = null
): ProgressionSuggestion | null {
  const [last, prev] = recentSessions;
  if (!last) return null;
  // A target the kit can't make (e.g. 8.5 kg) counts as the weight below it.
  if (weights && targetUnit === "kg" && targetWeight != null && targetWeight > 0) targetWeight = buildableWeight(targetWeight, weights);

  // A lighter load than planned (e.g. a lighter band logged as a Deviation) doesn't count as hitting the target.
  const lighter = (w: number | null) => w != null && targetWeight != null && w < targetWeight;
  const hit = (p: PreviousPerformance) =>
    p.sets.every((s) =>
      targetUnit === "s"
        ? s.actualWeight != null && targetWeight != null && s.actualWeight >= targetWeight
        : s.actualReps >= targetReps && !lighter(s.actualWeight),
    );
  const missed = (p: PreviousPerformance) =>
    p.sets.some((s) =>
      targetUnit === "s"
        ? s.actualWeight != null && targetWeight != null && s.actualWeight < targetWeight * 0.9
        : s.actualReps < targetReps * 0.8 || lighter(s.actualWeight),
    );

  const current = { reps: targetReps, weight: targetWeight };
  const result = (t: Target, reason: string, direction: ProgressionSuggestion["direction"]) => ({
    suggestedReps: t.reps,
    suggestedWeight: t.weight,
    reason,
    direction,
  });

  if (last.feedback === "hard") return result(stepDown(targetUnit, current, weights), "too hard last time", "down");
  if (prev && missed(last) && missed(prev)) return result(stepDown(targetUnit, current, weights), "missed twice", "down");
  if (last.feedback === "easy" && hit(last)) return result(stepUp(targetUnit, current, weights), "too easy last time", "up");
  if (!prev) return null;
  if (hit(last) && hit(prev)) return result(stepUp(targetUnit, current, weights), "hit it twice", "up");
  if (missed(last) || missed(prev)) return result(current, "hold steady, still building consistency", "hold");
  return null;
}
