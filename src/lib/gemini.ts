import { GoogleGenAI } from "@google/genai";
import { ALL_MUSCLE_GROUPS } from "@/lib/muscleGroups";
import type { LoadType, MuscleRatings, TargetUnit } from "@/types";
import { loadTypeFromName } from "@/lib/load";

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY as string;

function getClient() {
  return new GoogleGenAI({ apiKey: API_KEY });
}

export function isConfigured(): boolean {
  return !!API_KEY;
}

const LOAD_TYPES: LoadType[] = ["weighted", "bodyweight", "band", "timed"];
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
}

export async function classifyExercise(name: string): Promise<ExerciseClassification> {
  const client = getClient();
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");

  const interaction = await client.interactions.create({
    model: "gemini-3.1-flash-lite",
    input: [
      {
        type: "text",
        text: `You are a strength and conditioning expert. For the exercise "${name}", return ONLY a JSON object (no markdown, no code fences, no explanation):

{
  "description": "One sentence describing the exercise and its primary benefit",
  "tip": "One practical execution tip for correct form",
  "focusAreas": { "Chest": 0, "Back": 0, ... },
  "unilateral": false,
  "loadType": "weighted"
}

focusAreas must include ALL of these muscle groups: ${muscleList}
Rate each muscle group 0-5 (0=not involved, 5=primary mover).
The total of all ratings should not exceed 25.
Be accurate about which muscles are primary movers vs stabilizers.
${UNILATERAL_INSTRUCTION}
${LOAD_TYPE_INSTRUCTION}`,
      },
    ],
  });

  const text = (interaction.output_text ?? "").trim();
  return parseClassification(text, name);
}

function parseClassification(text: string, name: string): ExerciseClassification {
  const jsonStr = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(jsonStr);

  const focusAreas: MuscleRatings = {};
  for (const group of ALL_MUSCLE_GROUPS) {
    const val = Number(parsed.focusAreas?.[group]);
    focusAreas[group] = Number.isInteger(val) && val >= 0 && val <= 5 ? val : 0;
  }

  return {
    description: parsed.description || "",
    tip: parsed.tip || "",
    focusAreas,
    unilateral: parsed.unilateral === true,
    loadType: parseLoadType(parsed.loadType, name),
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
  }[];
}

export async function reanalyzeExercises(
  exercises: { id: number; name: string }[]
): Promise<BulkAnalysisResult> {
  const client = getClient();
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");

  const interaction = await client.interactions.create({
    model: "gemini-3.1-flash-lite",
    input: [
      {
        type: "text",
        text: `You are a strength and conditioning expert. Analyze these exercises and return improved descriptions, tips, and muscle group ratings.

Exercises:
${exercises.map((e) => `- "${e.name}"`).join("\n")}

Return ONLY a JSON object (no markdown, no code fences, no explanation):
{"exercises":[{"name":"<exact name>","description":"One sentence describing the exercise","tip":"One practical form tip","focusAreas":{"Chest":0,"Back":0,...},"unilateral":false,"loadType":"weighted"}]}

focusAreas must include ALL of these muscle groups: ${muscleList}
Rate each 0-5 (0=not involved, 5=primary mover). Total per exercise should not exceed 25.
${UNILATERAL_INSTRUCTION}
${LOAD_TYPE_INSTRUCTION}
Use the EXACT exercise names as given above.`,
      },
    ],
  });

  const text = (interaction.output_text ?? "").trim();
  if (!text) throw new Error("Empty response from Gemini");

  const jsonStr = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(jsonStr);

  return {
    exercises: (parsed.exercises || []).map((ex: any) => {
      const focusAreas: MuscleRatings = {};
      for (const group of ALL_MUSCLE_GROUPS) {
        const val = Number(ex.focusAreas?.[group]);
        focusAreas[group] = Number.isInteger(val) && val >= 0 && val <= 5 ? val : 0;
      }
      return {
        name: ex.name || "",
        description: ex.description || "",
        tip: ex.tip || "",
        focusAreas,
        unilateral: ex.unilateral === true,
        loadType: parseLoadType(ex.loadType, ex.name || ""),
      };
    }),
  };
}

// --- Feature 2: Workout Recommendation explanation ---
// The Workout is picked deterministically (lib/recommendation.ts); Gemini only explains the pick.

export interface RecommendationContext {
  workoutName: string;
  /** Deterministic reason, used as the fallback and as a factual anchor. */
  reason: string;
  targets: { muscle: string; status: string }[];
  recentSessions: { workoutName: string; daysAgo: number }[];
  recentActivities: { name: string; daysAgo: number; durationMinutes: number }[];
}

const ago = (days: number) => (days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);

export async function explainRecommendation(ctx: RecommendationContext): Promise<string> {
  const client = getClient();
  const interaction = await client.interactions.create({
    model: "gemini-3.1-flash-lite",
    input: [
      {
        type: "text",
        text: `You are a friendly strength coach. Today's workout has already been chosen: "${ctx.workoutName}". Explain in ONE short sentence (max 25 words) why it fits today. Don't suggest a different workout.

Facts:
- Main muscles of this workout and their recovery: ${ctx.targets.map((t) => `${t.muscle} (${t.status})`).join(", ") || "unknown"}
- Summary: ${ctx.reason}
- Recent sessions: ${ctx.recentSessions.map((s) => `"${s.workoutName}" ${ago(s.daysAgo)}`).join("; ") || "none"}
- Recent activities: ${ctx.recentActivities.map((a) => `${a.name} ${a.durationMinutes}min ${ago(a.daysAgo)}`).join("; ") || "none"}

Return only the sentence, no quotes or markdown.`,
      },
    ],
  });
  const text = (interaction.output_text ?? "").trim();
  if (!text) throw new Error("Empty response from Gemini");
  return text;
}

// --- Feature 3: Natural Language Workout Builder ---

export interface GeneratedWorkoutExercise {
  existingId?: number;
  newExercise?: {
    name: string;
    description: string;
    tip: string;
    focusAreas: MuscleRatings;
    equipment: string[] | null;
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
  availableEquipment?: string;
}

export async function generateWorkout(input: BuilderInput): Promise<GeneratedWorkout> {
  const client = getClient();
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

  const equipmentSection = input.availableEquipment
    ? `\nThe user has this equipment available: "${input.availableEquipment}"
ONLY suggest exercises that can be performed with this equipment or bodyweight. Do not suggest exercises requiring equipment the user doesn't have.`
    : "";

  const interaction = await client.interactions.create({
    model: "gemini-3.1-flash-lite",
    input: [
      {
        type: "text",
        text: `You are a strength and conditioning coach. Create a workout based on this request: "${input.prompt}"
${equipmentSection}

${librarySection}

Return ONLY a JSON object (no markdown, no code fences):
{
  "name": "Short workout name",
  "description": "One sentence describing the workout focus",
  "exercises": [
    { "existingId": 42, "sets": 3, "targetReps": 10, "targetWeight": 20, "targetUnit": "kg" },
    { "newExercise": { "name": "Exercise Name", "description": "One sentence what it works", "tip": "One form cue", "focusAreas": { "Chest": 0, "Back": 0, ... }, "equipment": ["dumbbell"], "unilateral": false, "loadType": "weighted" }, "sets": 3, "targetReps": 10, "targetWeight": 20, "targetUnit": "kg" }
  ]
}

Rules:
- Pick 4-8 exercises that match the request
- Use "existingId" when a suitable exercise is already in the library
- Use "newExercise" to introduce exercises not in the library that fit the workout
- For newExercise.focusAreas: include ALL these muscle groups rated 0-5: ${muscleList}
- For newExercise.equipment: list required equipment as short strings (e.g. ["dumbbell", "bench"]), or null for bodyweight-only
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
      },
    ],
  });

  const text = (interaction.output_text ?? "").trim();
  const jsonStr = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(jsonStr);

  const validIds = new Set(input.availableExercises.map((e) => e.id));

  return {
    name: parsed.name || "AI Workout",
    description: parsed.description || "",
    exercises: (parsed.exercises || []).map((e: any) => {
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
        const fa: MuscleRatings = {};
        for (const g of ALL_MUSCLE_GROUPS) {
          fa[g] = Math.min(5, Math.max(0, Number(e.newExercise.focusAreas?.[g]) || 0));
        }
        return {
          ...base,
          newExercise: {
            name: String(e.newExercise.name),
            description: String(e.newExercise.description || ""),
            tip: String(e.newExercise.tip || ""),
            focusAreas: fa,
            equipment: Array.isArray(e.newExercise.equipment) ? e.newExercise.equipment : null,
            unilateral: e.newExercise.unilateral === true,
            loadType: parseLoadType(e.newExercise.loadType, String(e.newExercise.name)),
          },
        };
      }

      return null;
    }).filter(Boolean) as GeneratedWorkoutExercise[],
  };
}

// --- Feature 4: Activity Classification ---

export async function classifyActivity(
  name: string
): Promise<MuscleRatings> {
  const client = getClient();
  const muscleList = ALL_MUSCLE_GROUPS.join(", ");

  const interaction = await client.interactions.create({
    model: "gemini-3.1-flash-lite",
    input: [
      {
        type: "text",
        text: `You are a sports science expert. For the activity "${name}", estimate which muscle groups are worked and how intensely.

Return ONLY a JSON object (no markdown, no code fences):
{ "Chest": 0, "Back": 0, ... }

Include ALL of these muscle groups: ${muscleList}
Rate each 0-5 (0=not involved, 5=heavily worked).
Consider the activity holistically — e.g. football works quads, hamstrings, calves, glutes, and core significantly.`,
      },
    ],
  });

  const text = (interaction.output_text ?? "").trim();
  const jsonStr = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(jsonStr);

  const focusAreas: MuscleRatings = {};
  for (const group of ALL_MUSCLE_GROUPS) {
    const val = Number(parsed[group]);
    focusAreas[group] = Number.isInteger(val) && val >= 0 && val <= 5 ? val : 0;
  }
  return focusAreas;
}
