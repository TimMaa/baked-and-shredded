import { expect, it } from "vitest";
import { computeProgression } from "./usePreviousPerformance";

const session = (reps: number, weight: number | null) => ({
  sessionDate: "2026-12-01",
  sets: [1, 2, 3].map((setNumber) => ({ setNumber, actualReps: reps, actualWeight: weight })),
});

it("hitting a Medium band target twice suggests the Heavy band", () => {
  expect(computeProgression([session(12, 3), session(12, 3)], 12, 3, "band")?.suggestedWeight).toBe(4);
});

it("doing the reps on a lighter band holds steady instead of levelling up", () => {
  const s = computeProgression([session(12, 2), session(12, 2)], 12, 3, "band");
  expect(s?.suggestedWeight).toBe(3);
  expect(s?.reason).toMatch(/Hold steady/);
});

it("bodyweight ignores old body-mass entries", () => {
  expect(computeProgression([session(10, 72), session(10, 72)], 10, null, "kg")?.suggestedReps).toBe(11);
});
