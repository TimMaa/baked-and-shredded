import { expect, it } from "vitest";
import { computeProgression } from "./usePreviousPerformance";
import type { Feedback } from "@/types";

const session = (reps: number, weight: number | null, feedback: Feedback | null = null) => ({
  sessionDate: "2026-12-01",
  feedback,
  sets: [1, 2, 3].map((setNumber) => ({ setNumber, actualReps: reps, actualWeight: weight })),
});

// 2.5 kg handle, 1.25/2.5 kg plates in pairs, plus 1, 2, 3 kg: 1, 2, 2.5, 3, 5, 7.5, 10 …
const dumbbells = [1, 2, 2.5, 3, 5, 7.5, 10];

it("weighted: reps climb within 8-12 first, then the next weight from the kit at 8 reps", () => {
  expect(computeProgression([session(10, 7.5), session(10, 7.5)], 10, 7.5, "kg", dumbbells)).toMatchObject({ suggestedReps: 11, suggestedWeight: 7.5, direction: "up" });
  expect(computeProgression([session(12, 7.5), session(12, 7.5)], 12, 7.5, "kg", dumbbells)).toMatchObject({ suggestedReps: 8, suggestedWeight: 10 });
  expect(computeProgression([session(12, 3), session(12, 3)], 12, 3, "kg", dumbbells)?.suggestedWeight).toBe(5);
});

it("at the heaviest weight of the kit, adds a rep", () => {
  expect(computeProgression([session(12, 10), session(12, 10)], 12, 10, "kg", dumbbells)).toMatchObject({ suggestedWeight: 10, suggestedReps: 13 });
});

it("without a kit, keeps fixed weight steps", () => {
  expect(computeProgression([session(12, 7.5), session(12, 7.5)], 12, 7.5, "kg")?.suggestedWeight).toBe(8.5);
});

it("a target the kit can't make (8.5 kg) done at 7.5 kg counts as hit", () => {
  expect(computeProgression([session(10, 7.5), session(10, 7.5)], 10, 8.5, "kg", dumbbells)).toMatchObject({ suggestedReps: 11, suggestedWeight: 7.5 });
});

it("too easy: one step up after a single Session", () => {
  expect(computeProgression([session(10, 7.5, "easy")], 10, 7.5, "kg", dumbbells)).toMatchObject({ suggestedReps: 11, reason: "too easy last time" });
  expect(computeProgression([session(10, 7.5)], 10, 7.5, "kg", dumbbells)).toBeNull(); // no feedback: wait for a second
});

it("too hard: one step down, to the previous weight at the bottom of the range", () => {
  expect(computeProgression([session(10, 7.5, "hard"), session(10, 7.5)], 10, 7.5, "kg", dumbbells)).toMatchObject({ suggestedReps: 9, suggestedWeight: 7.5, direction: "down" });
  expect(computeProgression([session(8, 10, "hard")], 8, 10, "kg", dumbbells)).toMatchObject({ suggestedReps: 10, suggestedWeight: 7.5 });
});

it("missed twice: one step down; missed once: hold", () => {
  expect(computeProgression([session(6, 7.5), session(6, 7.5)], 10, 7.5, "kg", dumbbells)).toMatchObject({ suggestedReps: 9, reason: "missed twice" });
  expect(computeProgression([session(6, 7.5), session(10, 7.5)], 10, 7.5, "kg", dumbbells)).toMatchObject({ suggestedReps: 10, direction: "hold" });
});

it("timed and bands step both ways", () => {
  expect(computeProgression([session(1, 70, "hard")], 1, 70, "s")?.suggestedWeight).toBe(65);
  expect(computeProgression([session(1, 30), session(1, 30)], 1, 30, "s")?.suggestedWeight).toBe(35);
  expect(computeProgression([session(12, 3), session(12, 3)], 12, 3, "band")?.suggestedWeight).toBe(4);
  expect(computeProgression([session(12, 3, "hard")], 12, 3, "band")?.suggestedWeight).toBe(2);
});

it("doing the reps on a lighter band twice counts as missing, and steps down to it", () => {
  expect(computeProgression([session(12, 2), session(12, 2)], 12, 3, "band")).toMatchObject({ suggestedWeight: 2, reason: "missed twice" });
});

it("bodyweight ignores old body-mass entries", () => {
  expect(computeProgression([session(10, 72), session(10, 72)], 10, null, "kg")?.suggestedReps).toBe(11);
});
