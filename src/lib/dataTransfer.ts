import { getDb, isFrozen, normalizeFeedback, normalizePreferences } from "@/lib/db";
import { normalizeEquipment } from "@/lib/equipment";
import { LOAD_TYPES, TARGET_UNITS, normalizeLoadData } from "@/lib/load";
import { READINESS, type Exercise, type Workout, type WorkoutExercise, type Session, type SessionSet, type Activity, type UserPreferences } from "@/types";

interface ExportData {
  version: 2;
  exportedAt: string;
  data: {
    exercises: Exercise[];
    workouts: Workout[];
    workoutExercises: WorkoutExercise[];
    sessions: Session[];
    sessionSets: SessionSet[];
    activities: Activity[];
    userPreferences: UserPreferences[];
  };
}

type LegacyExportData = {
  version: 1;
  exportedAt: string;
  data: {
    exercises: Exercise[];
    workouts: Workout[];
    workoutExercises: WorkoutExercise[];
    sessions: Session[];
    sessionSets: SessionSet[];
  };
};

const LAST_BACKUP_KEY = "lastBackupAt";

export function getLastBackupAt(): Date | null {
  const v = localStorage.getItem(LAST_BACKUP_KEY);
  return v ? new Date(v) : null;
}

export type BackupResult = "shared" | "downloaded" | "cancelled";

/** Exports all data. On phones, opens the share sheet (e.g. save to Google Drive); otherwise downloads. */
export async function exportAllData(): Promise<BackupResult> {
  const db = await getDb();
  const payload: ExportData = {
    version: 2,
    exportedAt: new Date().toISOString(),
    data: {
      exercises: await db.getAll("exercises"),
      workouts: await db.getAll("workouts"),
      workoutExercises: await db.getAll("workoutExercises"),
      sessions: await db.getAll("sessions"),
      sessionSets: await db.getAll("sessionSets"),
      activities: await db.getAll("activities"),
      userPreferences: await db.getAll("userPreferences"),
    },
  };

  const json = JSON.stringify(payload, null, 2);
  const stem = `baked-and-shredded-export-${new Date().toISOString().slice(0, 10)}`;
  // Chrome's share sheet rejects .json / application/json (not on its Web Share allowlist),
  // so the shared copy is the same JSON as .txt. Import accepts both.
  const shareFile = new File([json], `${stem}.txt`, { type: "text/plain" });

  let result: BackupResult = "downloaded";
  if (navigator.canShare?.({ files: [shareFile] })) {
    try {
      await navigator.share({ files: [shareFile], title: "Baked & Shredded backup" });
      result = "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  if (result === "downloaded") download(new File([json], `${stem}.json`, { type: "application/json" }));

  localStorage.setItem(LAST_BACKUP_KEY, payload.exportedAt);
  return result;
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
}

const REQUIRED_STORES = ["exercises", "workouts", "workoutExercises", "sessions", "sessionSets"] as const;
// Older backups include an always-empty personalRecords list: it's validated but not restored (the store is gone since v6).
const OPTIONAL_STORES = ["activities", "personalRecords", "userPreferences"] as const;

/** Parses and validates an export file completely, so import never clears data for a file it can't restore. */
export function parseExport(text: string): ExportData | LegacyExportData {
  const payload = JSON.parse(text);
  if (!payload || (payload.version !== 1 && payload.version !== 2) || typeof payload.data !== "object" || !payload.data) {
    throw new Error("Invalid export file format");
  }
  const check = (store: string, required: boolean) => {
    const rows = payload.data[store];
    if (rows === undefined && !required) return;
    if (!Array.isArray(rows)) throw new Error(`Missing ${store}`);
    for (const row of rows) {
      if (!row || typeof row !== "object" || typeof row.id !== "number") {
        throw new Error(`Invalid record in ${store}`);
      }
    }
  };
  REQUIRED_STORES.forEach((s) => check(s, true));
  if (payload.version === 2) OPTIONAL_STORES.forEach((s) => check(s, false));
  // A unit the app can't show rejects the file; an unknown load type is dropped and inferred again on import.
  for (const row of [...payload.data.workoutExercises, ...payload.data.sessionSets]) {
    if (row.targetUnit !== undefined && !TARGET_UNITS.includes(row.targetUnit)) throw new Error(`Unknown unit "${row.targetUnit}"`);
  }
  for (const exercise of payload.data.exercises) {
    if (exercise.loadType !== undefined && !LOAD_TYPES.includes(exercise.loadType)) delete exercise.loadType;
  }
  return payload;
}

export async function importData(file: File): Promise<{ success: boolean; message: string }> {
  try {
    // Everything non-IndexedDB (file read, parsing, validation) happens before the
    // transaction opens: awaiting other work inside it would auto-commit it.
    const payload = parseExport(await file.text());
    // Older backups predate load types: normalise them like the DB v5 migration does.
    const changed = normalizeLoadData({
      ...payload.data,
      frozenWorkoutIds: new Set(payload.data.workouts.filter(isFrozen).map((w) => w.id!)),
    });
    const merge = <T extends { id?: number }>(rows: T[], updates: T[]) => {
      const byId = new Map(updates.map((u) => [u.id, u]));
      return rows.map((r) => byId.get(r.id) ?? r);
    };
    payload.data.exercises = merge(payload.data.exercises, changed.exercises);
    payload.data.workoutExercises = merge(payload.data.workoutExercises, changed.workoutExercises);

    const db = await getDb();
    const allStores = [
      "exercises", "workouts", "workoutExercises", "sessions", "sessionSets",
      "activities", "userPreferences",
    ] as const;
    const tx = db.transaction([...allStores], "readwrite");

    try {
      await tx.objectStore("sessionSets").clear();
      await tx.objectStore("sessions").clear();
      await tx.objectStore("workoutExercises").clear();
      await tx.objectStore("workouts").clear();
      await tx.objectStore("exercises").clear();
      await tx.objectStore("activities").clear();
      await tx.objectStore("userPreferences").clear();

      for (const item of payload.data.exercises) {
        await tx.objectStore("exercises").put({ ...item, equipment: item.equipment == null ? null : normalizeEquipment(item.equipment) });
      }
      for (const item of payload.data.workouts) {
        await tx.objectStore("workouts").put(item);
      }
      for (const item of payload.data.workoutExercises) {
        await tx.objectStore("workoutExercises").put(item);
      }
      for (const item of payload.data.sessions) {
        await tx.objectStore("sessions").put({ ...item, readiness: READINESS.includes(item.readiness) ? item.readiness : null, feedback: normalizeFeedback(item.feedback) });
      }
      for (const item of payload.data.sessionSets) {
        await tx.objectStore("sessionSets").put(item);
      }

      if (payload.version >= 2) {
        const v2 = payload as ExportData;
        for (const item of v2.data.activities ?? []) {
          await tx.objectStore("activities").put(item);
        }
        for (const item of v2.data.userPreferences ?? []) {
          await tx.objectStore("userPreferences").put(normalizePreferences(item));
        }
      }
    } catch (e) {
      tx.done.catch(() => {});
      try { tx.abort(); } catch { /* already aborted */ }
      throw e;
    }
    await tx.done;

    const counts = [
      payload.data.exercises.length,
      payload.data.workouts.length,
      payload.data.workoutExercises.length,
      payload.data.sessions.length,
      payload.data.sessionSets.length,
    ];
    return {
      success: true,
      message: `Imported ${counts[0]} exercises, ${counts[1]} workouts, ${counts[3]} sessions`,
    };
  } catch (e) {
    return { success: false, message: `Import failed: ${e instanceof Error ? e.message : "Unknown error"}` };
  }
}
