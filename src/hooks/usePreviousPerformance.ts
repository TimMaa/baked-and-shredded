import { useState, useEffect } from "react";
import * as db from "@/lib/db";
import { computeProgression, type PreviousPerformance, type ProgressionSuggestion } from "@/lib/progression";
import type { TargetUnit } from "@/types";

export { computeProgression };
export type { PreviousPerformance, ProgressionSuggestion };

/** "Last time" and a progression hint for an Exercise, from its history across all Workouts. */
export function usePreviousPerformance(
  exerciseId: number | null,
  targetReps: number,
  targetWeight: number | null,
  targetUnit: TargetUnit,
  weights: number[] | null = null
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
      const history = await db.getRecentPerformances(exerciseId, 20);
      const recentPerformances: PreviousPerformance[] = history
        .map((p) => ({
          sessionDate: p.sessionDate,
          feedback: p.feedback,
          sets: p.sets
            .filter((s) => s.targetUnit === targetUnit)
            .map((s) => ({ setNumber: s.setNumber, actualReps: s.actualReps, actualWeight: s.actualWeight })),
        }))
        .filter((p) => p.sets.length > 0)
        .slice(0, 5);
      if (cancelled) return;

      setPrevious(recentPerformances[0] ?? null);
      // Only when today repeats last time's targets: a changed target (e.g. from the Session Plan) already applied it.
      const lastTargets = history[0]?.sets.at(-1);
      const repeat = !lastTargets || (lastTargets.targetReps === targetReps && lastTargets.targetWeight === targetWeight);
      setSuggestion(repeat ? computeProgression(recentPerformances, targetReps, targetWeight, targetUnit, weights) : null);
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [exerciseId, targetReps, targetWeight, targetUnit, weights?.join()]);

  return { previous, suggestion, loading };
}
