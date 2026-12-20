import { useState, useEffect, useCallback } from "react";
import * as db from "@/lib/db";
import type { Activity } from "@/types";

/** The last `n` distinct Activities by name (case-insensitive): the "log again" chips.
 *  Expects most recent first, as getAllActivities() returns them. */
export function recentActivities(activities: Activity[], n = 4): Activity[] {
  const seen = new Set<string>();
  return activities
    .filter((a) => {
      const key = a.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, n);
}

export function useActivities() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const all = await db.getAllActivities();
    setActivities(all);
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const create = useCallback(
    async (activity: Omit<Activity, "id">) => {
      const id = await db.createActivity(activity);
      await refresh();
      return id;
    },
    [refresh]
  );

  const remove = useCallback(
    async (id: number) => {
      await db.deleteActivity(id);
      await refresh();
    },
    [refresh]
  );

  return { activities, loading, create, remove, refresh };
}
