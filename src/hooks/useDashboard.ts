import { useState, useEffect, useCallback } from "react";
import * as db from "@/lib/db";
import { toLocalDateKey } from "@/lib/utils";
import type { Session, Workout } from "@/types";

export interface LastSessionSummary {
  workoutName: string;
  startedAt: string;
  completionPct: number;
  durationMinutes: number;
}

export interface WeekDay {
  date: string;
  dayLabel: string;
  hasWorkout: boolean;
  hasActivity: boolean;
  isToday: boolean;
}

export function useDashboard() {
  const [activeSession, setActiveSession] = useState<(Session & { workoutName: string }) | null>(null);
  const [lastSession, setLastSession] = useState<LastSessionSummary | null>(null);
  const [weekDays, setWeekDays] = useState<WeekDay[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const [sessions, workouts, activities] = await Promise.all([
      db.getAllSessions(),
      db.getAllWorkouts(),
      db.getAllActivities(),
    ]);

    const workoutMap = new Map<number, Workout>(workouts.map((w) => [w.id!, w]));

    const active = sessions.find((s) => s.completedAt === null);
    if (active) {
      const w = workoutMap.get(active.workoutId);
      setActiveSession({ ...active, workoutName: w?.name ?? "Unknown" });
    } else {
      setActiveSession(null);
    }

    const completed = sessions
      .filter((s) => s.completedAt)
      .sort((a, b) => new Date(b.completedAt!).getTime() - new Date(a.completedAt!).getTime());

    if (completed.length > 0) {
      const last = completed[0];
      const w = workoutMap.get(last.workoutId);
      const dur = Math.round(
        (new Date(last.completedAt!).getTime() - new Date(last.startedAt).getTime()) / 60000
      );
      setLastSession({
        workoutName: w?.name ?? "Unknown",
        startedAt: last.startedAt,
        completionPct: last.totalSetsPlanned > 0
          ? Math.round((last.setsCompleted / last.totalSetsPlanned) * 100)
          : 0,
        durationMinutes: dur,
      });
    }

    const now = new Date();
    const dayOfWeek = now.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(now);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() + mondayOffset);

    const dayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const week: WeekDay[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(d.getDate() + i);
      const dateStr = toLocalDateKey(d);
      const todayStr = toLocalDateKey(now);

      const hasWorkout = sessions.some((s) => {
        if (!s.completedAt) return false;
        return toLocalDateKey(new Date(s.startedAt)) === dateStr;
      });

      const hasActivity = activities.some((a) => toLocalDateKey(new Date(a.performedAt)) === dateStr);

      week.push({
        date: dateStr,
        dayLabel: dayLabels[i],
        hasWorkout,
        hasActivity,
        isToday: dateStr === todayStr,
      });
    }
    setWeekDays(week);

    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { activeSession, lastSession, weekDays, loading, refresh };
}
