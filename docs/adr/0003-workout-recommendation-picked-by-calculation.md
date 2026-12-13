# Workout Recommendation is picked by calculation; Gemini only explains it

Status: superseded in part by ADR 0006 (v1.8.0). The Session Plan replaced Today's Workout; this ranking now only orders the saved Workouts on Train, and the Gemini reason belongs to the plan.

Gemini used to pick today's Workout from a list of Workout names, their muscle groups and how many days ago each Session was. It never saw recovery state or Activities. A separate fallback just picked the least recently done Workout, and Today and Train each had their own copy of this logic.

Now `lib/recommendation.ts` ranks the Workouts: 75% by how fresh the muscle groups they work are (Muscle Recovery, weighted by each muscle group's share of rating × sets) and 25% by how long ago each was done (capped at 14 days). It also builds a factual one-line reason. If a key is configured, Gemini rewrites that reason in friendlier words and gets the recovery state and recent Activities as context, but it can't change the pick.

Why:
- The pick works offline and without a key.
- The pick can be explained, and tested with plain data.
- It follows the principle "deterministic first; the AI suggests, the user confirms". The dynamic Session planner (#22) will build on the same recovery and ranking functions.

Trade-off: Gemini can no longer apply judgement the formula lacks (e.g. "you've done a lot of pushing this week"). If that turns out to matter, feed such signals into the formula, or let Gemini choose among the top 2-3 ranked Workouts.
