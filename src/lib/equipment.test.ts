import { expect, it } from "vitest";
import { canDoWith, normalizeEquipment, parseEquipmentText } from "./equipment";
import type { Exercise } from "@/types";

it("normalises tags to lowercase singular and drops 'no equipment'", () => {
  expect(normalizeEquipment(["Dumbbells ", "dumbbell", "Resistance  Bands", "Bodyweight", "glass"])).toEqual([
    "dumbbell",
    "resistance band",
    "glass",
  ]);
  expect(normalizeEquipment(null)).toEqual([]);
});

it("parses older free-text available equipment", () => {
  expect(parseEquipmentText("Dumbbells, kettlebell;\nyoga mat")).toEqual(["dumbbell", "kettlebell", "yoga mat"]);
});

it("an Exercise is possible when all its tags are available; untagged counts as possible", () => {
  const ex = (equipment: string[] | null) => ({ equipment }) as Exercise;
  expect(canDoWith(ex(["dumbbell", "bench"]), ["dumbbell"])).toBe(false);
  expect(canDoWith(ex(["dumbbell"]), ["dumbbell", "bench"])).toBe(true);
  expect(canDoWith(ex([]), [])).toBe(true);
  expect(canDoWith(ex(null), [])).toBe(true);
});
