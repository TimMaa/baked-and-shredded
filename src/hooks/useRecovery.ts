import { useState, useEffect, useCallback } from "react";
import * as db from "@/lib/db";
import { computeRecovery, type MuscleRecovery } from "@/lib/recovery";

export type { MuscleRecovery };

export function useRecovery() {
  const [recovery, setRecovery] = useState<MuscleRecovery[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const [sessions, sets, exercises, activities] = await Promise.all([
      db.getAllSessions(),
      db.getAllSessionSets(),
      db.getAllExercises(),
      db.getAllActivities(),
    ]);
    setRecovery(computeRecovery({ sessions, sets, exercises, activities }));
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { recovery, loading, refresh };
}
