import * as db from "@/lib/db";
import { computeRecovery, type MuscleRecovery, type RecoveryStatus } from "@/lib/recovery";
import { getMuscleGroupLabel } from "@/lib/muscleGroups";
import { calendarDaysAgo } from "@/lib/utils";

export interface WorkoutCandidate {
  id: number;
  name: string;
  exercises: { focusAreas: Record<string, number>; sets: number }[];
  lastDoneDaysAgo: number | null;
}

export interface RankedWorkout {
  workoutId: number;
  workoutName: string;
  score: number;
  /** Muscle groups making up ≥15% of the Workout's load, biggest first, with their recovery status. */
  targets: { group: string; status: RecoveryStatus }[];
  lastDoneDaysAgo: number | null;
  reason: string;
}

const FRESHNESS: Record<RecoveryStatus, number> = { fresh: 1, recovering: 0.5, fatigued: 0 };
// ponytail: fixed weights; tune if picks feel off (e.g. too eager to repeat a fresh-muscle workout).
const RECOVERY_WEIGHT = 0.75;
const RECENCY_WEIGHT = 0.25;
const RECENCY_CAP_DAYS = 14;
const TARGET_SHARE = 0.15;

/** Ranks Workouts by how fresh their muscle groups are, then by how long ago they were done. Best first. */
export function rankWorkouts(candidates: WorkoutCandidate[], recovery: MuscleRecovery[]): RankedWorkout[] {
  const statusOf = new Map(recovery.map((r) => [r.group, r.status]));

  return candidates
    .map((w) => {
      const emphasis = new Map<string, number>();
      for (const ex of w.exercises) {
        for (const [group, rating] of Object.entries(ex.focusAreas)) {
          if (rating > 0) emphasis.set(group, (emphasis.get(group) ?? 0) + rating * ex.sets);
        }
      }
      const total = [...emphasis.values()].reduce((a, b) => a + b, 0) || 1;
      let readiness = 0;
      for (const [group, value] of emphasis) readiness += (value / total) * FRESHNESS[statusOf.get(group) ?? "fresh"];
      const recency = Math.min(w.lastDoneDaysAgo ?? RECENCY_CAP_DAYS, RECENCY_CAP_DAYS) / RECENCY_CAP_DAYS;

      const targets = [...emphasis.entries()]
        .filter(([, value]) => value / total >= TARGET_SHARE)
        .sort((a, b) => b[1] - a[1])
        .map(([group]) => ({ group, status: statusOf.get(group) ?? ("fresh" as RecoveryStatus) }));

      return {
        workoutId: w.id,
        workoutName: w.name,
        score: RECOVERY_WEIGHT * readiness + RECENCY_WEIGHT * recency,
        targets,
        lastDoneDaysAgo: w.lastDoneDaysAgo,
        reason: describe(targets, w.lastDoneDaysAgo),
      };
    })
    .sort((a, b) => b.score - a.score);
}

function joinLabels(groups: string[]): string {
  const labels = groups.map(getMuscleGroupLabel);
  return labels.length <= 1 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

function describe(targets: RankedWorkout["targets"], daysAgo: number | null): string {
  const top = targets.slice(0, 3);
  const fresh = top.filter((t) => t.status === "fresh").map((t) => t.group);
  const tired = top.filter((t) => t.status !== "fresh").map((t) => t.group);
  const parts: string[] = [];
  if (fresh.length) parts.push(`${joinLabels(fresh)} ${fresh.length > 1 ? "are" : "is"} fresh`);
  if (tired.length) parts.push(`${joinLabels(tired)} still recovering`);
  const when =
    daysAgo === null ? "Not done yet." : daysAgo === 0 ? "Done earlier today." : daysAgo === 1 ? "Last done yesterday." : `Last done ${daysAgo} days ago.`;
  return parts.length ? `${parts.join(", ")}. ${when}` : when;
}

/** Loads Workouts, history and Activities from IndexedDB and ranks the non-archived Workouts. */
export async function loadRankedWorkouts(now = Date.now()): Promise<{ ranked: RankedWorkout[]; recovery: MuscleRecovery[] }> {
  const [workouts, exercises, sessions, sets, activities] = await Promise.all([
    db.getAllWorkouts(),
    db.getAllExercises(),
    db.getAllSessions(),
    db.getAllSessionSets(),
    db.getAllActivities(),
  ]);
  const recovery = computeRecovery({ sessions, sets, exercises, activities, now });
  const exerciseById = new Map(exercises.map((e) => [e.id!, e]));

  const candidates: WorkoutCandidate[] = [];
  for (const w of workouts) {
    if (!db.isTemplate(w)) continue;
    const wes = await db.getWorkoutExercises(w.id!);
    if (wes.length === 0) continue;
    const last = sessions
      .filter((s) => s.workoutId === w.id && s.completedAt)
      .reduce<string | null>((max, s) => (max && max > s.completedAt! ? max : s.completedAt), null);
    candidates.push({
      id: w.id!,
      name: w.name,
      exercises: wes.map((we) => ({ focusAreas: exerciseById.get(we.exerciseId)?.focusAreas ?? {}, sets: we.sets })),
      lastDoneDaysAgo: last ? calendarDaysAgo(last, now) : null,
    });
  }
  return { ranked: rankWorkouts(candidates, recovery), recovery };
}
