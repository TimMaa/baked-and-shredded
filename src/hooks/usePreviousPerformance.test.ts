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

// 2.5 kg handle, 1.25/2.5 kg plates in pairs, plus 1, 2, 3 kg: 1, 2, 2.5, 3, 5, 7.5, 10 …
const dumbbells = [1, 2, 2.5, 3, 5, 7.5, 10];

it("steps up to the next weight the kit can make", () => {
  expect(computeProgression([session(10, 7.5), session(10, 7.5)], 10, 7.5, "kg", dumbbells)?.suggestedWeight).toBe(10);
  expect(computeProgression([session(10, 3), session(10, 3)], 10, 3, "kg", dumbbells)?.suggestedWeight).toBe(5);
});

it("a target the kit can't make (8.5 kg) done at 7.5 kg counts as hit", () => {
  expect(computeProgression([session(10, 7.5), session(10, 7.5)], 10, 8.5, "kg", dumbbells)?.suggestedWeight).toBe(10);
});

it("at the heaviest weight of the kit, adds a rep", () => {
  expect(computeProgression([session(10, 10), session(10, 10)], 10, 10, "kg", dumbbells)).toMatchObject({ suggestedWeight: 10, suggestedReps: 11 });
});

it("without a kit, keeps fixed steps", () => {
  expect(computeProgression([session(10, 7.5), session(10, 7.5)], 10, 7.5, "kg")?.suggestedWeight).toBe(8.5);
});
