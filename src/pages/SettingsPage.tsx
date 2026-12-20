import { useRef, useState, useEffect, useCallback } from "react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Download, Upload, Sun, Moon } from "lucide-react";
import { exportAllData, importData, getLastBackupAt } from "@/lib/dataTransfer";
import * as db from "@/lib/db";
import { libraryEquipment } from "@/lib/equipment";
import { EquipmentPicker } from "@/components/workouts/EquipmentPicker";
import { WeightKitEditor } from "@/components/workouts/WeightKitEditor";
import { AnchorPicker } from "@/components/sessions/AnchorPicker";
import { MIN_POOL, MAX_POOL, clearDraft } from "@/lib/planner";
import type { Exercise, UserPreferences } from "@/types";

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const fileRef = useRef<HTMLInputElement>(null);
  const [importMessage, setImportMessage] = useState<{ success: boolean; text: string } | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const libraryTags = libraryEquipment(exercises);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [lastBackup, setLastBackup] = useState(getLastBackupAt);

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  const [backupNote, setBackupNote] = useState<string | null>(null);

  const handleExport = async () => {
    const result = await exportAllData();
    if (result === "cancelled") return;
    setLastBackup(getLastBackupAt());
    setBackupNote(result === "downloaded" ? "Saved to Downloads." : null);
  };

  const loadSettings = useCallback(() => {
    db.getUserPreferences().then(setPrefs);
    db.getActiveExercises().then(setExercises);
  }, []);
  useEffect(loadSettings, [loadSettings]);

  const savePrefs = useCallback(async (patch: Partial<UserPreferences>) => {
    if (!prefs) return;
    const updated = { ...prefs, ...patch };
    setPrefs(updated);
    await db.saveUserPreferences(updated);
    clearDraft(); // today's plan is rebuilt with the new settings
  }, [prefs]);

  // undefined = the default warm-up (Rope Skipping), as the planner reads it.
  const warmupId = prefs?.warmupExerciseId === undefined
    ? exercises.find((e) => /rope skipping/i.test(e.name))?.id ?? null
    : prefs.warmupExerciseId;
  const [anchors, setAnchors] = useState<number[] | null>(null);
  const anchorIds = anchors ?? prefs?.anchorExerciseIds ?? [];
  const changeAnchors = (ids: number[]) => {
    setAnchors(ids);
    if (ids.length >= MIN_POOL && ids.length <= MAX_POOL) savePrefs({ anchorExerciseIds: ids });
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const result = await importData(file);
    setImportMessage({ success: result.success, text: result.message });
    if (result.success) { setAnchors(null); loadSettings(); }
    if (fileRef.current) fileRef.current.value = "";
    setTimeout(() => setImportMessage(null), 5000);
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <span className="text-sm">Theme</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
              {theme === "dark" ? "Light" : "Dark"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Available Equipment</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Select what you have. Built sessions and generated workouts only use exercises you can do with it. Nothing selected means everything is allowed.
          </p>
          {prefs && (
            <EquipmentPicker value={prefs.availableEquipment} options={libraryTags} onChange={(availableEquipment) => savePrefs({ availableEquipment })} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Weights</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            What your weights can be loaded to. Exercises tagged with the same equipment only step up to weights you can make, and add a rep once you're at your heaviest.
          </p>
          {prefs && (
            <WeightKitEditor
              value={prefs.weightKits ?? []}
              tags={[...new Set([...libraryTags, ...prefs.availableEquipment])].sort()}
              onChange={(weightKits) => savePrefs({ weightKits })}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Session Plan</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-center justify-between gap-3 text-sm">
            Warm-up
            <select
              className="max-w-[60%] rounded-md border bg-background px-2 py-1.5 text-sm"
              value={warmupId ?? ""}
              onChange={(e) => savePrefs({ warmupExerciseId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">None</option>
              {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            Rest between Sets
            <select
              className="rounded-md border bg-background px-2 py-1.5 text-sm"
              value={prefs?.restTimerSeconds ?? 90}
              onChange={(e) => savePrefs({ restTimerSeconds: Number(e.target.value) })}
            >
              {[30, 45, 60, 90, 120, 180].map((s) => <option key={s} value={s}>{s < 60 ? `${s} s` : `${s / 60} min`}</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Rest when switching exercise
              <span className="block text-xs text-muted-foreground">Before a set of a different exercise, e.g. when rotating</span>
            </span>
            <select
              className="rounded-md border bg-background px-2 py-1.5 text-sm"
              value={prefs?.switchRestSeconds ?? 30}
              onChange={(e) => savePrefs({ switchRestSeconds: Number(e.target.value) })}
            >
              {[0, 15, 30, 45, 60, 90].map((s) => <option key={s} value={s}>{s === 0 ? "None" : s < 60 ? `${s} s` : `${s / 60} min`}</option>)}
            </select>
          </label>
          <div className="space-y-2">
            <p className="text-sm">Anchors</p>
            <p className="text-xs text-muted-foreground">
              Every session starts with the 2 done least recently, so they come back and can progress. Pick {MIN_POOL}–{MAX_POOL}.
            </p>
            {prefs && <AnchorPicker exercises={exercises} value={anchorIds} onChange={changeAnchors} />}
            {(anchorIds.length < MIN_POOL) && <p className="text-xs text-warning">Pick at least {MIN_POOL} to save.</p>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Data</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-sm">Back up data</span>
              <p className="text-xs text-muted-foreground">
                Last backup: {lastBackup ? lastBackup.toLocaleDateString() : "never"}
                {backupNote && ` · ${backupNote}`}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="size-3.5" /> Back up
            </Button>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-sm">Import data</span>
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="size-3.5" /> Import
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.txt,application/json,text/plain"
              onChange={handleImport}
              className="hidden"
            />
          </div>

          <p className="text-xs text-muted-foreground">
            Storage:{" "}
            {persisted === null
              ? "unknown"
              : persisted
                ? "protected from automatic cleanup"
                : "not protected — the browser may clear it when space runs low. Install the app and back up regularly."}
          </p>

          {importMessage && (
            <p className={`text-xs ${importMessage.success ? "text-success" : "text-destructive"}`}>
              {importMessage.text}
            </p>
          )}
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        Baked & Shredded v{import.meta.env.VITE_APP_VERSION} · built {import.meta.env.VITE_BUILD_TIME}
      </p>
    </div>
  );
}
