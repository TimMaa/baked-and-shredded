import { useCallback, useEffect, useState } from "react";
import * as db from "@/lib/db";
import * as gemini from "@/lib/gemini";
import {
  alternatives, buildPlan, clearDraft, describePlan, plateau, planContext, planItem, readDraft, repairPlan,
  rotationFocus, saveDraft, suggestAnchors, type PlanContext, type PlanItem, type SessionPlan,
} from "@/lib/planner";
import { getMuscleGroupLabel } from "@/lib/muscleGroups";
import { calendarDaysAgo, toLocalDateKey } from "@/lib/utils";
import type { Exercise, LoadType, Readiness, WorkoutExercise } from "@/types";

export type StartableExercise = WorkoutExercise & { exerciseName: string; unilateral: boolean; loadType: LoadType };

const DAY = 86400000;
const GENERATED_NAME = "Built session";
const plateauKey = (exerciseId: number) => `plateauDismissed:${exerciseId}`;

async function loadContext(): Promise<PlanContext> {
  const [exercises, sessions, sets, activities, prefs] = await Promise.all([
    db.getAllExercises(), db.getAllSessions(), db.getAllSessionSets(), db.getAllActivities(), db.getUserPreferences(),
  ]);
  return planContext({ exercises, sessions, sets, activities, prefs });
}

/** Today's Session Plan (ADR 0006), the same on Today and Train: built or restored from the draft, editable until started. */
export function useSessionPlan() {
  const [ctx, setCtx] = useState<PlanContext | null>(null);
  const [plan, setPlan] = useState<SessionPlan | null>(null);
  const [suggestedAnchors, setSuggestedAnchors] = useState<number[] | null>(null);
  const [reason, setReason] = useState({ text: "", loading: false });
  const [aiError, setAiError] = useState("");
  const [, setDismissals] = useState(0);

  const commit = useCallback((p: SessionPlan) => {
    setPlan(p);
    saveDraft(toLocalDateKey(new Date()), p);
  }, []);

  const load = useCallback(async () => {
    const c = await loadContext();
    setCtx(c);
    if (!c.data.prefs.anchorExerciseIds) {
      setSuggestedAnchors(suggestAnchors(c));
      return;
    }
    setSuggestedAnchors(null);
    const draft = readDraft(toLocalDateKey(new Date()));
    commit(draft ? repairPlan(c, draft) : buildPlan(c, c.data.prefs.targetMinutes));
  }, [commit]);

  useEffect(() => { load(); }, [load]);

  // The reason: calculated, then reworded by Gemini once per plan (cached for the browser session).
  useEffect(() => {
    if (!ctx || !plan) return;
    const calculated = describePlan(ctx, plan);
    const key = `planReason:${plan.readiness ?? "normal"}:${plan.items.map((i) => i.exerciseId).join(",")}`;
    const cached = sessionStorage.getItem(key);
    // Only a plan the app built gets reworded; after hand edits the calculated reason is the truthful one.
    const askAi = gemini.isConfigured() && !cached && !plan.edited && plan.items.length > 0;
    setReason({ text: cached ?? calculated, loading: askAi });
    if (!askAi) return;
    let cancelled = false;
    const now = Date.now();
    const name = (id: number) => ctx.byId.get(id)?.name ?? "Unknown";
    const status = new Map(ctx.recovery.map((r) => [r.group, r.status]));
    const bySession = new Map<number, Set<string>>();
    for (const s of ctx.data.sets) bySession.set(s.sessionId, (bySession.get(s.sessionId) ?? new Set()).add(name(s.exerciseId)));
    gemini
      .explainPlan({
        exercises: plan.items.map((i) => name(i.exerciseId)),
        reason: calculated,
        readiness: plan.readiness ?? "normal",
        targets: rotationFocus(ctx, plan).map((g) => ({ muscle: getMuscleGroupLabel(g), status: status.get(g) ?? "fresh" })),
        recentSessions: ctx.data.sessions
          .filter((s) => s.completedAt && now - new Date(s.completedAt).getTime() < 14 * DAY)
          .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))
          .slice(0, 4)
          .map((s) => ({ exercises: [...(bySession.get(s.id!) ?? [])], daysAgo: calendarDaysAgo(s.completedAt!, now) })),
        recentActivities: ctx.data.activities
          .filter((a) => now - new Date(a.performedAt).getTime() < 7 * DAY)
          .map((a) => ({ name: a.name, durationMinutes: a.durationMinutes, daysAgo: calendarDaysAgo(a.performedAt, now) })),
      })
      .then((text) => {
        sessionStorage.setItem(key, text);
        if (!cancelled) setReason({ text, loading: false });
      })
      // The calculated reason stays: a quiet fallback, like the recommendation before it.
      .catch(() => { if (!cancelled) setReason({ text: calculated, loading: false }); });
    return () => { cancelled = true; };
  }, [ctx, plan]);

  const replace = (index: number, item: PlanItem | null) => {
    if (!plan) return;
    commit({ ...plan, edited: true, items: plan.items.map((it, i) => (i === index ? item : it)).filter((it): it is PlanItem => !!it) });
  };

  const anchorsOf = (p: SessionPlan) => p.items.filter((i) => i.role === "anchor").map((i) => i.exerciseId);

  return {
    ctx,
    plan,
    reason,
    aiError,
    /** Set until the user has confirmed an Anchor pool once: the suggested pool for the first-use screen. */
    suggestedAnchors,
    exercise: (id: number): Exercise | undefined => ctx?.byId.get(id),
    alternativesFor: (index: number) => (ctx && plan ? alternatives(ctx, plan, index) : []),
    swap: (index: number, item: PlanItem) => replace(index, item),
    remove: (index: number) => replace(index, null),
    add: (exercise: Exercise) => {
      if (ctx && plan) commit({ ...plan, edited: true, items: [...plan.items, planItem(ctx, exercise, "rotating", plan.readiness)] });
    },
    rebuild: () => {
      if (ctx && plan) commit(buildPlan(ctx, plan.targetMinutes, { readiness: plan.readiness, keepAnchors: anchorsOf(plan), avoid: plan.items.filter((i) => i.role === "rotating").map((i) => i.exerciseId) }));
    },
    setTargetMinutes: async (targetMinutes: number) => {
      if (!ctx || !plan) return;
      await db.saveUserPreferences({ ...ctx.data.prefs, targetMinutes });
      commit(buildPlan(ctx, targetMinutes, { readiness: plan.readiness, keepAnchors: anchorsOf(plan) }));
    },
    /** The readiness check-in: rebuilds the plan for it, keeping the Anchors. */
    setReadiness: (readiness: Readiness) => {
      if (ctx && plan) commit(buildPlan(ctx, plan.targetMinutes, { readiness, keepAnchors: anchorsOf(plan) }));
    },
    /** Marks the Exercise "don't suggest" and refills its slot. */
    dontSuggest: async (index: number) => {
      const e = plan && ctx?.byId.get(plan.items[index].exerciseId);
      if (!e || !plan) return;
      await db.updateExercise({ ...e, noSuggest: true });
      const c = await loadContext();
      setCtx(c);
      commit({ ...repairPlan(c, plan), edited: true });
    },
    /** Gemini proposes a new Exercise for a rotating slot; it's added to the library and swapped in. */
    suggestNew: async (index: number) => {
      const current = plan && ctx?.byId.get(plan.items[index].exerciseId);
      if (!current || !ctx || !plan) return;
      setAiError("");
      try {
        const suggestion = await gemini.suggestNewExercise({
          replacing: current.name,
          muscles: Object.entries(current.focusAreas).filter(([, r]) => r >= 3).map(([g]) => getMuscleGroupLabel(g)),
          availableEquipment: ctx.data.prefs.availableEquipment,
          libraryNames: ctx.data.exercises.map((e) => e.name),
        });
        const { name, ...rest } = suggestion;
        const id = await db.createExercise({ name, ...rest });
        const c = await loadContext();
        setCtx(c);
        commit({ ...plan, edited: true, items: plan.items.map((it, i) => (i === index ? planItem(c, c.byId.get(id)!, it.role, plan.readiness) : it)) });
      } catch (e) {
        setAiError((e as Error).message);
      }
    },
    confirmAnchors: async (anchorExerciseIds: number[]) => {
      if (!ctx) return;
      await db.saveUserPreferences({ ...ctx.data.prefs, anchorExerciseIds });
      await load();
    },
    /** The latest Session id if this Exercise has plateaued and the hint wasn't dismissed since, else null. */
    plateauOf: (exerciseId: number) => {
      const at = ctx ? plateau(ctx, exerciseId) : null;
      return at !== null && localStorage.getItem(plateauKey(exerciseId)) !== String(at) ? at : null;
    },
    dismissPlateau: (exerciseId: number, sessionId: number) => {
      localStorage.setItem(plateauKey(exerciseId), String(sessionId));
      setDismissals((n) => n + 1);
    },
    /** Saves the plan as a Generated Workout and clears the draft; returns what useWorkoutSession.startSession needs. */
    start: async (): Promise<{ workoutId: number; exercises: StartableExercise[]; readiness: Readiness } | null> => {
      if (!ctx || !plan || plan.items.length === 0) return null;
      const workoutId = await db.createWorkout({ name: GENERATED_NAME, description: null, generatedAt: new Date().toISOString() });
      for (const [orderIndex, item] of plan.items.entries()) {
        await db.addWorkoutExercise({
          workoutId, exerciseId: item.exerciseId, sets: item.sets, targetReps: item.targetReps,
          targetWeight: item.targetWeight, targetUnit: item.targetUnit, orderIndex,
        });
      }
      clearDraft();
      const exercises = (await db.getWorkoutExercises(workoutId)).map((we) => {
        const e = ctx.byId.get(we.exerciseId)!;
        return { ...we, exerciseName: e.name, unilateral: e.unilateral, loadType: e.loadType };
      });
      return { workoutId, exercises, readiness: plan.readiness ?? "normal" };
    },
    /** After a started plan was discarded (no Sets): bring it back as today's draft, edits included. */
    keepDraft: () => { if (plan) saveDraft(toLocalDateKey(new Date()), plan); },
    reload: load,
  };
}

export type SessionPlanState = ReturnType<typeof useSessionPlan>;
