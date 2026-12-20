import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlan, clearDraft, planEquipment, plateau, planContext, planItem, readDraft, repairPlan, saveDraft, secondsPerSet, type PlanData } from "./planner";
import type { Feedback, Exercise, Session, SessionSet, UserPreferences } from "@/types";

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
  id: 1, availableEquipment: ["dumbbell", "resistance band"], restTimerSeconds: 90, switchRestSeconds: 30, weeklyFrequencyGoal: 3,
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
    session: { id, workoutId: 1, totalSetsPlanned: sets.length, setsCompleted: sets.length, startedAt: iso(end - sets.length * 60000), completedAt: iso(end), rpe: null, notes: null, readiness: null, feedback: {} },
    sets,
  };
}

/** Warm-up-only Sessions 1 and 4 days ago: keep older histories from counting as a comeback after a break. */
const recentWarmups = () => [session(90, 1, [1]), session(91, 4, [1])];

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
    // Goblet Squat hit 10 × 10 kg twice: one more rep (8-12 range first).
    const ctx = planContext(data([session(1, 10, [2]), session(2, 8, [2]), ...recentWarmups()]));
    expect(planItem(ctx, exercises[1], "anchor")).toMatchObject({
      sets: 3, targetReps: 11, targetWeight: 10, targetUnit: "kg", change: { kind: "up", reason: "hit it twice · was 10 reps @ 10 kg" },
    });
    // Never done: defaults by load type.
    expect(planItem(ctx, exercises[6], "rotating")).toMatchObject({ sets: 3, targetReps: 10, targetWeight: 3, targetUnit: "band" });
    expect(planItem(ctx, exercises[0], "warmup")).toMatchObject({ sets: 1, targetReps: 1, targetWeight: 30, targetUnit: "s" });
  });

  it("at the top of the rep range, steps up to the next weight the Weight kit can make", () => {
    const weightKits = [{ equipment: "dumbbell", handle: 2.5, plates: [1.25], fixed: [] }];
    const h = [session(1, 10, [2]), session(2, 8, [2])];
    for (const x of h) for (const set of x.sets) Object.assign(set, { targetReps: 12, actualReps: 12 });
    const ctx = planContext(data([...h, ...recentWarmups()], { prefs: { ...prefs, weightKits } }));
    expect(planItem(ctx, exercises[1], "anchor")).toMatchObject({ targetReps: 8, targetWeight: 12.5 });
  });
});

describe("readiness", () => {
  const twice = () => [session(1, 10, [2]), session(2, 8, [2]), ...recentWarmups()]; // Goblet Squat hit 10 × 10 kg twice
  const marked = (h: ReturnType<typeof session>[], readiness: Session["readiness"]) => h.map((x) => ({ ...x, session: { ...x.session, readiness } }));

  it("rough: shorter plan, at most 2 Sets, targets held", () => {
    const ctx = planContext(data(twice()));
    expect(planItem(ctx, exercises[1], "anchor", "rough")).toMatchObject({ sets: 2, targetWeight: 10 });
    const normal = buildPlan(ctx, 45);
    const rough = buildPlan(ctx, 45, { readiness: "rough" });
    expect(rough.readiness).toBe("rough");
    const sets = (p: typeof normal) => p.items.reduce((n, i) => n + i.sets, 0);
    expect(sets(rough)).toBeLessThan(sets(normal) * 0.75);
    expect(rough.items.every((i) => i.sets <= 2)).toBe(true);
  });

  it("fresh: one more Set on an Anchor that doesn't carry over", () => {
    const ctx = planContext(data(twice()));
    expect(planItem(ctx, exercises[1], "anchor", "fresh")).toMatchObject({ sets: 4, targetReps: 11 });
    expect(planItem(ctx, exercises[1], "rotating", "fresh")).toMatchObject({ sets: 3 });
    // After a fresh day with 4 Sets, a normal plan goes back to 3.
    const fresh = session(3, 5, [2]);
    fresh.sets.push({ ...fresh.sets[2], id: 9999, setNumber: 4 });
    const after = planContext(data([...twice(), ...marked([fresh], "fresh")]));
    expect(planItem(after, exercises[1], "anchor")).toMatchObject({ sets: 3 });
  });

  it("rough days don't count for progression or plateaus", () => {
    // Two rough Sessions with lower actuals after a normal one: targets come from the normal history.
    const rough = marked([session(3, 6, [2]), session(4, 4, [2])], "rough");
    for (const r of rough) for (const s of r.sets) s.actualReps = 6;
    const ctx = planContext(data([...twice(), ...rough]));
    expect(planItem(ctx, exercises[1], "anchor")).toMatchObject({ targetReps: 11 });
    const h = [session(1, 20, [2]), session(2, 15, [2]), session(3, 10, [2]), ...marked([session(4, 5, [2])], "rough")];
    expect(plateau(planContext(data(h)), 2)).toBeNull(); // only 3 counted Sessions
  });

  it("an Exercise done only on rough days keeps its last targets", () => {
    const only = marked([session(1, 10, [2]), session(2, 8, [2])], "rough");
    for (const r of only) r.sets.pop(); // capped at 2 Sets on rough days
    expect(planItem(planContext(data([...only, ...recentWarmups()])), exercises[1], "anchor")).toMatchObject({ sets: 3, targetReps: 10, targetWeight: 10 });
  });
});

describe("feedback and comeback", () => {
  const withFeedback = (h: ReturnType<typeof session>, feedback: Feedback) => ({ ...h, session: { ...h.session, feedback: { 2: feedback } } });

  it("too hard last time steps the plan down, too easy steps it up after one Session", () => {
    const hard = planContext(data([session(1, 5, [2]), withFeedback(session(2, 3, [2]), "hard"), session(3, 1, [1])]));
    expect(planItem(hard, exercises[1], "anchor")).toMatchObject({ targetReps: 9, change: { kind: "down", reason: "too hard last time · was 10 reps @ 10 kg" } });
    const easy = planContext(data([withFeedback(session(2, 3, [2]), "easy"), session(3, 1, [1])]));
    expect(planItem(easy, exercises[1], "anchor")).toMatchObject({ targetReps: 11, change: { kind: "up" } });
  });

  it("after 7+ days off: 80%, then 90%, then the old targets, from the targets before the break", () => {
    const before = () => [session(1, 30, [2]), session(2, 28, [2])]; // hit 10 × 10 kg twice, then a break
    expect(planItem(planContext(data(before())), exercises[1], "anchor")).toMatchObject({
      targetReps: 10, targetWeight: 8, change: { kind: "comeback", reason: "80% after 28 days off" },
    });
    const one = [...before(), session(3, 2, [2])];
    for (const set of one[2].sets) Object.assign(set, { targetWeight: 8, actualWeight: 8 });
    expect(planItem(planContext(data(one)), exercises[1], "anchor")).toMatchObject({ targetWeight: 9 });
    const two = [...one, session(4, 1, [1])];
    expect(planItem(planContext(data(two)), exercises[1], "anchor")).toMatchObject({ targetWeight: 10, change: { reason: "back to your usual after 26 days off" } });
    const three = [...two, session(5, 0, [1])];
    expect(planItem(planContext(data(three)), exercises[1], "anchor").change?.kind).not.toBe("comeback");
  });

  it("a comeback snaps weights down to what the Weight kit can make", () => {
    const weightKits = [{ equipment: "dumbbell", handle: 2.5, plates: [1.25], fixed: [] }];
    const h = [session(1, 30, [2])];
    for (const set of h[0].sets) Object.assign(set, { targetWeight: 12.5, actualWeight: 12.5 });
    expect(planItem(planContext(data(h, { prefs: { ...prefs, weightKits } })), exercises[1], "anchor").targetWeight).toBe(10);
  });
});

it("plan equipment: tags of the planned Exercises, with the weights to have ready for kit tags", () => {
  const weightKits = [{ equipment: "dumbbell", handle: 2.5, plates: [1.25], fixed: [] }];
  const ctx = planContext(data([], { prefs: { ...prefs, weightKits } }));
  const plan = {
    targetMinutes: 30,
    items: [
      { exerciseId: 3, role: "anchor" as const, sets: 3, targetReps: 10, targetWeight: 20, targetUnit: "kg" as const }, // barbell, bench
      { exerciseId: 2, role: "anchor" as const, sets: 3, targetReps: 10, targetWeight: 10, targetUnit: "kg" as const }, // no equipment
    ],
  };
  expect(planEquipment(ctx, plan)).toEqual([{ tag: "barbell", weights: [] }, { tag: "bench", weights: [] }]);
  const tagged = planContext(data([], { exercises: exercises.map((e) => (e.id === 2 ? { ...e, equipment: ["dumbbell"] } : e)), prefs: { ...prefs, weightKits } }));
  expect(planEquipment(tagged, plan)).toEqual([{ tag: "barbell", weights: [] }, { tag: "bench", weights: [] }, { tag: "dumbbell", weights: [10] }]);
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

describe("review fixes (planty, v1.8.1)", () => {
  /** Push-Ups (bodyweight, id 10) Sessions: `weight` as logged (old ones carry body mass), reps per Set. */
  const pushUps = (id: number, daysAgo: number, weight: number | null, reps: number) => {
    const h = session(id, daysAgo, [10]);
    for (const s of h.sets) Object.assign(s, { targetWeight: weight, actualWeight: weight, targetReps: reps, actualReps: reps });
    return h;
  };

  it("old body-mass Sets don't make a bodyweight Exercise plateau forever", () => {
    const h = [pushUps(1, 30, 72, 12), pushUps(2, 20, null, 13), pushUps(3, 10, null, 14), pushUps(4, 5, null, 15)];
    expect(plateau(planContext(data(h)), 10)).toBeNull();
  });

  it("a bodyweight Exercise last logged with body mass progresses by reps", () => {
    const ctx = planContext(data([pushUps(1, 10, 72, 12), pushUps(2, 5, 72, 12)]));
    expect(planItem(ctx, exercises[5], "rotating")).toMatchObject({ targetReps: 13, targetWeight: null });
  });

  it("repairs two broken items even when the first has no alternative", () => {
    // Pool of exactly the 2 planned Anchors: an archived Anchor has nothing to swap in and is dropped.
    const p = { ...prefs, anchorExerciseIds: [2, 4] };
    const ctx = planContext(data([], { prefs: p }));
    const plan = buildPlan(ctx, 30);
    const rotating = ids(plan, "rotating");
    const broken = exercises.map((e) => (e.id === 2 ? { ...e, archivedAt: "x" } : e.id === rotating[0] ? { ...e, noSuggest: true } : e));
    const repaired = repairPlan(planContext(data([], { prefs: p, exercises: broken })), plan);
    expect(ids(repaired, "anchor")).toEqual([4]);
    expect(ids(repaired, "rotating")).not.toContain(rotating[0]);
    for (const id of rotating.slice(1)) expect(ids(repaired, "rotating")).toContain(id); // nothing good vanished
    expect(repaired.items).toHaveLength(plan.items.length - 1);
  });

  it("skips a rotating pick that doesn't fit and takes a shorter one", () => {
    // Only Plank (5 Sets last time, done longest ago: the top pick) and Curls (3 Sets) can rotate.
    const plank = session(1, 30, [12]);
    plank.sets.push({ ...plank.sets[0], id: 9991, setNumber: 4 }, { ...plank.sets[0], id: 9992, setNumber: 5 });
    for (const set of plank.sets) Object.assign(set, { targetUnit: "s", targetWeight: 30, actualWeight: 30, targetReps: 1, actualReps: 1 });
    const library = exercises.filter((e) => [2, 4, 12, 14].includes(e.id!));
    const h = [plank, session(2, 25, [14]), session(3, 10, [2, 4]), session(4, 5, [2, 4])];
    const ctx = { ...planContext(data(h, { exercises: library, prefs: { ...prefs, warmupExerciseId: null, anchorExerciseIds: [2, 4] } })), secondsPerSet: 95 };
    // 15 min − 2 Anchors × 3 × 95 s leaves 330 s: Plank needs 475, Curls 285.
    expect(ids(buildPlan(ctx, 15), "rotating")).toEqual([14]);
  });

  it("time per Set leaves out timed Sets and their seconds", () => {
    // 25 min: a 5-minute Rope Skipping Set plus 20 Sets of 60 s.
    const h = session(1, 1, [2]);
    const s = { ...h.session, startedAt: iso(NOW - DAY - 25 * 60000), completedAt: iso(NOW - DAY), setsCompleted: 21 };
    const sets = [
      { ...h.sets[0], targetUnit: "s" as const, actualWeight: 300 },
      ...Array.from({ length: 20 }, (_, i) => ({ ...h.sets[0], id: 500 + i })),
    ];
    expect(secondsPerSet([s], sets)).toBe(60);
  });
});
