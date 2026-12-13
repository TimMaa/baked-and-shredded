import { GoogleGenAI } from "@google/genai";
import { ALL_MUSCLE_GROUPS, normalizeMuscleRatings } from "@/lib/muscleGroups";
import type { LoadType, MuscleRatings, TargetUnit } from "@/types";
import { LOAD_TYPES, loadTypeFromName } from "@/lib/load";
import { normalizeEquipment } from "@/lib/equipment";

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY as string;

function getClient() {
  return new GoogleGenAI({ apiKey: API_KEY });
}

export function isConfigured(): boolean {
  return !!API_KEY;
}

const MODEL = "gemini-3.1-flash-lite";
const DEADLINE_MS = 90_000;

/** A failed AI call, with a message that can be shown to the user as is. */
function plainError(e: unknown): string {
  const status = (e as { status?: number })?.status;
  const text = `${(e as Error)?.name} ${(e as Error)?.message}`;
  if (typeof navigator !== "undefined" && !navigator.onLine) return "You're offline, so AI isn't available right now.";
  if (status === 429) return "Gemini's limit is reached for now. Try again in a minute.";
  if (status === 401 || status === 403 || /api key/i.test(text)) return "Gemini rejected the API key.";
  if (/timeout|timed out|abort/i.test(text)) return "Gemini took too long to answer. Try again.";
  return "Gemini couldn't answer right now. Try again.";
}

/** One Gemini call returning JSON that matches `schema`. Throws an Error with a user-facing message. */
async function askJson(prompt: string, schema: object): Promise<any> {
  let text: string;
  try {
    const interaction = await getClient().interactions.create(
      {
        model: MODEL,
        input: [{ type: "text", text: prompt }],
        response_format: { type: "text", mime_type: "application/json", schema },
      },
      // One signal for all retries makes the deadline total, not per attempt. No retry on 429: say so at once.
      { fetchOptions: { signal: AbortSignal.timeout(DEADLINE_MS) }, retry_codes: ["408", "409", "5XX"] },
    );
    text = interaction.output_text ?? "";
  } catch (e) {
    console.error("Gemini call failed", e);
    throw new Error(plainError(e));
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Gemini sent an answer the app couldn't read. Try again.");
  }
}

const FOCUS_AREAS_SCHEMA = {
  type: "object",
  properties: Object.fromEntries(ALL_MUSCLE_GROUPS.map((g) => [g, { type: "integer", minimum: 0, maximum: 5 }])),
  required: [...ALL_MUSCLE_GROUPS],
};

const EXERCISE_FIELDS = {
  description: { type: "string" },
  tip: { type: "string" },
  focusAreas: FOCUS_AREAS_SCHEMA,
  unilateral: { type: "boolean" },
  loadType: { type: "string", enum: LOAD_TYPES },
  equipment: { type: "array", items: { type: "string" } },
};
const EXERCISE_REQUIRED = ["description", "tip", "focusAreas", "unilateral", "loadType", "equipment"];

/** Equipment wording shared by every call, so tags stay comparable with the user's available equipment. */
function equipmentInstruction(knownTags: string[] = []): string {
  return `Set "equipment" to the equipment needed, as short lowercase singular nouns (e.g. "dumbbell", "kettlebell", "resistance band", "bench", "pull-up bar", "jump rope"), or [] if none is needed.${
    knownTags.length ? ` Reuse these existing tags where they fit: ${knownTags.join(", ")}.` : ""
  }`;
}
const LOAD_TYPE_INSTRUCTION =
  'Set "loadType" to "weighted" (external load like dumbbells, kettlebells, barbells), "bodyweight" (no added load, progressed by reps), "band" (resistance band) or "timed" (held or done for a duration, e.g. plank, rope skipping).';

/** Validates Gemini's loadType at runtime; an invalid answer falls back to the name heuristic. */
function parseLoadType(value: unknown, name: string): LoadType {
  return LOAD_TYPES.includes(value as LoadType) ? (value as LoadType) : loadTypeFromName(name);
}

const UNILATERAL_INSTRUCTION =
  'Set "unilateral" to true if the exercise works one side/limb at a time (e.g. single-arm row, single-leg RDL, dead bug), false for bilateral movements (e.g. squat, bench press).';

// --- Feature 1: Exercise Classification ---

export interface ExerciseClassification {
  description: string;
  tip: string;
  focusAreas: MuscleRatings;
  unilateral: boolean;
  loadType: LoadType;
  /** Normalised tags; [] = none needed. */
  equipment: string[];
}

export async function classifyExercise(name: string, knownTags: string[] = []): Promise<ExerciseClassification> {
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");
  const parsed = await askJson(
    `You are a strength and conditioning expert. Describe the exercise "${name}":
- description: one sentence describing the exercise and its primary benefit
- tip: one practical execution tip for correct form
- focusAreas: rate each of these muscle groups 0-5 (0=not involved, 5=primary mover): ${muscleList}. The total should not exceed 25. Be accurate about primary movers vs stabilizers.
${UNILATERAL_INSTRUCTION}
${LOAD_TYPE_INSTRUCTION}
${equipmentInstruction(knownTags)}`,
    { type: "object", properties: EXERCISE_FIELDS, required: EXERCISE_REQUIRED },
  );
  return parseExercise(parsed, name);
}

/** Runtime check of one AI-described Exercise; the schema is a request, not a guarantee. */
function parseExercise(parsed: any, name: string): ExerciseClassification {
  return {
    description: String(parsed?.description ?? ""),
    tip: String(parsed?.tip ?? ""),
    focusAreas: normalizeMuscleRatings(parsed?.focusAreas),
    unilateral: parsed?.unilateral === true,
    loadType: parseLoadType(parsed?.loadType, name),
    equipment: normalizeEquipment(parsed?.equipment),
  };
}

// --- Feature 1b: Bulk Exercise Re-analysis ---

export interface BulkAnalysisResult {
  exercises: {
    name: string;
    description: string;
    tip: string;
    focusAreas: MuscleRatings;
    unilateral: boolean;
    loadType: LoadType;
    equipment: string[];
  }[];
}

export async function reanalyzeExercises(
  exercises: { id: number; name: string }[],
  knownTags: string[] = [],
): Promise<BulkAnalysisResult> {
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");
  const parsed = await askJson(
    `You are a strength and conditioning expert. For each of these exercises, give a one-sentence description, one practical form tip, and muscle group ratings.

Exercises:
${exercises.map((e) => `- "${e.name}"`).join("\n")}

focusAreas: rate each of these 0-5 (0=not involved, 5=primary mover): ${muscleList}. Total per exercise should not exceed 25.
${UNILATERAL_INSTRUCTION}
${LOAD_TYPE_INSTRUCTION}
${equipmentInstruction(knownTags)}
Use the EXACT exercise names as given above.`,
    {
      type: "object",
      properties: {
        exercises: {
          type: "array",
          items: { type: "object", properties: { name: { type: "string" }, ...EXERCISE_FIELDS }, required: ["name", ...EXERCISE_REQUIRED] },
        },
      },
      required: ["exercises"],
    },
  );
  const answers: any[] = Array.isArray(parsed?.exercises) ? parsed.exercises : [];
  return {
    exercises: answers.map((ex) => ({ name: String(ex?.name ?? ""), ...parseExercise(ex, String(ex?.name ?? "")) })),
  };
}

// --- Feature 2: Session Plan reason and "suggest something new" ---
// The plan is built deterministically (lib/planner.ts, ADR 0006); Gemini only words the reason and, on request, proposes a new Exercise.

export interface PlanContext {
  exercises: string[];
  /** Calculated reason, used as the fallback and as a factual anchor. */
  reason: string;
  /** The readiness check-in: rough means a lighter session on purpose. */
  readiness: string;
  targets: { muscle: string; status: string }[];
  recentSessions: { exercises: string[]; daysAgo: number }[];
  recentActivities: { name: string; daysAgo: number; durationMinutes: number }[];
}

const ago = (days: number) => (days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);

const MAX_SENTENCE = 200;

export async function explainPlan(ctx: PlanContext): Promise<string> {
  const parsed = await askJson(
    `You are a friendly strength coach. Today's session has already been built: ${ctx.exercises.join(", ")}. Explain in ONE short sentence (max 25 words) why it fits today. Don't suggest different exercises.

Facts:
- Muscles of the rotating exercises and their recovery: ${ctx.targets.map((t) => `${t.muscle} (${t.status})`).join(", ") || "unknown"}
- Summary: ${ctx.reason}
- How the user feels today: ${ctx.readiness}${ctx.readiness === "rough" ? " (so the session is lighter on purpose: fewer sets, no progression)" : ctx.readiness === "fresh" ? " (one extra set on the main lifts)" : ""}
- Recent sessions: ${ctx.recentSessions.map((s) => `${s.exercises.join(", ")} ${ago(s.daysAgo)}`).join("; ") || "none"}
- Recent activities: ${ctx.recentActivities.map((a) => `${a.name} ${a.durationMinutes}min ${ago(a.daysAgo)}`).join("; ") || "none"}`,
    { type: "object", properties: { sentence: { type: "string", maxLength: MAX_SENTENCE } }, required: ["sentence"] },
  );
  const sentence = String(parsed?.sentence ?? "").trim();
  if (!sentence || sentence.length > MAX_SENTENCE) throw new Error("Unusable explanation");
  return sentence;
}

export interface SuggestedExercise extends ExerciseClassification {
  name: string;
}

/** A new Exercise (not in the library) for a rotating slot, working similar muscles with the available equipment. */
export async function suggestNewExercise(input: {
  replacing: string;
  muscles: string[];
  availableEquipment: string[];
  libraryNames: string[];
}): Promise<SuggestedExercise> {
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");
  const parsed = await askJson(
    `You are a strength and conditioning expert. Suggest ONE exercise to replace "${input.replacing}" in today's session. It should mainly work ${input.muscles.join(", ") || "similar muscles"}.
${input.availableEquipment.length ? `Use only this equipment (or none): ${input.availableEquipment.join(", ")}.` : ""}
It must NOT be one of these exercises the user already has: ${input.libraryNames.join(", ")}.
- name: the exercise's common name
- description: one sentence describing the exercise and its primary benefit
- tip: one practical execution tip for correct form
- focusAreas: rate each of these muscle groups 0-5 (0=not involved, 5=primary mover): ${muscleList}. The total should not exceed 25.
${UNILATERAL_INSTRUCTION}
${LOAD_TYPE_INSTRUCTION}
${equipmentInstruction(input.availableEquipment)}`,
    { type: "object", properties: { name: { type: "string" }, ...EXERCISE_FIELDS }, required: ["name", ...EXERCISE_REQUIRED] },
  );
  const name = String(parsed?.name ?? "").trim();
  if (!name) throw new Error("Gemini sent an answer the app couldn't read. Try again.");
  if (input.libraryNames.some((n) => n.toLowerCase() === name.toLowerCase())) throw new Error(`Gemini suggested ${name}, which is already in your library. Try again.`);
  return { name, ...parseExercise(parsed, name) };
}

// --- Feature 3: Natural Language Workout Builder ---

export interface GeneratedWorkoutExercise {
  existingId?: number;
  newExercise?: {
    name: string;
    description: string;
    tip: string;
    focusAreas: MuscleRatings;
    equipment: string[];
    unilateral: boolean;
    loadType: LoadType;
  };
  sets: number;
  targetReps: number;
  targetWeight: number | null;
  targetUnit: TargetUnit;
}

export interface GeneratedWorkout {
  name: string;
  description: string;
  exercises: GeneratedWorkoutExercise[];
}

interface BuilderInput {
  prompt: string;
  availableExercises: {
    id: number;
    name: string;
    muscleGroups: string[];
    loadType?: LoadType;
    recentWeightKg?: number | null;
    bestWeightKg?: number | null;
  }[];
  /** The user's available equipment tags. */
  availableEquipment?: string[];
}

const GENERATED_WORKOUT_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", description: "Short workout name" },
    description: { type: "string", description: "One sentence describing the workout focus" },
    exercises: {
      type: "array",
      items: {
        type: "object",
        properties: {
          existingId: { type: "integer", description: "ID of an exercise from the library" },
          newExercise: {
            type: "object",
            properties: {
              name: { type: "string" },
              ...EXERCISE_FIELDS,
            },
            required: ["name", ...EXERCISE_REQUIRED],
          },
          sets: { type: "integer" },
          targetReps: { type: "integer" },
          targetWeight: { type: ["number", "null"] },
          targetUnit: { type: "string", enum: ["kg", "s", "band"] },
        },
        required: ["sets", "targetReps", "targetWeight", "targetUnit"],
      },
    },
  },
  required: ["name", "description", "exercises"],
};

export async function generateWorkout(input: BuilderInput): Promise<GeneratedWorkout> {
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");

  const librarySection = input.availableExercises.length > 0
    ? `Existing exercise library (prefer these where they fit, reference by existingId):
${input.availableExercises.map((e) => {
  const hist = e.recentWeightKg != null || e.bestWeightKg != null
    ? ` [logged weight — recent: ${e.recentWeightKg ?? "none"}kg, best: ${e.bestWeightKg ?? "none"}kg]`
    : "";
  return `- ID ${e.id}: "${e.name}" (${e.muscleGroups.join(", ")})${e.loadType ? ` load: ${e.loadType}` : ""}${hist}`;
}).join("\n")}`
    : "The user has no exercises yet — create all exercises fresh using newExercise.";

  const equipmentSection = input.availableEquipment?.length
    ? `\nThe user has this equipment available: ${input.availableEquipment.join(", ")}
ONLY suggest exercises that can be performed with this equipment or bodyweight. Do not suggest exercises requiring equipment the user doesn't have.`
    : "";

  const parsed = await askJson(
    `You are a strength and conditioning coach. Create a workout based on this request: "${input.prompt}"
${equipmentSection}

${librarySection}

Rules:
- Pick 4-8 exercises that match the request
- Use "existingId" when a suitable exercise is already in the library
- Use "newExercise" to introduce exercises not in the library that fit the workout
- For newExercise.focusAreas: include ALL these muscle groups rated 0-5: ${muscleList}
- For newExercise.equipment: ${equipmentInstruction(input.availableEquipment).replace('Set "equipment" to ', "")}
- For newExercise.unilateral: true if the exercise works one side/limb at a time (e.g. single-arm row, single-leg RDL), false otherwise
- For newExercise.loadType: ${LOAD_TYPE_INSTRUCTION.replace('Set "loadType" to ', "")}
- targetUnit: "s" for timed exercises, "band" for resistance band exercises, "kg" for weighted and bodyweight exercises
- For timed exercises: targetReps should be 1, targetWeight is the time in seconds
- For band exercises: targetWeight is the band level 1-5 (1 extra light, 2 light, 3 medium, 4 heavy, 5 extra heavy)
- targetWeight guidance (give a real number whenever you reasonably can — null should be rare):
  - If the exercise library above shows a logged weight for this exercise, anchor your estimate to it (use their recent working weight, or progress slightly beyond it if the request implies progression)
  - Otherwise, estimate a conservative starting weight based on typical loads for the movement and any experience signal in the user's request (e.g. "beginner"/"first time" → light; "advanced"/"experienced" → heavier); default to a light, beginner-safe estimate when experience is unclear
  - For bodyweight exercises (no added load), set targetWeight to null
  - For weighted exercises, only use null when no reasonable estimate is possible at all
- Order exercises logically (compound first, isolation last)`,
    GENERATED_WORKOUT_SCHEMA,
  );

  const validIds = new Set(input.availableExercises.map((e) => e.id));

  return {
    name: String(parsed?.name || "AI Workout"),
    description: String(parsed?.description ?? ""),
    exercises: (Array.isArray(parsed?.exercises) ? parsed.exercises : []).map((e: any) => {
      const base = {
        sets: Number(e.sets) || 3,
        targetReps: Number(e.targetReps) || 10,
        targetUnit: (e.targetUnit === "s" || e.targetUnit === "band" ? e.targetUnit : "kg") as TargetUnit,
        targetWeight:
          e.targetUnit === "band"
            ? Math.min(5, Math.max(1, Math.round(Number(e.targetWeight) || 3)))
            : e.targetWeight != null && Number.isFinite(Number(e.targetWeight)) ? Number(e.targetWeight) : null,
      };

      if (e.existingId && validIds.has(e.existingId)) {
        return { ...base, existingId: e.existingId };
      }

      if (e.newExercise && e.newExercise.name) {
        const name = String(e.newExercise.name);
        return {
          ...base,
          newExercise: {
            name,
            ...parseExercise(e.newExercise, name),
          },
        };
      }

      return null;
    }).filter(Boolean) as GeneratedWorkoutExercise[],
  };
}

// --- Feature 4: Activity Classification ---

export async function classifyActivity(name: string): Promise<MuscleRatings> {
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");
  const parsed = await askJson(
    `You are a sports science expert. For the activity "${name}", estimate which muscle groups are worked and how intensely.
Rate each of these 0-5 (0=not involved, 5=heavily worked): ${muscleList}.
Consider the activity holistically — e.g. football works quads, hamstrings, calves, glutes, and core significantly.`,
    FOCUS_AREAS_SCHEMA,
  );
  return normalizeMuscleRatings(parsed);
}
