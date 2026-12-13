import type { Exercise } from "@/types";

const NO_EQUIPMENT = /^(none|no equipment|bodyweight|body weight|n\/a)$/;

/** One equipment tag: lowercase, single spaces, singular ("Dumbbells " → "dumbbell"). */
function normalizeTag(tag: string): string {
  const t = tag.toLowerCase().trim().replace(/\s+/g, " ");
  // ponytail: naive singular: "boxes"/"benches" drop "es", other plurals a trailing "s". Add exceptions if a tag breaks.
  if (/(x|ch|sh)es$/.test(t)) return t.slice(0, -2);
  return /[^s]s$/.test(t) ? t.slice(0, -1) : t;
}

/** Cleaned, de-duplicated tags. Anything meaning "no equipment" is dropped, so bodyweight is an empty list. */
export function normalizeEquipment(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out = tags.map((t) => normalizeTag(String(t))).filter((t) => t && !NO_EQUIPMENT.test(t));
  return [...new Set(out)];
}

/** Older free-text "available equipment" → tags, split at commas, semicolons and lines. Prose like "a band" stays as is. */
export function parseEquipmentText(text: string): string[] {
  return normalizeEquipment(text.split(/[,;\n]/));
}

/** All tags used in the library, sorted. */
export function libraryEquipment(exercises: Exercise[]): string[] {
  return [...new Set(exercises.flatMap((e) => e.equipment ?? []))].sort();
}

/**
 * Whether an Exercise can be done with the available equipment. Untagged Exercises (null) count as possible,
 * and so does everything while no available equipment is set (an empty list means "not set up", not "nothing").
 */
export function canDoWith(exercise: Exercise, available: string[]): boolean {
  return available.length === 0 || (exercise.equipment ?? []).every((tag) => available.includes(tag));
}
