import type { Activity, Exercise, Feedback, Readiness, Session, SessionSet, TargetUnit, UserPreferences } from "@/types";
import { computeRecovery, statusForLoad, type MuscleRecovery, type RecoveryStatus } from "@/lib/recovery";
import { computeProgression } from "@/lib/progression";
import { buildableWeight, DEFAULT_BAND_LEVEL, effectiveWeight, formatSet, unitForLoadType, weightsFor } from "@/lib/load";
import { canDoWith } from "@/lib/equipment";
import { getMuscleGroupLabel } from "@/lib/muscleGroups";

// The Session Planner (ADR 0006): today's Session Plan from history alone, so it works offline and is testable.

export type PlanRole = "warmup" | "anchor" | "rotating";

export interface PlanItem {
  exerciseId: number;
  role: PlanRole;
  sets: number;
  targetReps: number;
  targetWeight: number | null;
  targetUnit: TargetUnit;
  /** Why the targets differ from last time; missing when they're the same (or in older drafts). */
  change?: { kind: "up" | "down" | "comeback"; reason: string };
}

export interface SessionPlan {
  items: PlanItem[];
  targetMinutes: number;
  /** The check-in it was built for; missing (older drafts) means normal. */
  readiness?: Readiness;
  /** Changed by hand since it was built: the reason then stays the calculated one (no Gemini rewording). */
  edited?: boolean;
}

export interface PlanData {
  exercises: Exercise[];
  sessions: Session[];
  sets: SessionSet[];
  activities: Activity[];
  prefs: UserPreferences;
  now?: number;
}

export const DEFAULT_SECONDS_PER_SET = 95;
export const TARGET_MINUTES = [20, 30, 45];
export const ANCHORS_PER_SESSION = 2;
export const DEFAULT_POOL_SIZE = 4;
export const MIN_POOL = 3;
export const MAX_POOL = 6;
const SECONDS_SAMPLE = 10;
const NO_REPEAT_SESSIONS = 2;
const PLATEAU_SESSIONS = 3;
const TARGET_SHARE = 0.15;
/** A rough day: this share of the target time, at most this many Sets per Exercise, targets held. */
const ROUGH_TIME = 0.7;
const ROUGH_SETS = 2;
const MAX_SETS = 5;
const FRESHNESS: Record<RecoveryStatus, number> = { fresh: 1, recovering: 0.5, fatigued: 0 };

interface Performance {
  sessionId: number;
  /** Rough days are kept out of targets and plateaus (held back on purpose); fresh days out of the Set count. */
  readiness: Readiness | null;
  feedback: Feedback | null;
  date: string;
  sets: SessionSet[];
}

/** Back after a break: no Session for COMEBACK_DAYS+. `sessionsSince` counts the Sessions done since (0-2). */
export interface Comeback {
  days: number;
  sessionsSince: number;
  /** completedAt of the last Session before the break. */
  before: string;
}

export const COMEBACK_DAYS = 7;
/** Share of the targets from before the break, by Sessions done since: 80%, 90%, then back to the old targets. */
export const COMEBACK_RAMP = [0.8, 0.9, 1];
const DAY_MS = 86_400_000;

/** Everything the planner derives from the data once: history per Exercise, recovery, time per Set. */
export interface PlanContext {
  data: PlanData;
  byId: Map<number, Exercise>;
  /** Completed Sessions' Sets per Exercise, newest Session first. */
  history: Map<number, Performance[]>;
  /** Exercises done in the last 2 completed Sessions. */
  recentIds: Set<number>;
  recovery: MuscleRecovery[];
  secondsPerSet: number;
  warmupId: number | null;
  poolIds: number[];
  comeback: Comeback | null;
}

export function planContext(data: PlanData): PlanContext {
  const now = data.now ?? Date.now();
  const completed = data.sessions
    .filter((s) => s.completedAt)
    .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!));
  const order = new Map(completed.map((s, i) => [s.id!, i]));
  const readinessOf = new Map(completed.map((s) => [s.id!, s.readiness ?? null]));
  const sessionOf = new Map(completed.map((s) => [s.id!, s]));

  const history = new Map<number, Performance[]>();
  for (const set of data.sets) {
    const i = order.get(set.sessionId);
    if (i === undefined) continue;
    const perfs = history.get(set.exerciseId) ?? [];
    let perf = perfs.find((p) => p.sessionId === set.sessionId);
    if (!perf) {
      const feedback = sessionOf.get(set.sessionId)!.feedback?.[set.exerciseId] ?? null;
      perfs.push((perf = { sessionId: set.sessionId, readiness: readinessOf.get(set.sessionId), feedback, date: completed[i].completedAt!, sets: [] }));
    }
    perf.sets.push(set);
    history.set(set.exerciseId, perfs);
  }
  for (const perfs of history.values()) {
    perfs.sort((a, b) => b.date.localeCompare(a.date));
    for (const p of perfs) p.sets.sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  }

  const recentSessions = new Set(completed.slice(0, NO_REPEAT_SESSIONS).map((s) => s.id));
  const recentIds = new Set(data.sets.filter((s) => recentSessions.has(s.sessionId)).map((s) => s.exerciseId));

  const byId = new Map(data.exercises.map((e) => [e.id!, e]));
  const usable = (id: number | null | undefined) => (id != null && byId.has(id) && !byId.get(id)!.archivedAt ? id : null);
  const warmupId =
    data.prefs.warmupExerciseId === undefined
      ? usable(data.exercises.find((e) => !e.archivedAt && /rope skipping/i.test(e.name))?.id)
      : usable(data.prefs.warmupExerciseId);

  return {
    data,
    byId,
    history,
    recentIds,
    recovery: computeRecovery({ ...data, now }),
    secondsPerSet: secondsPerSet(completed, data.sets),
    warmupId,
    poolIds: (data.prefs.anchorExerciseIds ?? []).filter((id) => usable(id) !== null && id !== warmupId),
    comeback: findComeback(now, completed),
  };
}

/** A break of COMEBACK_DAYS+ between Sessions (or until now) within the last COMEBACK_RAMP.length - 1 Sessions. */
export function findComeback(now: number, completed: Session[]): Comeback | null {
  const times = [now, ...completed.map((s) => new Date(s.completedAt!).getTime())];
  for (let k = 0; k < COMEBACK_RAMP.length && k + 1 < times.length; k++) {
    const gap = times[k] - times[k + 1];
    if (gap >= COMEBACK_DAYS * DAY_MS) return { days: Math.floor(gap / DAY_MS), sessionsSince: k, before: completed[k].completedAt! };
  }
  return null;
}

/** Targets scaled for a comeback: weights snapped down to what can be made, reps and seconds rounded. Bands stay. */
function scaleTarget(unit: TargetUnit, reps: number, weight: number | null, factor: number, weights: number[] | null) {
  if (factor >= 1 || unit === "band") return { reps, weight };
  if (unit === "s") return { reps, weight: weight == null ? weight : Math.max(5, Math.round((weight * factor) / 5) * 5) };
  if (weight == null || weight <= 0) return { reps: Math.max(1, Math.round(reps * factor)), weight };
  const scaled = weight * factor;
  return { reps, weight: weights ? buildableWeight(scaled, weights) : Math.floor(scaled * 2) / 2 };
}

/**
 * Median seconds per Set over the last 10 completed Sessions; 95 s until there's history. Timed Sets (e.g. the
 * Warm-up) are taken out with their logged seconds, since a plan counts those by their own seconds.
 */
export function secondsPerSet(completed: Session[], sets: SessionSet[] = []): number {
  const bySession = new Map<number, SessionSet[]>();
  for (const set of sets) bySession.set(set.sessionId, [...(bySession.get(set.sessionId) ?? []), set]);
  const samples = completed
    .filter((s) => s.setsCompleted > 0)
    .slice(0, SECONDS_SAMPLE)
    .map((s) => {
      const logged = bySession.get(s.id!) ?? [];
      const timed = logged.filter((x) => x.targetUnit === "s");
      const timedSeconds = timed.reduce((sum, x) => sum + (x.actualWeight ?? 0), 0);
      const count = logged.length ? logged.length - timed.length : s.setsCompleted;
      const seconds = (new Date(s.completedAt!).getTime() - new Date(s.startedAt).getTime()) / 1000 - timedSeconds;
      return count > 0 ? seconds / count : 0;
    })
    .filter((x) => x > 0)
    .sort((a, b) => a - b);
  if (samples.length === 0) return DEFAULT_SECONDS_PER_SET;
  const mid = Math.floor(samples.length / 2);
  return Math.round(samples.length % 2 ? samples[mid] : (samples[mid - 1] + samples[mid]) / 2);
}

/** Past Performances of an Exercise in its current unit (a Set's unit is fixed when logged, ADR 0004). */
function performances(ctx: PlanContext, exercise: Exercise, withRough = false): Performance[] {
  const unit = unitForLoadType(exercise.loadType);
  return (ctx.history.get(exercise.id!) ?? [])
    .filter((p) => withRough || p.readiness !== "rough")
    .map((p) => ({
      ...p,
      // Bodyweight Sets from before v1.4.0 carry body mass (ADR 0004): read them as unloaded, like everywhere else.
      sets: p.sets
        .filter((s) => s.targetUnit === unit)
        .map((s) => ({
          ...s,
          targetWeight: effectiveWeight(exercise.loadType, unit, s.targetWeight),
          actualWeight: effectiveWeight(exercise.loadType, unit, s.actualWeight),
        })),
    }))
    .filter((p) => p.sets.length > 0);
}

/**
 * Targets: the progression suggestion, otherwise the last logged targets, otherwise defaults by load type.
 * Rough: at most 2 Sets and targets held. Fresh: one more Set on an Anchor.
 */
export function planItem(ctx: PlanContext, exercise: Exercise, role: PlanRole, readiness: Readiness = "normal"): PlanItem {
  const unit = unitForLoadType(exercise.loadType);
  const counted = performances(ctx, exercise);
  // Done only on rough days: keep those targets (held, no progression) rather than falling back to defaults.
  const onlyRough = counted.length === 0;
  const perfs = onlyRough ? performances(ctx, exercise, true) : counted;
  const last = perfs[0]?.sets.at(-1);
  // A fresh day's extra Set doesn't carry over.
  const usual = perfs.find((p) => p.readiness !== "fresh") ?? perfs[0];
  // Rough-only history has capped Set counts: start a normal day from the default, or it would stay capped.
  let sets = usual && !onlyRough ? Math.min(usual.sets.length, MAX_SETS) : 3;
  let reps = last ? last.targetReps : unit === "s" ? 1 : 10;
  let weight = last ? last.targetWeight : unit === "s" ? 30 : unit === "band" ? DEFAULT_BAND_LEVEL : null;
  const weights = unit === "kg" ? weightsFor(exercise, ctx.data.prefs.weightKits) : null;
  if (weights && weight != null && weight > 0) weight = buildableWeight(weight, weights);
  let change: PlanItem["change"];

  // Back after a break: start from the targets before it, scaled down, and rebuild over the next Sessions.
  const cb = ctx.comeback;
  const beforeBreak = cb ? perfs.find((p) => p.date <= cb.before)?.sets.at(-1) : undefined;
  if (cb && beforeBreak && last) {
    const factor = COMEBACK_RAMP[cb.sessionsSince];
    const base = weights && beforeBreak.targetWeight ? buildableWeight(beforeBreak.targetWeight, weights) : beforeBreak.targetWeight;
    ({ reps, weight } = scaleTarget(unit, beforeBreak.targetReps, base, factor, weights));
    change = {
      kind: "comeback",
      reason: factor < 1 ? `${Math.round(factor * 100)}% after ${cb.days} days off` : `back to your usual after ${cb.days} days off`,
    };
  } else if (last && readiness !== "rough" && !onlyRough) {
    const recent = perfs.slice(0, 5).map((p) => ({
      sessionDate: p.date,
      feedback: p.feedback,
      sets: p.sets.map((s) => ({ setNumber: s.setNumber, actualReps: s.actualReps, actualWeight: s.actualWeight })),
    }));
    const suggestion = computeProgression(recent, reps, weight, unit, weights);
    if (suggestion && suggestion.direction !== "hold") {
      change = { kind: suggestion.direction, reason: `${suggestion.reason} · was ${formatSet(unit, reps, weight, exercise.loadType)}` };
      reps = suggestion.suggestedReps;
      weight = suggestion.suggestedWeight;
    }
  }
  if (readiness === "rough") sets = Math.min(sets, ROUGH_SETS);
  if (readiness === "fresh" && role === "anchor") sets += 1;
  if (role === "warmup") sets = 1;
  const item: PlanItem = { exerciseId: exercise.id!, role, sets, targetReps: reps, targetWeight: effectiveWeight(exercise.loadType, unit, weight), targetUnit: unit };
  return change ? { ...item, change } : item;
}

function lastDone(ctx: PlanContext, id: number): string {
  return ctx.history.get(id)?.[0]?.date ?? ""; // never done sorts first
}

/** Share-weighted freshness of an Exercise's muscles (1 = all fresh) under the given loads. */
function freshness(exercise: Exercise, loads: Map<string, number>): number {
  let total = 0;
  let score = 0;
  for (const [group, rating] of Object.entries(exercise.focusAreas)) {
    if (rating <= 0) continue;
    total += rating;
    score += rating * FRESHNESS[statusForLoad(loads.get(group) ?? 0)];
  }
  return total ? score / total : 1;
}

/** Counts a planned item as already done, so rotation fills around the Warm-up and Anchors. */
function addLoad(loads: Map<string, number>, exercise: Exercise, sets: number) {
  for (const [group, rating] of Object.entries(exercise.focusAreas)) {
    if (rating > 0) loads.set(group, (loads.get(group) ?? 0) + rating * sets);
  }
}

function itemSeconds(ctx: PlanContext, item: PlanItem): number {
  return item.role === "warmup" && item.targetUnit === "s" ? (item.targetWeight ?? 0) * item.sets : item.sets * ctx.secondsPerSet;
}

function doable(ctx: PlanContext, e: Exercise): boolean {
  return !e.archivedAt && canDoWith(e, ctx.data.prefs.availableEquipment);
}

/** Pool Anchors not in `taken`, least recently done first, fresher first on a tie. */
function anchorCandidates(ctx: PlanContext, taken: Set<number>): Exercise[] {
  const loads = new Map(ctx.recovery.map((r) => [r.group, r.load]));
  return ctx.poolIds
    .map((id) => ctx.byId.get(id)!)
    .filter((e) => !taken.has(e.id!) && doable(ctx, e))
    .sort((a, b) => lastDone(ctx, a.id!).localeCompare(lastDone(ctx, b.id!)) || freshness(b, loads) - freshness(a, loads));
}

/** Exercises rotation may pick: not the Warm-up or an Anchor, not "don't suggest", doable, not in the last 2 Sessions. */
function rotationCandidates(ctx: PlanContext, taken: Set<number>, allowRecent = false): Exercise[] {
  return ctx.data.exercises.filter(
    (e) =>
      !taken.has(e.id!) &&
      e.id !== ctx.warmupId &&
      !ctx.poolIds.includes(e.id!) &&
      !e.noSuggest &&
      doable(ctx, e) &&
      (allowRecent || !ctx.recentIds.has(e.id!)),
  );
}

/**
 * Today's Session Plan: Warm-up, 2 Anchors, then Rotating Exercises for the rest of the target time.
 * `keepAnchors` (Rebuild) keeps those Anchors; `avoid` skips these Exercises for rotation where possible.
 */
export function buildPlan(
  ctx: PlanContext,
  targetMinutes: number,
  opts: { keepAnchors?: number[]; avoid?: number[]; readiness?: Readiness } = {},
): SessionPlan {
  const readiness = opts.readiness ?? "normal";
  const items: PlanItem[] = [];
  const taken = new Set<number>();
  const loads = new Map(ctx.recovery.map((r) => [r.group, r.load]));
  const push = (e: Exercise, role: PlanRole) => {
    const item = planItem(ctx, e, role, readiness);
    items.push(item);
    taken.add(e.id!);
    addLoad(loads, e, item.sets);
  };

  if (ctx.warmupId !== null) push(ctx.byId.get(ctx.warmupId)!, "warmup");
  const kept = (opts.keepAnchors ?? []).map((id) => ctx.byId.get(id)).filter((e): e is Exercise => !!e && doable(ctx, e));
  for (const e of kept.length ? kept : anchorCandidates(ctx, taken).slice(0, ANCHORS_PER_SESSION)) push(e, "anchor");

  let budget = targetMinutes * 60 * (readiness === "rough" ? ROUGH_TIME : 1) - items.reduce((sum, item) => sum + itemSeconds(ctx, item), 0);
  const avoid = new Set(opts.avoid);
  const tooLong = new Set<number>();
  for (;;) {
    let pool = rotationCandidates(ctx, taken).filter((e) => !avoid.has(e.id!) && !tooLong.has(e.id!));
    if (pool.length === 0) pool = rotationCandidates(ctx, taken).filter((e) => !tooLong.has(e.id!));
    const best = pool.sort((a, b) => freshness(b, loads) - freshness(a, loads) || lastDone(ctx, a.id!).localeCompare(lastDone(ctx, b.id!)))[0];
    if (!best) break;
    const item = planItem(ctx, best, "rotating", readiness);
    const seconds = itemSeconds(ctx, item);
    if (seconds > budget) {
      tooLong.add(best.id!); // a shorter one may still fit
      continue;
    }
    budget -= seconds;
    push(best, "rotating");
  }
  return { items, targetMinutes, ...(readiness !== "normal" && { readiness }) };
}

/** Up to 3 swaps for a plan item: the next pool Anchors for an Anchor, otherwise the most similar doable Exercises. */
export function alternatives(ctx: PlanContext, plan: SessionPlan, index: number): PlanItem[] {
  const item = plan.items[index];
  const taken = new Set(plan.items.map((i) => i.exerciseId));
  if (item.role === "anchor") return anchorCandidates(ctx, taken).slice(0, 3).map((e) => planItem(ctx, e, "anchor", plan.readiness));

  const current = ctx.byId.get(item.exerciseId);
  const loads = new Map(ctx.recovery.map((r) => [r.group, r.load]));
  let pool = rotationCandidates(ctx, taken);
  if (pool.length < 3) pool = rotationCandidates(ctx, taken, true);
  return pool
    .map((e) => ({ e, score: similarity(current?.focusAreas ?? {}, e.focusAreas) + freshness(e, loads) / 10 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ e }) => planItem(ctx, e, item.role, plan.readiness));
}

/** Overlap of two muscle ratings, 0..1. */
function similarity(a: Record<string, number>, b: Record<string, number>): number {
  const groups = new Set([...Object.keys(a), ...Object.keys(b)]);
  let overlap = 0;
  let total = 0;
  for (const g of groups) {
    overlap += Math.min(a[g] ?? 0, b[g] ?? 0);
    total += Math.max(a[g] ?? 0, b[g] ?? 0);
  }
  return total ? overlap / total : 0;
}

/** A saved draft with unusable items (missing, archived, "don't suggest" in rotation) swapped for their best alternative. */
export function repairPlan(ctx: PlanContext, plan: SessionPlan): SessionPlan {
  // Indices stay those of `plan` throughout; dropped items are filtered out once at the end.
  const items: (PlanItem | null)[] = [...plan.items];
  plan.items.forEach((item, index) => {
    const e = ctx.byId.get(item.exerciseId);
    if (e && !e.archivedAt && !(item.role === "rotating" && e.noSuggest)) return;
    const current = { ...plan, items: items.map((it, i) => it ?? plan.items[i]) };
    items[index] = alternatives(ctx, current, index)[0] ?? null;
  });
  return { ...plan, items: items.filter((it): it is PlanItem => !!it) };
}

/** Plan minutes from the learned time per Set. */
export function planMinutes(ctx: PlanContext, plan: SessionPlan): number {
  return Math.round(plan.items.reduce((sum, item) => sum + itemSeconds(ctx, item), 0) / 60);
}

/** Muscle groups (≥15% of the Exercise) that are fatigued right now. */
export function fatiguedMuscles(ctx: PlanContext, exerciseId: number): string[] {
  const e = ctx.byId.get(exerciseId);
  if (!e) return [];
  const total = Object.values(e.focusAreas).reduce((a, b) => a + Math.max(b, 0), 0) || 1;
  const status = new Map(ctx.recovery.map((r) => [r.group, r.status]));
  return Object.entries(e.focusAreas)
    .filter(([g, rating]) => rating / total >= TARGET_SHARE && status.get(g) === "fatigued")
    .map(([g]) => g);
}

/** Best Set of a Performance as one comparable number: seconds, or load then reps. */
function best(p: Performance): number {
  return Math.max(...p.sets.map((s) => (s.targetUnit === "s" ? s.actualWeight ?? 0 : (s.actualWeight ?? 0) * 1000 + s.actualReps)));
}

/**
 * Plateau: the last 3 Performances never beat the best one before them. Returns the latest Session id
 * (the key for dismissing the hint until something new is logged), or null.
 */
export function plateau(ctx: PlanContext, exerciseId: number): number | null {
  const e = ctx.byId.get(exerciseId);
  if (!e) return null;
  const perfs = performances(ctx, e);
  if (perfs.length <= PLATEAU_SESSIONS) return null;
  const before = Math.max(...perfs.slice(PLATEAU_SESSIONS).map(best));
  return perfs.slice(0, PLATEAU_SESSIONS).every((p) => best(p) <= before) ? perfs[0].sessionId : null;
}

const loaded = (e: Exercise) => (e.loadType === "weighted" || e.loadType === "band" ? 1 : 0);

/** Pool suggestion for first use: loaded Exercises first, then the most logged in the last 10 Sessions. */
export function suggestAnchors(ctx: PlanContext): number[] {
  const counts = new Map<number, number>();
  const sessions = new Set(
    ctx.data.sessions
      .filter((s) => s.completedAt)
      .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))
      .slice(0, SECONDS_SAMPLE)
      .map((s) => s.id),
  );
  for (const s of ctx.data.sets) if (sessions.has(s.sessionId)) counts.set(s.exerciseId, (counts.get(s.exerciseId) ?? 0) + 1);
  return ctx.data.exercises
    .filter((e) => !e.archivedAt && e.id !== ctx.warmupId && e.loadType !== "timed" && canDoWith(e, ctx.data.prefs.availableEquipment))
    // Loaded Exercises first: an Anchor is there to carry progression.
    .sort((a, b) => loaded(b) - loaded(a) || (counts.get(b.id!) ?? 0) - (counts.get(a.id!) ?? 0))
    .slice(0, DEFAULT_POOL_SIZE)
    .map((e) => e.id!);
}

function joinLabels(groups: string[]): string {
  const labels = groups.map(getMuscleGroupLabel);
  return labels.length <= 1 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

/** The muscles a plan's rotation mainly works, biggest first. */
export function rotationFocus(ctx: PlanContext, plan: SessionPlan): string[] {
  const emphasis = new Map<string, number>();
  for (const item of plan.items.filter((i) => i.role === "rotating")) addLoad(emphasis, ctx.byId.get(item.exerciseId)!, item.sets);
  const total = [...emphasis.values()].reduce((a, b) => a + b, 0) || 1;
  return [...emphasis.entries()].filter(([, v]) => v / total >= TARGET_SHARE).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);
}

/**
 * Equipment a plan needs, sorted by tag, each with the target weights to have ready for tags that have a Weight kit
 * (weighted items only). Untagged Exercises add nothing.
 */
export function planEquipment(ctx: PlanContext, plan: SessionPlan): { tag: string; weights: number[] }[] {
  const kitTags = new Set((ctx.data.prefs.weightKits ?? []).map((k) => k.equipment));
  const need = new Map<string, Set<number>>();
  for (const item of plan.items) {
    for (const tag of ctx.byId.get(item.exerciseId)?.equipment ?? []) {
      const weights = need.get(tag) ?? new Set<number>();
      if (item.targetUnit === "kg" && item.targetWeight && kitTags.has(tag)) weights.add(item.targetWeight);
      need.set(tag, weights);
    }
  }
  return [...need].sort(([a], [b]) => a.localeCompare(b)).map(([tag, w]) => ({ tag, weights: [...w].sort((a, b) => a - b) }));
}

/** The calculated one-line reason (Gemini may reword it). */
export function describePlan(ctx: PlanContext, plan: SessionPlan): string {
  const anchors = plan.items.filter((i) => i.role === "anchor").map((i) => ctx.byId.get(i.exerciseId)?.name);
  const focus = rotationFocus(ctx, plan);
  const parts: string[] = [];
  if (anchors.length) parts.push(`${anchors.join(" and ")} ${anchors.length > 1 ? "are" : "is"} due`);
  if (focus.length) parts.push(`the rest works fresh ${joinLabels(focus)}`);
  const day = plan.readiness === "rough" ? "A lighter day: fewer sets, same targets. " : plan.readiness === "fresh" ? "Feeling fresh: one more set on the Anchors. " : "";
  return day + (parts.length ? `${parts.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) : "A plan from your library.");
}

// --- Draft: today's plan with edits, until it's started or the day ends ---

export const DRAFT_KEY = "sessionPlanDraft";

export function readDraft(today: string): SessionPlan | null {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
    return draft?.date === today && Array.isArray(draft.plan?.items) ? draft.plan : null;
  } catch {
    return null;
  }
}

export function saveDraft(today: string, plan: SessionPlan) {
  localStorage.setItem(DRAFT_KEY, JSON.stringify({ date: today, plan }));
}

export function clearDraft() {
  localStorage.removeItem(DRAFT_KEY);
}
