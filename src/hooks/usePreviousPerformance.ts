import { useState, useEffect } from "react";
import * as db from "@/lib/db";
import { bandLevelName } from "@/lib/load";
import type { TargetUnit } from "@/types";

export interface PreviousPerformance {
  sets: { setNumber: number; actualReps: number; actualWeight: number | null }[];
  sessionDate: string;
}

export interface ProgressionSuggestion {
  suggestedWeight: number | null;
  suggestedReps: number;
  reason: string;
}

export function computeProgression(
  recentSessions: PreviousPerformance[],
  targetReps: number,
  targetWeight: number | null,
  targetUnit: TargetUnit
): ProgressionSuggestion | null {
  if (recentSessions.length < 2) return null;

  const lastTwo = recentSessions.slice(0, 2);
  // A lighter load than planned (e.g. a lighter band logged as a Deviation) doesn't count as hitting the target.
  const lighter = (w: number | null) => w != null && targetWeight != null && w < targetWeight;
  const allHitTarget = lastTwo.every((session) =>
    session.sets.every((s) => {
      if (targetUnit === "s") {
        return s.actualWeight != null && targetWeight != null && s.actualWeight >= targetWeight;
      }
      return s.actualReps >= targetReps && !lighter(s.actualWeight);
    })
  );

  if (!allHitTarget) {
    const anyMissed = lastTwo.some((session) =>
      session.sets.some((s) => {
        if (targetUnit === "s") {
          return s.actualWeight != null && targetWeight != null && s.actualWeight < targetWeight * 0.9;
        }
        return s.actualReps < targetReps * 0.8 || lighter(s.actualWeight);
      })
    );

    if (anyMissed) {
      return {
        suggestedReps: targetReps,
        suggestedWeight: targetWeight,
        reason: "Hold steady — still building consistency",
      };
    }
    return null;
  }

  if (targetUnit === "s") {
    const newTime = (targetWeight ?? 30) + 5;
    return {
      suggestedReps: 1,
      suggestedWeight: newTime,
      reason: `Hit target 2 sessions in a row — try ${newTime}s`,
    };
  }

  if (targetUnit === "band") {
    if (targetWeight != null && targetWeight < 5) {
      return {
        suggestedReps: targetReps,
        suggestedWeight: targetWeight + 1,
        reason: `Hit ${targetReps} reps twice — try the ${bandLevelName(targetWeight + 1)}`,
      };
    }
    return { suggestedReps: targetReps + 1, suggestedWeight: targetWeight, reason: "Hit target 2 sessions in a row — try +1 rep" };
  }

  if (targetWeight != null && targetWeight > 0) {
    const increment = targetWeight >= 20 ? 2.5 : 1;
    return {
      suggestedReps: targetReps,
      suggestedWeight: targetWeight + increment,
      reason: `Hit ${targetReps} reps twice — try +${increment}kg`,
    };
  }

  return {
    suggestedReps: targetReps + 1,
    suggestedWeight: targetWeight,
    reason: `Hit target 2 sessions in a row — try +1 rep`,
  };
}

/** "Last time" and a progression hint for an Exercise, from its history across all Workouts. */
export function usePreviousPerformance(
  exerciseId: number | null,
  targetReps: number,
  targetWeight: number | null,
  targetUnit: TargetUnit
) {
  const [previous, setPrevious] = useState<PreviousPerformance | null>(null);
  const [suggestion, setSuggestion] = useState<ProgressionSuggestion | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!exerciseId) {
      setPrevious(null);
      setSuggestion(null);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoading(true);
      // A Set's unit is fixed when logged (ADR 0004): only compare against Sets in today's unit.
      const recentPerformances: PreviousPerformance[] = (await db.getRecentPerformances(exerciseId, 20))
        .map((p) => ({
          sessionDate: p.sessionDate,
          sets: p.sets
            .filter((s) => s.targetUnit === targetUnit)
            .map((s) => ({ setNumber: s.setNumber, actualReps: s.actualReps, actualWeight: s.actualWeight })),
        }))
        .filter((p) => p.sets.length > 0)
        .slice(0, 5);
      if (cancelled) return;

      setPrevious(recentPerformances[0] ?? null);
      setSuggestion(computeProgression(recentPerformances, targetReps, targetWeight, targetUnit));
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [exerciseId, targetReps, targetWeight, targetUnit]);

  return { previous, suggestion, loading };
}
