import { useEffect, useState } from "react";
import * as db from "@/lib/db";
import * as gemini from "@/lib/gemini";
import { loadRankedWorkouts } from "@/lib/recommendation";
import { getMuscleGroupLabel } from "@/lib/muscleGroups";

export interface WorkoutRecommendation {
  workoutId: number;
  workoutName: string;
  reason: string;
  /** True while Gemini is rewording the reason. */
  loading: boolean;
}

const DAY = 86400000;

/** Today's Workout: picked from recovery and recency; Gemini (if configured) only rewords the reason. */
export function useRecommendation() {
  const [recommendation, setRecommendation] = useState<WorkoutRecommendation | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const now = Date.now();
      const { ranked } = await loadRankedWorkouts(now);
      const best = ranked[0];
      if (cancelled || !best) return;

      const cacheKey = `recommendationReason:${best.workoutId}:${best.reason}`;
      const cached = sessionStorage.getItem(cacheKey);
      const askAi = gemini.isConfigured() && !cached;
      setRecommendation({ workoutId: best.workoutId, workoutName: best.workoutName, reason: cached ?? best.reason, loading: askAi });
      if (!askAi) return;

      try {
        const [sessions, workouts, activities] = await Promise.all([db.getAllSessions(), db.getAllWorkouts(), db.getAllActivities()]);
        const nameOf = new Map(workouts.map((w) => [w.id!, w.name]));
        const reason = await gemini.explainRecommendation({
          workoutName: best.workoutName,
          reason: best.reason,
          targets: best.targets.map((t) => ({ muscle: getMuscleGroupLabel(t.group), status: t.status })),
          recentSessions: sessions
            .filter((s) => s.completedAt && now - new Date(s.completedAt).getTime() < 14 * DAY)
            .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))
            .slice(0, 8)
            .map((s) => ({ workoutName: nameOf.get(s.workoutId) ?? "Unknown", daysAgo: Math.floor((now - new Date(s.completedAt!).getTime()) / DAY) })),
          recentActivities: activities
            .filter((a) => now - new Date(a.performedAt).getTime() < 7 * DAY)
            .map((a) => ({ name: a.name, durationMinutes: a.durationMinutes, daysAgo: Math.floor((now - new Date(a.performedAt).getTime()) / DAY) })),
        });
        sessionStorage.setItem(cacheKey, reason);
        if (!cancelled) setRecommendation((prev) => (prev ? { ...prev, reason, loading: false } : prev));
      } catch {
        // Keep the deterministic reason; AI errors get surfaced app-wide in #16.
        if (!cancelled) setRecommendation((prev) => (prev ? { ...prev, loading: false } : prev));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return recommendation;
}
