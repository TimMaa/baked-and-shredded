import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlan, clearDraft, plateau, planContext, planItem, readDraft, repairPlan, saveDraft, secondsPerSet, type PlanData } from "./planner";
import type { Exercise, Session, SessionSet, UserPreferences } from "@/types";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString();

const ex = (id: number, name: string, focusAreas: Record<string, number>, more: Partial<Exercise> = {}): Exercise => ({
  id, name, description: null, tip: null, focusAreas, equipment: [], unilateral: false, loadType: "weighted",
  createdAt: "", archivedAt: null, noSuggest: false, ...more,
});

const exercises = [
  ex(1, "Rope Skipping", { calves: 2 }, { loadType: "timed" }),
  ex(2, "Goblet Squat", { quads: 5, glutes: 4 }),
  ex(3, "Bench Press", { chest: 5, triceps: 3 }, { equipment: ["barbell", "bench"] }),
  ex(4, "Bent-Over Row", { back: 5, biceps: 3 }),
  ex(5, "Overhead Press", { shoulders: 5, triceps: 3 }),
  ex(10, "Push-Ups", { chest: 5, triceps: 3 }, { loadType: "bodyweight" }),
  ex(11, "Pull-Aparts", { back: 3, shoulders: 3 }, { loadType: "band" }),
  ex(12, "Plank", { abs: 5 }, { loadType: "timed" }),
  ex(13, "Lunges", { quads: 4, glutes: 4 }, { loadType: "bodyweight" }),
  ex(14, "Curls", { biceps: 5 }),
  ex(15, "Hated Burpees", { quads: 2, chest: 2 }, { loadType: "bodyweight", noSuggest: true }),
  ex(16, "Cable Fly", { chest: 4 }, { equipment: ["cable machine"] }),
];

const prefs: UserPreferences = {
  id: 1, availableEquipment: ["dumbbell", "resistance band"], restTimerSeconds: 90, weeklyFrequencyGoal: 3,
  targetMinutes: 30, anchorExerciseIds: [2, 3, 4, 5],
};

/** A completed Session `daysAgo` with 3 Sets of each Exercise, 20 minutes long. */
function session(id: number, daysAgo: number, exerciseIds: number[]): { session: Session; sets: SessionSet[] } {
  const end = NOW - daysAgo * DAY;
  const sets = exerciseIds.flatMap((exerciseId) =>
    [1, 2, 3].map((setNumber) => ({
      id: id * 100 + exerciseId * 10 + setNumber, sessionId: id, workoutExerciseId: 0, exerciseId, setNumber,
      targetReps: 10, targetWeight: 10, targetUnit: "kg" as const, actualReps: 10, actualWeight: 10,
      status: "expected" as const, completedAt: iso(end - 60000),
    })),
  );
  return {
    session: { id, workoutId: 1, totalSetsPlanned: sets.length, setsCompleted: sets.length, startedAt: iso(end - sets.length * 60000), completedAt: iso(end), rpe: null, notes: null },
    sets,
  };
}

function data(history: ReturnType<typeof session>[], more: Partial<PlanData> = {}): PlanData {
  return { exercises, sessions: history.map((h) => h.session), sets: history.flatMap((h) => h.sets), activities: [], prefs, now: NOW, ...more };
}

const ids = (plan: { items: { exerciseId: number; role: string }[] }, role: string) => plan.items.filter((i) => i.role === role).map((i) => i.exerciseId);

describe("buildPlan", () => {
  // Bench Press needs a barbell: with equipment filtering it can't be an Anchor.
  const history = [session(1, 10, [2, 4]), session(2, 6, [5, 14]), session(3, 3, [13, 12])];

  it("plans the Warm-up, the 2 least recently done doable Anchors, then rotation", () => {
    const plan = buildPlan(planContext(data(history)), 30);
    expect(plan.items[0]).toMatchObject({ exerciseId: 1, role: "warmup", sets: 1 });
    // Goblet Squat and Row were done 10 days ago, Press 6 days ago; Bench needs a barbell.
    expect(ids(plan, "anchor")).toEqual([2, 4]);
    const rotating = ids(plan, "rotating");
    expect(rotating.length).toBeGreaterThan(0);
    // Not from the last 2 Sessions (13, 12, 5, 14), not "don't suggest" (15), not without the equipment (16), not a pool Anchor.
    for (const id of [13, 12, 5, 14, 15, 16, 3]) expect(rotating).not.toContain(id);
  });

  it("counts the planned Anchors as done, so rotation picks other muscles first", () => {
    // Squat and Row planned as Anchors fatigue quads/glutes and back: Push-Ups (chest) beats Lunges (quads).
    const plan = buildPlan(planContext(data([session(1, 10, [2, 4])])), 30);
    const rotating = ids(plan, "rotating");
    expect(rotating.indexOf(10)).toBeLessThan(rotating.includes(13) ? rotating.indexOf(13) : Infinity);
    expect(rotating[0]).not.toBe(13);
  });

  it("fits the target time using the learned time per Set", () => {
    expect(planContext(data(history)).secondsPerSet).toBe(60);
    const ctx = planContext(data([]));
    const short = buildPlan(ctx, 20).items.length;
    const long = buildPlan(ctx, 45).items.length;
    expect(long).toBeGreaterThan(short);
  });

  it("keeps the Anchors on Rebuild and picks different rotating Exercises where it can", () => {
    const ctx = planContext(data([]));
    const first = buildPlan(ctx, 30);
    const again = buildPlan(ctx, 30, { keepAnchors: ids(first, "anchor"), avoid: ids(first, "rotating") });
    expect(ids(again, "anchor")).toEqual(ids(first, "anchor"));
    expect(ids(again, "rotating")[0]).not.toBe(ids(first, "rotating")[0]);
  });

  it("uses every Exercise while no available equipment is set", () => {
    const plan = buildPlan(planContext(data(history, { prefs: { ...prefs, availableEquipment: [] } })), 30);
    expect(ids(plan, "anchor")).toContain(3); // Bench Press, never done
  });

  it("takes targets from the last logged Session and progresses them", () => {
    // Goblet Squat hit 10 × 10 kg twice: try 11 kg.
    const ctx = planContext(data([session(1, 10, [2]), session(2, 8, [2])]));
    expect(planItem(ctx, exercises[1], "anchor")).toMatchObject({ sets: 3, targetReps: 10, targetWeight: 11, targetUnit: "kg" });
    // Never done: defaults by load type.
    expect(planItem(ctx, exercises[6], "rotating")).toMatchObject({ sets: 3, targetReps: 10, targetWeight: 3, targetUnit: "band" });
    expect(planItem(ctx, exercises[0], "warmup")).toMatchObject({ sets: 1, targetReps: 1, targetWeight: 30, targetUnit: "s" });
  });
});

it("time per Set is the median over recent Sessions, 95 s without history", () => {
  expect(secondsPerSet([])).toBe(95);
  const s = (min: number, sets: number) => ({ startedAt: iso(NOW - min * 60000), completedAt: iso(NOW), setsCompleted: sets }) as Session;
  expect(secondsPerSet([s(20, 20), s(40, 20), s(300, 20)])).toBe(120); // one Session left open doesn't skew it
});

it("a draft with a 'don't suggest' Exercise gets that slot refilled", () => {
  const ctx = planContext(data([]));
  const plan = buildPlan(ctx, 30);
  const marked = ids(plan, "rotating")[0];
  const after = planContext(data([], { exercises: exercises.map((e) => (e.id === marked ? { ...e, noSuggest: true } : e)) }));
  const repaired = repairPlan(after, plan);
  expect(ids(repaired, "rotating")).not.toContain(marked);
  expect(repaired.items).toHaveLength(plan.items.length);
});

it("flags a plateau after 3 Sessions without beating the earlier best", () => {
  const h = [session(1, 20, [2]), session(2, 15, [2]), session(3, 10, [2]), session(4, 5, [2])];
  expect(plateau(planContext(data(h)), 2)).toBe(4);
  h[3].sets[0].actualWeight = 12; // a new best
  expect(plateau(planContext(data(h)), 2)).toBeNull();
});

describe("draft", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
  });

  it("is kept for today only", () => {
    saveDraft("2026-12-13", { items: [], targetMinutes: 30 });
    expect(readDraft("2026-12-13")).toEqual({ items: [], targetMinutes: 30 });
    expect(readDraft("2026-12-14")).toBeNull();
  });

  it("a second Session on the same day gets a fresh plan", () => {
    const ctx = planContext(data([]));
    const first = buildPlan(ctx, 30);
    saveDraft("2026-12-13", first);
    clearDraft(); // started
    expect(readDraft("2026-12-13")).toBeNull();
    // The first Session is done: its rotating Exercises are now "in the last 2 Sessions".
    const done = session(1, 0, first.items.map((i) => i.exerciseId));
    const second = buildPlan(planContext(data([done])), 30);
    for (const id of ids(first, "rotating")) expect(ids(second, "rotating")).not.toContain(id);
  });
});
