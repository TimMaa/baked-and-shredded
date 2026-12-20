import { useState, useEffect, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useWorkoutSession } from "@/hooks/useWorkoutSession";
import { usePreviousPerformance } from "@/hooks/usePreviousPerformance";
import { useSessionPlan } from "@/hooks/useSessionPlan";
import { useRestTimer, useWakeLock } from "@/hooks/useSessionAids";
import { SessionPlanCard } from "@/components/sessions/SessionPlanCard";
import { loadRankedWorkouts } from "@/lib/recommendation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SessionStopwatch, formatStopwatchTime } from "@/components/sessions/SessionStopwatch";
import * as db from "@/lib/db";
import { calendarDaysAgo, cn } from "@/lib/utils";
import { formatLoad, formatSet, howToLoad, weightsFor } from "@/lib/load";
import { SetAdjuster } from "@/components/sessions/SetAdjuster";
import { FEEDBACK, type Feedback, type Workout, type WorkoutExercise, type Exercise, type LoadType } from "@/types";
import { Play, Square, Check, SlidersHorizontal, BarChart3, Shuffle, Sparkles, TrendingUp, Lightbulb, ChevronDown, ChevronUp, X } from "lucide-react";

const FEEDBACK_LABEL: Record<Feedback, string> = { easy: "Too easy", right: "Right", hard: "Too hard" };

interface WorkoutOption extends Workout {
  exercises: (WorkoutExercise & { exerciseName: string; exerciseTip: string | null; unilateral: boolean; loadType: LoadType })[];
  lastTrainedDaysAgo: number | null;
}

export function ExecutePage() {
  const [searchParams] = useSearchParams();
  const [workouts, setWorkouts] = useState<WorkoutOption[]>([]);
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<number | null>(null);
  const [loadingWorkouts, setLoadingWorkouts] = useState(true);
  const [showDeviation, setShowDeviation] = useState(false);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [showExercisePicker, setShowExercisePicker] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [starting, setStarting] = useState(false);

  const {
    sessionId, activeSet, completedSets,
    totalSetsPlanned, startedAt, readiness, isComplete, isResuming, remainingExercises,
    stopwatchMs, stopwatchRunning,
    startSession, confirmExpected, recordDeviation, selectNextSet, endSession,
    startStopwatch, pauseStopwatch, resetStopwatch,
  } = useWorkoutSession();

  const sp = useSessionPlan();

  const activeExerciseTip = activeSet ? sp.exercise(activeSet.exerciseId)?.tip ?? null : null;

  const { previous, suggestion: progression } = usePreviousPerformance(
    activeSet?.exerciseId ?? null,
    activeSet?.targetReps ?? 0,
    activeSet?.targetWeight ?? null,
    activeSet?.targetUnit ?? "kg",
    activeSet ? weightsFor(sp.exercise(activeSet.exerciseId), sp.ctx?.data.prefs.weightKits) : null
  );
  // A rough day holds targets on purpose: no "Try" hint.
  const suggestion = readiness === "rough" ? null : progression;

  const loadWorkouts = useCallback(async () => {
    const allWorkouts = await db.getAllWorkouts();
    const allExercises = await db.getAllExercises();
    const allSessions = await db.getAllSessions();
    const now = Date.now();

    const options: WorkoutOption[] = await Promise.all(
      allWorkouts.map(async (w) => {
        const wes = await db.getWorkoutExercises(w.id!);
        const lastSession = allSessions
          .filter((s) => s.workoutId === w.id && s.completedAt)
          .sort((a, b) => new Date(b.completedAt!).getTime() - new Date(a.completedAt!).getTime())[0];
        const lastTrainedDaysAgo = lastSession
          ? calendarDaysAgo(lastSession.completedAt!, now)
          : null;
        return {
          ...w,
          lastTrainedDaysAgo,
          exercises: wes.map((we) => {
            const ex = allExercises.find((e: Exercise) => e.id === we.exerciseId);
            return {
              ...we,
              exerciseName: ex?.name || "Unknown",
              exerciseTip: ex?.tip ?? null,
              unilateral: ex?.unilateral ?? false,
              loadType: ex?.loadType ?? "weighted",
            };
          }),
        };
      })
    );
    // Saved Workouts, best first by the Workout Recommendation (ADR 0003).
    const { ranked } = await loadRankedWorkouts(now);
    const rank = new Map(ranked.map((r, i) => [r.workoutId, i]));
    const filtered = options
      .filter((w) => w.exercises.length > 0 && db.isTemplate(w))
      .sort((a, b) => (rank.get(a.id!) ?? Infinity) - (rank.get(b.id!) ?? Infinity));
    setWorkouts(filtered);

    const preselect = searchParams.get("workoutId");
    if (preselect) {
      const id = Number(preselect);
      if (filtered.some((w) => w.id === id)) {
        setSelectedWorkoutId(id);
        setShowSaved(true);
      }
    }

    setLoadingWorkouts(false);
  }, [searchParams]);

  useEffect(() => { loadWorkouts(); }, [loadWorkouts]);

  const handleStart = async () => {
    const w = workouts.find((w) => w.id === selectedWorkoutId);
    if (!w) return;
    await startSession(w.id!, w.exercises);
  };

  const handleStartPlan = async () => {
    setStarting(true);
    const started = await sp.start();
    if (started) await startSession(started.workoutId, started.exercises, started.readiness);
    setStarting(false);
  };

  const rest = useRestTimer();
  useWakeLock(!!sessionId); // the screen stays on during a Session

  const fullRest = sp.ctx?.data.prefs.restTimerSeconds ?? 90;
  const switchRest = sp.ctx?.data.prefs.switchRestSeconds ?? 30;
  /** The Workout Exercise of the Set just logged: resting for another Set of it takes the full rest, anything else the switch rest. */
  const [restingFrom, setRestingFrom] = useState<number | null>(null);
  const restFor = (workoutExerciseId: number) => (workoutExerciseId === restingFrom ? fullRest : switchRest);

  /** The Exercise whose last Set was just logged: asks "too easy / right / too hard" until answered or the next one ends. */
  const [feedbackFor, setFeedbackFor] = useState<{ exerciseId: number; name: string } | null>(null);
  const giveFeedback = async (feedback: Feedback) => {
    if (sessionId && feedbackFor) await db.setExerciseFeedback(sessionId, feedbackFor.exerciseId, feedback);
    setFeedbackFor(null);
  };

  /** After logging a Set: close the panels, ask for feedback after an Exercise's last Set, and rest unless that was the last Set. */
  const afterSet = () => {
    setShowDeviation(false);
    setShowExercisePicker(false);
    const current = remainingExercises.find((ep) => ep.workoutExerciseId === activeSet!.workoutExerciseId);
    if (current && current.completedSets + 1 >= current.totalSets) setFeedbackFor({ exerciseId: activeSet!.exerciseId, name: activeSet!.exerciseName });
    if (completedSets.length + 1 >= totalSetsPlanned) return;
    // Auto-advance stays on this Exercise while it has Sets left (computeNextSet).
    setRestingFrom(activeSet!.workoutExerciseId);
    rest.start(current && current.completedSets + 1 < current.totalSets ? fullRest : switchRest);
  };

  const handleConfirmExpected = async () => {
    await confirmExpected();
    afterSet();
  };

  /** From the adjuster: unchanged values count as done as planned, anything else is a Deviation (more or less). */
  const handleAdjusted = async (reps: number, weight: number | null) => {
    // Timed Sets always save 1 rep; older ones may hold another targetReps
    if ((activeSet!.targetUnit === "s" || reps === activeSet!.targetReps) && weight === activeSet!.targetWeight) await confirmExpected();
    else await recordDeviation(reps, weight);
    afterSet();
  };

  const handleStopwatchComplete = async () => {
    const seconds = Math.round(stopwatchMs / 1000);
    await recordDeviation(1, seconds);
    afterSet();
  };

  const handleEndSession = async () => {
    const discarded = completedSets.length === 0;
    await endSession();
    setShowEndConfirm(false);
    setFeedbackFor(null);
    rest.skip();
    if (discarded) sp.keepDraft();
    await sp.reload(); // the next plan counts this Session
    await loadWorkouts();
  };

  /** Picking the next Exercise, also while resting: the rest becomes the full or the switch rest. */
  const handleSwitchExercise = (workoutExerciseId: number) => {
    selectNextSet(workoutExerciseId);
    setShowExercisePicker(false);
    if (rest.remaining > 0) rest.setLength(restFor(workoutExerciseId));
  };

  // Loading / resuming state
  if (isResuming) {
    return <div className="text-center text-muted-foreground py-8">Resuming session...</div>;
  }

  // Pre-session state
  if (!sessionId) {
    if (loadingWorkouts) {
      return <div className="text-center text-muted-foreground">Loading...</div>;
    }
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">Train</h1>
          <Link to="/progress" className="text-sm text-muted-foreground hover:text-foreground">
            <BarChart3 className="inline size-4 mr-1" />Progress
          </Link>
        </div>
        <SessionPlanCard
          sp={sp}
          editable
          action={sp.plan && (
            <Button onClick={handleStartPlan} disabled={starting || sp.plan.items.length === 0} className="w-full" size="lg">
              <Play className="size-4" /> Start session
            </Button>
          )}
        />
        <button
          type="button"
          onClick={() => setShowSaved(!showSaved)}
          aria-expanded={showSaved}
          className="flex w-full items-center justify-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          {showSaved ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />} Or use a saved workout
        </button>
        {showSaved && (
          <Card>
            <CardHeader><CardTitle>Saved workouts</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {workouts.map((w, i) => (
                <label
                  key={w.id}
                  className="flex cursor-pointer items-center gap-3 rounded-md border p-3 transition-colors hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type="radio"
                    name="workout"
                    checked={selectedWorkoutId === w.id}
                    onChange={() => setSelectedWorkoutId(w.id!)}
                    className="accent-primary"
                  />
                  <div>
                    <p className="font-medium">
                      {w.name}
                      {i === 0 && <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs font-normal text-primary"><Sparkles className="size-3" /> best fit today</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {w.exercises.length} exercises
                      {w.lastTrainedDaysAgo != null && (
                        <> · last trained {w.lastTrainedDaysAgo === 0 ? "today" : `${w.lastTrainedDaysAgo}d ago`}</>
                      )}
                    </p>
                  </div>
                </label>
              ))}
              {workouts.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No saved workouts. <Link to="/library" className="text-primary">Create one</Link>
                </p>
              )}
              <Button onClick={handleStart} disabled={!selectedWorkoutId} className="w-full" variant="outline">
                <Play className="size-4" /> Start saved workout
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // Active session
  const setsCompleted = completedSets.length;
  const progressPct = totalSetsPlanned > 0 ? (setsCompleted / totalSetsPlanned) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold">
            {setsCompleted} / {totalSetsPlanned} sets
          </h1>
          {startedAt && (
            <p className="text-xs text-muted-foreground">
              Started {new Date(startedAt).toLocaleTimeString()}
            </p>
          )}
        </div>
        <Button variant="destructive" className="h-12 px-5 text-base" onClick={isComplete ? handleEndSession : () => setShowEndConfirm(true)}>
          <Square className="size-5" /> End
        </Button>
      </div>

      <div className="h-2 rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {feedbackFor && (
        <Card>
          <CardContent className="space-y-2 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">How was {feedbackFor.name}?</p>
              <button type="button" aria-label="Skip feedback" onClick={() => setFeedbackFor(null)} className="p-1 text-muted-foreground">
                <X className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FEEDBACK.map((f) => (
                <Button key={f} variant="outline" className="h-12" onClick={() => giveFeedback(f)}>
                  {FEEDBACK_LABEL[f]}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {rest.remaining > 0 && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="flex items-center justify-between gap-2 py-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Rest</p>
              <p className="text-3xl font-bold tabular-nums" role="timer" aria-live="off">
                {Math.floor(rest.remaining / 60)}:{String(rest.remaining % 60).padStart(2, "0")}
              </p>
            </div>
            <div className="flex gap-1.5">
              <Button variant="outline" className="h-12" onClick={() => rest.add(-15)}>−15s</Button>
              <Button variant="outline" className="h-12" onClick={() => rest.add(15)}>+15s</Button>
              <Button variant="secondary" className="h-12" onClick={rest.skip}>Skip</Button>
            </div>
          </CardContent>
          {remainingExercises.length > 1 && (
            <CardContent className="space-y-1.5 pb-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Next</p>
              <div className="flex flex-wrap gap-2">
                {remainingExercises.map((ep) => (
                  <button
                    key={ep.workoutExerciseId}
                    aria-pressed={ep.workoutExerciseId === activeSet?.workoutExerciseId}
                    onClick={() => handleSwitchExercise(ep.workoutExerciseId)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-sm font-medium",
                      ep.workoutExerciseId === activeSet?.workoutExerciseId ? "border-primary bg-primary text-primary-foreground" : "bg-background",
                    )}
                  >
                    {ep.exerciseName} ({ep.completedSets}/{ep.totalSets})
                  </button>
                ))}
              </div>
            </CardContent>
          )}
        </Card>
      )}

      {isComplete && (
        <Card className="border-success/50 bg-success/10">
          <CardContent className="py-4 text-center">
            <Check className="mx-auto size-8 text-success" />
            <p className="mt-2 font-medium text-success">Workout Complete!</p>
          </CardContent>
        </Card>
      )}

      {activeSet && (
        <Card className="border-primary/50">
          <CardContent className="space-y-3 pt-4">
            <div className="text-center">
              <p className="text-lg font-bold">{activeSet.exerciseName}</p>
              {activeExerciseTip && (
                <p className="text-xs text-muted-foreground italic flex items-center justify-center gap-1 mt-0.5">
                  <Lightbulb className="size-3" /> {activeExerciseTip}
                </p>
              )}
              <p className="text-sm text-muted-foreground mt-1">
                Set {activeSet.setNumber}
              </p>
              {activeSet.unilateral && (
                <p className="text-xs text-muted-foreground">Do both sides, then confirm once</p>
              )}
            </div>
            <div className="flex justify-center gap-3">
              {activeSet.targetUnit === "s" ? (
                <Badge variant="secondary">{formatLoad("s", activeSet.targetWeight)}{activeSet.unilateral && " / side"}</Badge>
              ) : (
                <>
                  <Badge variant="secondary">{activeSet.targetReps} reps{activeSet.unilateral && " / side"}</Badge>
                  <Badge variant={formatLoad(activeSet.targetUnit, activeSet.targetWeight, activeSet.loadType) === "No target weight" ? "outline" : "secondary"}>
                    {formatLoad(activeSet.targetUnit, activeSet.targetWeight, activeSet.loadType)}
                  </Badge>
                </>
              )}
            </div>

            {activeSet.loadType === "weighted" && activeSet.targetUnit === "kg" && activeSet.targetWeight != null && (() => {
              const load = howToLoad(activeSet.targetWeight, sp.exercise(activeSet.exerciseId), sp.ctx?.data.prefs.weightKits);
              return load && <p className="-mt-1 text-center text-xs text-muted-foreground">Load: {load}</p>;
            })()}

            {(previous || suggestion) && (
              <div className="rounded-md border bg-muted/30 px-3 py-2 space-y-1">
                {previous && (
                  <p className="text-xs text-muted-foreground">
                    Last time: {previous.sets.map((s) => formatSet(activeSet.targetUnit, s.actualReps, s.actualWeight, activeSet.loadType, activeSet.unilateral)).join(", ")}
                  </p>
                )}
                {suggestion && (
                  <p className="text-xs font-medium text-primary flex items-center gap-1">
                    <TrendingUp className="size-3" />
                    Try: {formatSet(activeSet.targetUnit, suggestion.suggestedReps, suggestion.suggestedWeight, activeSet.loadType, activeSet.unilateral)}
                    <span className="text-muted-foreground font-normal">— {suggestion.reason}</span>
                  </p>
                )}
              </div>
            )}

            {activeSet.targetUnit === "s" && (
              <SessionStopwatch
                ms={stopwatchMs}
                running={stopwatchRunning}
                onStart={startStopwatch}
                onPause={pauseStopwatch}
                onReset={resetStopwatch}
              />
            )}

            <div className="flex gap-2">
              <Button onClick={handleConfirmExpected} className="flex-1 h-16 text-xl">
                <Check className="size-6" /> Confirm
              </Button>
              {activeSet.targetUnit === "s" && stopwatchMs > 0 && (
                <Button variant="secondary" className="h-16 text-xl" onClick={handleStopwatchComplete}>
                  {formatStopwatchTime(stopwatchMs)}
                </Button>
              )}
            </div>

            <Button
              variant="outline"
              className="w-full h-14 text-lg"
              aria-expanded={showDeviation}
              onClick={() => setShowDeviation(!showDeviation)}
            >
              <SlidersHorizontal className="size-5" /> Adjust
            </Button>

            {showDeviation && (
              <SetAdjuster
                key={`${activeSet.workoutExerciseId}-${activeSet.setNumber}`}
                targetReps={activeSet.targetReps}
                targetWeight={activeSet.targetWeight}
                lastWeight={previous?.sets.map((s) => s.actualWeight).filter((w) => w != null && w > 0).at(-1)}
                targetUnit={activeSet.targetUnit}
                loadType={activeSet.loadType}
                onSave={handleAdjusted}
              />
            )}

            {/* Switch exercise — only show if there are other exercises to pick */}
            {remainingExercises.length > 1 && (
              <button
                onClick={() => setShowExercisePicker(!showExercisePicker)}
                className="flex w-full items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors py-2"
              >
                <Shuffle className="size-4" /> Switch exercise
              </button>
            )}

            {showExercisePicker && (
              <div className="flex flex-wrap gap-2">
                {remainingExercises
                  .filter((ep) => ep.workoutExerciseId !== activeSet.workoutExerciseId)
                  .map((ep) => (
                    <button
                      key={ep.workoutExerciseId}
                      onClick={() => handleSwitchExercise(ep.workoutExerciseId)}
                      className="rounded-full border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:border-primary"
                    >
                      {ep.exerciseName} ({ep.completedSets}/{ep.totalSets})
                    </button>
                  ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Fallback picker when no active set and not complete */}
      {!activeSet && !isComplete && remainingExercises.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Choose Next Exercise</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {remainingExercises.map((ep) => (
              <button
                key={ep.workoutExerciseId}
                onClick={() => selectNextSet(ep.workoutExerciseId)}
                className="rounded-full border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:border-primary"
              >
                {ep.exerciseName} ({ep.completedSets}/{ep.totalSets})
              </button>
            ))}
          </CardContent>
        </Card>
      )}

      {completedSets.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium text-muted-foreground">Recent</h3>
          {completedSets.slice(0, 5).map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
            >
              <span>{s.exerciseName} — Set {s.setNumber}</span>
              <Badge variant={s.status === "expected" ? "secondary" : "outline"}>
                {s.status === "expected" ? "as planned" : `${formatSet(s.targetUnit, s.actualReps, s.actualWeight, sp.exercise(s.exerciseId)?.loadType)}`}
              </Badge>
            </div>
          ))}
        </div>
      )}

      {/* End session confirmation dialog */}
      <Dialog open={showEndConfirm} onOpenChange={setShowEndConfirm}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>End Session?</DialogTitle>
            <DialogDescription>
              {setsCompleted === 0
                ? "No sets logged yet, so this session won't be saved."
                : `You've completed ${setsCompleted} of ${totalSetsPlanned} sets. This cannot be undone.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEndConfirm(false)}>
              Continue Training
            </Button>
            <Button variant="destructive" onClick={handleEndSession}>
              End Session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
