# Dynamic Sessions are built as hidden Generated Workouts

Status: accepted (design, #19). Implemented by #22 in v1.8.0.

Training moved away from fixed Workouts: since August 2026 about 1.7 Sessions a week, 7 Exercises and 20 Sets each, 39 different Exercises, and nothing repeated except the Rope Skipping warm-up. Weights stayed flat. The app now builds each day's Session instead of asking which Workout to do.

## Decision

Each built Session is stored as a hidden **Generated Workout**. The Session references it as it references any Workout, so Sessions, Sets, Completion and Adherence Rates, Progress and export/import stay as they are. "Save as workout" un-hides it under a name. Saved Workouts remain templates you can start directly.

Today's **Session Plan** (the same one on Today and Train) is calculated:
1. the **Warm-up** chosen in Settings (default Rope Skipping);
2. **2 Anchors**: the least recently done from the user's Anchor pool (4 by default, 3–6), freshness as tie-break, even if their muscles are fatigued;
3. **Rotating Exercises** for the rest of the target time:
   - chosen by the freshest muscles, counting the planned Warm-up and Anchors as already done, so rotation fills around them;
   - none from the last 2 Sessions;
   - least recently done first, never-done ones included;
   - Exercises marked "don't suggest" and those the available equipment can't do are excluded.

Size comes from a target time (default 30 min), using a time per Set learned from the last 10 Sessions (starting at 95 s). Targets come from the progression suggestion, otherwise the last logged targets, otherwise defaults by load type. The user can swap, remove, add, mark "don't suggest" or rebuild. The plan, edits included, stays as a draft until it's started or the day ends.

Gemini doesn't build the plan. It writes the one-line reason, and on request ("suggest something new") proposes a new Exercise for a rotating slot.

## Why

- No change to how Sessions and Sets are stored, so history is untouched and there's no risky migration.
- The plan works offline and is the same for the same data, so it can be tested.
- Anchors give progression something that repeats; rotation keeps the variety the user clearly likes.
- A fixed block length makes no sense at 1.7 Sessions a week. A plateau (3 Sessions without progress) suggests swapping an Anchor; the user decides.

## Considered

- **A Session owning its plan** (a new list of planned Exercises, with Sets pointing at it): cleaner terms, but it means a migration, changes to the session state machine, analytics and export. Revisit only if Generated Workouts get in the way.
- **Gemini filling rotating slots**: more novelty, but not offline, not repeatable, and against "deterministic first".
- **A fixed split** (A/B/C or push/pull/legs): at 1.7 Sessions a week each muscle would wait about two weeks.

- **Soreness input** (Fitbod's recovery override, RP's soreness ratings): not needed for now. Swap and "don't suggest" cover a sore day.
- **A variety setting, or keeping rotating picks for several Sessions** (Fitbod, Hevy): rotating Exercises change almost every Session by design, while Anchors carry progression. Revisit if rotating targets never progress.
- Checked on real data before deciding: 24 of 32 Sessions since August 2026 started with at least one muscle group recovering or fatigued, so freshness does steer the picks.

## Consequences

- **A Generated Workout is not a template, and it's frozen.** Today "live Workout" means `!archivedAt`, checked directly in 7 places (useWorkouts, recommendation, ExecutePage, updateExercise, deleteExercise, the v5 migration, import). Replace them with two named predicates:
  - `isTemplate(w)` = not archived and not generated: Library, pickers, recommendation.
  - `isFrozen(w)` = archived or generated: never changed by updateExercise, deleteExercise or load normalisation. Otherwise archiving an Exercise would rewrite past Session Plans.

  "Save as workout" clears the generated flag, which makes the Workout a template and mutable from then on.
- A started Session that ends with no Sets is deleted together with its Generated Workout, so no orphans pile up.

- Generated Workouts accumulate (about 90 a year). They're hidden from the Library and pickers and grouped as "Built sessions" in Progress.
- Equipment filtering needs every Exercise tagged first (#20 before #22).
- The Workout Recommendation (ADR 0003) becomes the sorter for the "use a saved workout" list.

## Implementation notes (#22)

- The planner is pure (`lib/planner.ts`); `useSessionPlan` loads data, keeps the draft and starts the plan. Today and Train share both.
- Rotation never picks a pool Anchor, and skips a pick that doesn't fit the time left for the next one that does (v1.8.1). It doesn't relax the "not in the last 2 Sessions" rule to fill time.
- No available equipment set means no filter (`canDoWith`), so a fresh install and the existing data get full plans.
- A Session ended without Sets is deleted for saved Workouts too, not only built ones: an empty Session only skewed Completion Rates. A discarded plan comes back as today's draft, edits included.
- Gemini rewords only a plan the app built (first build, Rebuild, target time), cached for the browser session. After hand edits the calculated reason shows (v1.8.1).
- Changing the Warm-up, Anchors or equipment in Settings drops today's draft.

## Readiness (#21)

- Readiness is a new `readiness` field on the Session (DB v8), not the unused `rpe`: RPE is effort after a Session, readiness is how you feel before it.
- It shapes the plan rather than gating it. Rough: 70% of the target time, at most 2 Sets per Exercise, targets held, and no "Try" hint during the Session. Fresh: one more Set on each Anchor.
- Rough Sessions are left out of the planner's history for targets and plateaus, because they were held back on purpose. They still count for recovery, "last done" and "not in the last 2 Sessions". An Exercise done only on rough days keeps those targets, held. Fresh Sessions are left out only of the Set count, so the extra Set doesn't ratchet. The live "Last time" and "Try" hint (`getRecentPerformances`) still see every Session.
