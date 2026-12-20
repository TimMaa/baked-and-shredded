import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDashboard } from "@/hooks/useDashboard";
import { useSessionPlan } from "@/hooks/useSessionPlan";
import { SessionPlanCard } from "@/components/sessions/SessionPlanCard";
import { useRecovery } from "@/hooks/useRecovery";
import { BodyHeatmap } from "@/components/recovery/BodyHeatmap";
import { useActivities, recentActivities } from "@/hooks/useActivities";
import { createDefaultMuscleRatings, totalMusclePoints } from "@/lib/muscleGroups";
import { toLocalDateKey, localDateKeyToISO, calendarDaysAgo } from "@/lib/utils";
import { exportAllData, getLastBackupAt } from "@/lib/dataTransfer";
import * as gemini from "@/lib/gemini";
import { Play, Plus, Clock, CheckCircle2, Loader2, X, Download, Pencil, RotateCcw } from "lucide-react";
import type { Activity } from "@/types";
import type { WeekDay } from "@/hooks/useDashboard";

function WeekStrip({ days }: { days: WeekDay[] }) {
  const trainedCount = days.filter((d) => d.hasWorkout || d.hasActivity).length;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between">
        {days.map((d) => (
          <div key={d.date} className="flex flex-col items-center gap-1">
            <span className={`text-xs ${d.isToday ? "font-bold text-primary" : "text-muted-foreground"}`}>
              {d.dayLabel}
            </span>
            <div
              className={`size-3 rounded-full ${
                d.hasWorkout
                  ? "bg-primary"
                  : d.hasActivity
                    ? "bg-primary/40"
                    : d.isToday
                      ? "border-2 border-primary/40"
                      : "bg-muted"
              }`}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground text-center">
        {trainedCount} session{trainedCount !== 1 ? "s" : ""} this week
      </p>
    </div>
  );
}

const BACKUP_REMINDER_DAYS = 14;

export function HomePage() {
  const navigate = useNavigate();
  const { activeSession, lastSession, weekDays, loading, refresh: refreshDashboard } = useDashboard();
  const sp = useSessionPlan();
  const { recovery, loading: recoveryLoading, refresh: refreshRecovery } = useRecovery();
  const { activities, create: createActivity, remove: removeActivity } = useActivities();
  const recent = recentActivities(activities);
  const [justLogged, setJustLogged] = useState<{ id: number; label: string } | null>(null);

  const [showLogActivity, setShowLogActivity] = useState(false);
  const [activityAiError, setActivityAiError] = useState("");
  const [activityName, setActivityName] = useState("");
  const [activityDuration, setActivityDuration] = useState("");
  const [activityDate, setActivityDate] = useState(() => toLocalDateKey(new Date()));
  const [savingActivity, setSavingActivity] = useState(false);
  const [lastBackup, setLastBackup] = useState(getLastBackupAt);
  const backupDaysAgo = lastBackup ? calendarDaysAgo(lastBackup) : null;
  // Only nag once there is training data worth losing.
  const showBackupReminder = !!lastSession && (backupDaysAgo === null || backupDaysAgo >= BACKUP_REMINDER_DAYS);

  const handleBackup = async () => {
    if ((await exportAllData()) !== "cancelled") setLastBackup(getLastBackupAt());
  };

  // A logged Activity changes Muscle Recovery and the week strip too.
  const afterActivityChange = () => Promise.all([refreshRecovery(), refreshDashboard()]);

  /** One tap: log a recent Activity again now, same minutes and Focus Areas, no Gemini call. */
  const logAgain = async (a: Activity) => {
    const id = await createActivity({
      name: a.name, durationMinutes: a.durationMinutes, muscleGroups: a.muscleGroups,
      performedAt: new Date().toISOString(), notes: null,
    });
    setJustLogged({ id, label: `${a.name} · ${a.durationMinutes} min` });
    await afterActivityChange();
  };

  const undoLogAgain = async () => {
    if (!justLogged) return;
    await removeActivity(justLogged.id);
    setJustLogged(null);
    await afterActivityChange();
  };

  /** Pencil on a chip: the form, filled in, to change minutes or date before logging. */
  const editBeforeLogging = (a: Activity) => {
    setActivityName(a.name);
    setActivityDuration(String(a.durationMinutes));
    setActivityDate(toLocalDateKey(new Date()));
    setShowLogActivity(true);
  };

  const handleLogActivity = async () => {
    if (!activityName.trim() || !activityDuration.trim()) return;
    setSavingActivity(true);

    // A name logged before reuses its classification; only new names (or unclassified ones) ask Gemini.
    const known = recent.find((a) => a.name.trim().toLowerCase() === activityName.trim().toLowerCase());
    let muscleGroups = createDefaultMuscleRatings();
    setActivityAiError("");
    if (known && totalMusclePoints(known.muscleGroups) > 0) {
      muscleGroups = known.muscleGroups;
    } else if (gemini.isConfigured()) {
      try {
        muscleGroups = await gemini.classifyActivity(activityName.trim());
      } catch (e) {
        setActivityAiError(`${(e as Error).message} Logged without muscle groups, so it doesn't count toward recovery.`);
      }
    }

    const isToday = activityDate === toLocalDateKey(new Date());
    await createActivity({
      name: activityName.trim(),
      durationMinutes: Number(activityDuration) || 0,
      muscleGroups,
      performedAt: isToday ? new Date().toISOString() : localDateKeyToISO(activityDate),
      notes: null,
    });

    setActivityName("");
    setActivityDuration("");
    setActivityDate(toLocalDateKey(new Date()));
    setShowLogActivity(false);
    setSavingActivity(false);
    setJustLogged(null);
    await afterActivityChange();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-primary">
          Baked & Shredded
        </h1>
        <p className="text-sm text-muted-foreground">
          The right workout at the right time
        </p>
      </div>

      {showBackupReminder && (
        <Card size="sm">
          <CardContent className="flex items-center justify-between gap-3 pt-3">
            <p className="text-sm">
              {backupDaysAgo === null ? "Your data has never been backed up." : `Last backup ${backupDaysAgo} days ago.`}
            </p>
            <Button size="sm" variant="outline" onClick={handleBackup}>
              <Download className="size-3.5" /> Back up
            </Button>
          </CardContent>
        </Card>
      )}

      {activeSession && (
        <Card className="border-primary/50 bg-primary/5">
          <CardContent className="flex items-center justify-between pt-3">
            <div>
              <p className="text-sm font-medium">Resume Workout</p>
              <p className="text-xs text-muted-foreground">{activeSession.workoutName}</p>
            </div>
            <Button size="sm" onClick={() => navigate("/train")}>
              <Play className="size-3.5" /> Continue
            </Button>
          </CardContent>
        </Card>
      )}

      {!activeSession && (
        <SessionPlanCard
          sp={sp}
          editable={false}
          action={sp.plan && (
            <Button className="w-full" onClick={() => navigate("/train")}>
              <Play className="size-4" /> Go to session
            </Button>
          )}
        />
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Recovery</h3>
        </div>
        {recoveryLoading ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <BodyHeatmap recovery={recovery} />
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Log Activity</h3>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setShowLogActivity(!showLogActivity)}
          >
            {showLogActivity ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
          </Button>
        </div>
        {activityAiError && <p role="alert" className="text-xs text-destructive">{activityAiError}</p>}
        {recent.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {recent.map((a) => (
              <div key={a.id} className="flex items-center rounded-full border border-border bg-card text-xs">
                <button type="button" onClick={() => logAgain(a)} className="flex min-h-9 items-center gap-1 py-1 pl-3 pr-1.5" aria-label={`Log ${a.name}, ${a.durationMinutes} min, now`}>
                  <Plus className="size-3" /> {a.name} <span className="text-muted-foreground">{a.durationMinutes} min</span>
                </button>
                <button type="button" onClick={() => editBeforeLogging(a)} className="flex min-h-9 items-center border-l border-border py-1 pl-1.5 pr-2.5 text-muted-foreground" aria-label={`Edit ${a.name} before logging`}>
                  <Pencil className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        {justLogged && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
            <CheckCircle2 className="size-3.5 text-success" /> Logged {justLogged.label}
            <button type="button" onClick={undoLogAgain} className="flex items-center gap-1 py-1 font-medium text-foreground underline underline-offset-2">
              <RotateCcw className="size-3" /> Undo
            </button>
          </p>
        )}
        {showLogActivity && (
          <Card size="sm">
            <CardContent className="space-y-2 pt-3">
              <Input
                placeholder="Activity name (e.g. Football)"
                value={activityName}
                onChange={(e) => setActivityName(e.target.value)}
              />
              <Input
                placeholder="Duration (minutes)"
                type="number"
                value={activityDuration}
                onChange={(e) => setActivityDuration(e.target.value)}
              />
              <div>
                <label className="text-xs text-muted-foreground">Date</label>
                <Input
                  type="date"
                  value={activityDate}
                  max={toLocalDateKey(new Date())}
                  onChange={(e) => setActivityDate(e.target.value)}
                />
              </div>
              <Button
                className="w-full"
                size="sm"
                onClick={handleLogActivity}
                disabled={!activityName.trim() || !activityDuration.trim() || savingActivity}
              >
                {savingActivity ? (
                  <><Loader2 className="size-3.5 animate-spin" /> Saving...</>
                ) : (
                  <><Plus className="size-3.5" /> Log Activity</>
                )}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">This Week</h3>
        <WeekStrip days={weekDays} />
      </div>

      {lastSession && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Last Session</h3>
          <Card size="sm">
            <CardContent className="flex items-center justify-between pt-3">
              <div>
                <p className="text-sm font-medium">{lastSession.workoutName}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(lastSession.startedAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <CheckCircle2 className="size-3" />
                  {lastSession.completionPct}%
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="size-3" />
                  {lastSession.durationMinutes}m
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
