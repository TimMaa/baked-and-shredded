# Adaptive targets are derived from history, not stored

Status: accepted (#24, #25). Implemented in v1.14.0.

#19 left open whether targets live on the Exercise or on the Anchors. In practice the Session Planner already took each Exercise's targets from its last logged Sets, and target weights had stayed flat for 15 months because nothing ever stepped them up or down.

## Decision

There is no stored target. Every Exercise's next target is calculated from its recent Performances (`computeProgression`, `lib/progression.ts`) whenever a plan is built, so it can't get out of step with what was actually done. The only new stored data is **Feedback**: too easy / right / too hard, one optional tap after an Exercise's last Set, kept on the Session per Exercise (DB v9).

Rules, one step at a time, never skipping steps:
- **Too hard** last time, or **missed twice** in a row: one step down.
- **Too easy** last time (target hit): one step up at once.
- Otherwise **hit twice** in a row: one step up. A miss in the last two: hold.
- Rough days don't count either way (ADR 0006, #21).

A step depends on the load type. Weighted Exercises use a rep range of 8–12: reps climb first, then the weight moves to the next weight the Weight kit can make and reps restart at 8. Down mirrors that, landing at 10 reps on the lighter weight. Bodyweight ±1 rep, timed ±5 s, band one level.

**Comeback**: after a break of 7+ days without any Session, targets restart from those before the break at 80%, then 90%, then 100% over the next Sessions. The break is counted across all training, not per Exercise, because rotation keeps most Exercises away for over a week anyway.

Changes apply automatically to the Session Plan, marked on the item (↑ / ↓ / comeback, with the reason and the previous target). The live "Try" hint only shows when today's target repeats last time's, so a plan's change is never applied twice.

## Why

- Derived targets keep a single source of truth (the logged Sets), need no migration of existing data, and older backups work unchanged.
- At about 2 Sessions a week, waiting for two hits is slow; a single tap is the quickest honest signal, and "too hard" lets targets come down, which they never did.
- With 2.5 kg dumbbell steps (+33% from 7.5 to 10 kg), a weight jump at fixed reps would usually fail. The rep range spreads the jump.

## Consequences

- A target set by hand on a saved Workout is overridden by history only in Session Plans; saved Workouts keep their stored targets and show the hint.
- The rules are deterministic and tested, but simple: no per-Exercise rep ranges, no intervals for timed misses. Revisit if the data shows targets oscillating.
