import { ALL_MUSCLE_GROUPS } from "@/lib/muscleGroups";
import type { Activity, Exercise, Session, SessionSet } from "@/types";

export type RecoveryStatus = "fresh" | "recovering" | "fatigued";

export interface MuscleRecovery {
  group: string;
  /** Hours since the muscle group was last worked, or null if not in the window. */
  hoursSinceWorked: number | null;
  /** Remaining fatigue: sum of (Focus Area rating × sets) decayed over time. */
  load: number;
  status: RecoveryStatus;
  /** Exercises and Activities that worked it within the window, most recent first (at most 3). */
  sources: string[];
}

// ponytail: fixed half-life and thresholds for every muscle group. Tune here if recovery
// feels too fast or too slow; per-muscle or per-user values only if one constant clearly doesn't fit.
export const HALF_LIFE_HOURS = 24;
export const FATIGUED_LOAD = 8; // ≈ a hard session (4 sets at rating 5 = 20) until ~1.3 days later
export const RECOVERING_LOAD = 3; // ...and fresh after ~3 days. One light set never registers.
const WINDOW_HOURS = 7 * 24;
const ACTIVITY_MINUTES_PER_SET = 30; // 30 min of an Activity at rating r counts like one set at rating r
const ACTIVITY_MAX_MINUTES = 120;

export function statusForLoad(load: number): RecoveryStatus {
  if (load >= FATIGUED_LOAD) return "fatigued";
  if (load >= RECOVERING_LOAD) return "recovering";
  return "fresh";
}

interface RecoveryInput {
  sessions: Session[];
  sets: SessionSet[];
  exercises: Exercise[];
  activities: Activity[];
  now?: number;
}

/** Per-muscle-group fatigue from completed Sessions' Sets and Activities in the last 7 days. */
export function computeRecovery({ sessions, sets, exercises, activities, now = Date.now() }: RecoveryInput): MuscleRecovery[] {
  const completed = new Set(sessions.filter((s) => s.completedAt).map((s) => s.id));
  const exerciseById = new Map(exercises.map((e) => [e.id!, e]));
  const load = new Map<string, number>();
  const lastWorked = new Map<string, number>();
  const sources = new Map<string, Map<string, number>>(); // group → name → latest time

  const add = (ratings: Record<string, number>, time: number, multiplier: number, name: string) => {
    const hours = (now - time) / 3600000;
    if (hours < 0 || hours > WINDOW_HOURS) return;
    const decay = Math.pow(0.5, hours / HALF_LIFE_HOURS);
    for (const [group, rating] of Object.entries(ratings)) {
      if (rating <= 0) continue;
      load.set(group, (load.get(group) ?? 0) + rating * multiplier * decay);
      lastWorked.set(group, Math.max(lastWorked.get(group) ?? 0, time));
      const names = sources.get(group) ?? new Map<string, number>();
      names.set(name, Math.max(names.get(name) ?? 0, time));
      sources.set(group, names);
    }
  };

  for (const set of sets) {
    const exercise = exerciseById.get(set.exerciseId);
    if (!exercise || !completed.has(set.sessionId)) continue;
    add(exercise.focusAreas, new Date(set.completedAt).getTime(), 1, exercise.name);
  }
  for (const activity of activities) {
    const minutes = Math.min(activity.durationMinutes, ACTIVITY_MAX_MINUTES);
    add(activity.muscleGroups, new Date(activity.performedAt).getTime(), minutes / ACTIVITY_MINUTES_PER_SET, activity.name);
  }

  return ALL_MUSCLE_GROUPS.map((group) => {
    const l = load.get(group) ?? 0;
    const last = lastWorked.get(group);
    return {
      group,
      hoursSinceWorked: last === undefined ? null : (now - last) / 3600000,
      load: l,
      status: statusForLoad(l),
      sources: [...(sources.get(group) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name),
    };
  });
}
