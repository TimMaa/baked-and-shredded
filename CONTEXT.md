# Baked and Shredded

A personal workout tracker: plan reusable workouts, execute them as timed sessions, log freeform physical activity, and get AI-assisted coaching (recommendations, generation, exercise/activity classification).

## Language

### Planning

**Exercise**:
A reusable movement definition in the library — name, description, form tip, focus areas (which muscles it works and how intensely), and required equipment. Exists independently of any workout.

**Workout**:
A named, reusable training plan: an ordered list of exercises with target sets/reps/weight. Not a single training event — see Session. A saved Workout is a template you can start directly; see Generated Workout for the hidden ones behind built Sessions.
_Avoid_: Session, training day (a Workout is the template; a Session is one instance of doing it). Don't call it "template" in the UI.

**Generated Workout**:
The hidden Workout behind one built Session: the Session Plan as it was started. Not shown in the Library or pickers, never changed afterwards (frozen like an Archived Workout), grouped as one "Built sessions" row in Progress. "Save as workout" names it and turns it into a normal Workout (ADR 0006).

**Session Plan**:
Today's calculated plan, the same on Today and Train: a Warm-up, 2 Anchors, then Rotating Exercises filling the target time, each with targets. Editable before starting (swap, remove, add, don't suggest, rebuild). It stays as a draft until it's started or the day ends. Starting it creates a Generated Workout and a Session.
_Avoid_: Workout Recommendation (that picks a saved Workout)

**Readiness**:
The check-in on Train before starting a Session Plan: rough, normal (default) or fresh, stored on the Session. Rough plans 70% of the target time, at most 2 Sets per Exercise, and holds targets; its Sessions don't count for progression or plateaus. Fresh adds one Set to each Anchor, which a later plan doesn't copy. Saved Workouts and older Sessions have none. There's no "sick" level: the user doesn't train when sick.
_Avoid_: RPE (effort rated after a Session, a different thing), energy level

**Warm-up**:
The Exercise that always opens a Session Plan, chosen in Settings (default Rope Skipping). It's not an Anchor and doesn't take a rotating slot.

**Anchor**:
An Exercise from the user's Anchor pool (4 by default, 3–6), meant to get progressively heavier. Every Session Plan has 2 Anchors, the least recently done from the pool, so with 4 they alternate in pairs (AB, CD, AB …). That's intended. The pool changes only when the user edits it. After 3 Sessions without progress, the app suggests a swap.

**Focus** (of a Session Plan):
The muscle groups the Rotating Exercises mainly work, shown on the plan. They are the freshest muscles, since rotation picks for them.

**Rotating Exercise**:
Any other Exercise in a Session Plan. Chosen by the freshest muscles (counting the planned Warm-up and Anchors as already done), none from the last 2 Sessions, least recently done first (never-done Exercises included). Pool Anchors are never picked for rotation. An Exercise marked "don't suggest" is never picked, but can still be added by hand or used in Workouts.

**Time per Set**:
The median of (Session duration minus timed Sets' seconds) ÷ non-timed Sets over the last 10 completed Sessions, 95 s until there's history. Sizes a Session Plan to its target time (20, 30 or 45 min); a timed Warm-up counts with its own seconds.

**Feedback** (per Exercise):
One optional tap after an Exercise's last Set in a Session: too easy, right or too hard. Stored on the Session per Exercise (DB v9); older Sessions have none. It drives Adaptive targets (ADR 0007).
_Avoid_: RPE (effort for the whole Session)

**Adaptive targets**:
The next targets of an Exercise, calculated from its Exercise history and Feedback whenever a plan is built; never stored (ADR 0007). One step up after hitting the target twice or "too easy"; one step down after "too hard" or missing twice; otherwise hold. A step for weighted Exercises moves reps within the **rep range** 8–12, then the weight to the next one the Weight kit can make, back at 8 reps. A Session Plan marks each changed target with ↑ or ↓, its reason and the previous target.

**Comeback**:
Back after 7+ days without any Session. Targets restart from those before the break at 80%, then 90%, then 100% over the next Sessions. Counted across all training, not per Exercise.

**Plateau**:
An Anchor whose last 3 Performances never beat its best before them (load first, then reps; seconds for timed). The plan card says so until the hint is dismissed or a new Performance is logged.

**Workout Exercise**:
The join between a Workout and an Exercise: target sets, target reps, target weight/time, and its position (order index) within the workout.

**Archived Workout**:
A Workout that has at least one Session in its history, so deleting it soft-deletes instead (sets `archivedAt`, keeps the row and its Workout Exercises) to preserve past Sessions' referential integrity and analytics. A Workout with no Session history is hard-deleted on removal, together with its Workout Exercises.

**Archived Exercise**:
An Exercise that has at least one Set in its history, so deleting it soft-deletes instead (sets `archivedAt`). It's hidden from the library, Exercise pickers and Workout Generation, but history still resolves its name. Deleting an Exercise always removes it from non-archived Workouts. An Exercise with no history is hard-deleted.
_Avoid_: deleted exercise (one with history is never truly deleted)

**Unilateral Exercise**:
An Exercise worked one side at a time (e.g. single-arm row, single-leg deadlift, dead bug), marked by a persisted boolean property on the Exercise. Its targets are **per side**: "10 reps / side" means 10 on the left and 10 on the right, and both sides together are **one Set**, confirmed once (no left/right split, ADR 0001). Shown as "/ side" wherever targets appear. Set via manual toggle, single-exercise AI Classification, or Workout Generation — all three share the same judgment about whether an exercise is unilateral.

**Load type**:
How an Exercise is loaded: *weighted* (kg), *bodyweight* (reps only, no weight), *band* (a Band level) or *timed* (seconds). Set on every Exercise by AI Classification, Workout Generation or by hand. It decides the default unit of new Workout Exercises, whether a weight field shows, how loads read and how progression is suggested. A Set keeps the unit it was logged with, even if the load type changes later.
_Avoid_: unit (the unit belongs to a Workout Exercise or Set; the load type belongs to the Exercise)

**Band level**:
A resistance band's strength on a scale of 5: Extra light, Light, Medium, Heavy, Extra heavy. Stored as 1-5 in the weight field of Workout Exercises and Sets with unit "band". Band progression moves one level up after hitting the target twice, then adds reps at Extra heavy.

**Equipment**:
Tags on an Exercise naming what's needed to perform it: short, lowercase, singular nouns ("dumbbell", "resistance band", "bench"). An empty list means no equipment is needed; an Exercise whose equipment was never set is *untagged* (older data), and counts as doable with anything. **Available equipment** is the user's own list of tags, picked in Settings from the tags the library already uses or added freely. An Exercise is doable when every tag it needs is available. A Session Plan lists the tags its Exercises need, with the target weights to have ready for tags that have a Weight kit. While no available equipment is set (an empty list), every Exercise counts as doable: empty means "not set up", not "nothing".
_Avoid_: free-text equipment (before DB v6 available equipment was a sentence; it is now split into tags)

**Weight kit**:
The weights the user owns for one Equipment tag, set in Settings: a handle or bar loaded with plates in pairs (one per end, never unevenly, plates unlimited), and/or fixed weights. Together they give the weights the kit can make. A weighted Exercise uses the kits matching its Equipment tags (all kits when it has no tags), and a Set shows how to load its weight from them (the fewest plates per end, or a fixed weight); its weight steps up to the next weight they can make, and adds a rep at the heaviest. Without a matching kit, weight goes up by fixed steps (+1 kg, +2.5 kg from 20 kg).
_Avoid_: weight set (a Set is a logged Set)

### Training

**Session**:
One instance of performing a Workout, from start to (optional) completion — tracks planned vs. completed set counts, start/complete timestamps, RPE (rate of perceived exertion), and notes. A Session ended without any Set isn't kept.
_Avoid_: Workout (see above), workout log

**Active Session**:
The Session currently in progress (`completedAt` is unset). Resumes automatically on app load. There is at most one: `createSession` refuses a second, and starting a Workout while one is active (e.g. from another tab) resumes the existing one instead.
_Avoid_: current workout

**Set** (Session Set):
One logged unit of work within a Session, tied to a specific Workout Exercise: the target (reps/weight/time) it was logged against, and the actual reps/weight performed. For a Unilateral Exercise, one Set still covers both sides — reps/weight are understood as "per side," not doubled, and the actual has no per-side (left/right) breakdown.
_Avoid_: rep (a Set is a group of reps, not one rep)

**Expected** (Set status):
A Set whose actual reps/weight exactly matched its target — logged with a single confirm action, no manual entry needed.

**Deviation** (Set status):
A Set whose actual reps/weight was explicitly entered because it differed from the target (heavier, lighter, more reps, fewer reps, etc.). The UI says "Adjust" (± steppers starting at the target, or last time's weight when there is none); saving unchanged values logs an Expected Set. The live Session lists a Deviation by what was done, Expected ones as "as planned".
_Avoid_: miss, failure (a Deviation can be exceeding the target, not just falling short)

**Rest**:
The countdown between Sets during a Session. It starts by itself after each logged Set except the last, and can be lengthened, shortened or skipped. Its length depends on what comes next: the rest time (90 s by default) before another Set of the same Exercise, the shorter *switch rest* (30 s by default) before a Set of a different one, as when rotating Exercises. The next Exercise can be picked on the Rest card right after confirming; picking changes the length, still counted from the confirm. It beeps and vibrates at zero and isn't stored. While a Session is active the screen stays on.

**Completion Rate**:
Of a Session's planned sets, the percentage actually logged (`setsCompleted / totalSetsPlanned`). Measures how much of the plan you did.

**Adherence Rate**:
Of a Session's logged sets, the percentage that were Expected rather than Deviations (`expectedSets / setsCompleted`). Measures how closely you stuck to the plan for what you did do.
_Avoid_: using interchangeably with Completion Rate — a session can be 100% complete with low adherence if most sets deviated from target

**Exercise history**:
All Sets logged for an Exercise across every Workout and Session, newest first. "Last time" and progression suggestions read Exercise history, not the history of one Workout Exercise, so a new Workout containing a familiar Exercise starts with its full history.

**Personal Record (PR)**:
The best recorded value (weight, reps, or time) for a given Exercise, tied to the Session in which it was achieved.

### Freeform tracking

**Activity**:
A freeform physical activity log entry (e.g. a run, a football game) outside the Workout/Session system — name, duration, muscle groups worked, and when it happened. Has no plan, no targets, and no Expected/Deviation tracking, unlike a Session.
_Avoid_: Session, workout (an Activity is deliberately unstructured)

**Log again**:
Today shows the last 4 distinct Activities (by name) as chips. One tap logs that Activity now with its last duration and Focus Areas, with Undo; the pencil opens the form filled in to change minutes or date first. A name that was logged before reuses its classification instead of asking Gemini again.

### Muscle tracking

**Focus Areas** (Muscle Ratings):
A per-muscle-group intensity rating (0-5, 0 = not involved, 5 = primary mover/heavily worked) capped at a 25-point total budget. Used on both Exercises (which muscles it targets) and Activities (which muscles it worked).
_Avoid_: muscle groups (that's the set of possible keys; Focus Areas is the rated mapping)

**Muscle Recovery**:
Per muscle group, the remaining fatigue (load) from the last 7 days: every Set adds its Exercise's Focus Area rating, every Activity adds rating × duration / 30 min, and the total halves every 24 h. A muscle group is *fatigued* at a load of 8 or more, *recovering* from 3 to 8, and *fresh* below 3. Today shows it as a **body heatmap**: front and back figures with each muscle group coloured by status; tapping one (or its name in the summary line) names its status, when it was last worked and by which Exercises or Activities (the most recent 3).

### AI coaching

**Workout Recommendation**:
The order of the saved Workouts under "Or use a saved workout" on Train, by calculation (see Muscle Recovery): mostly by how fresh the muscle groups each works are, partly by how long ago it was last done (ADR 0003). The top one is marked "best fit today". Since the Session Plan (ADR 0006) it no longer picks what Today shows.
_Avoid_: Workout Generation (below) — a Recommendation picks among existing Workouts, it never creates one

**Workout Generation**:
AI-authored creation of an entirely new Workout from a natural-language prompt — may reuse Exercises from the library or create new ones, respecting the user's available Equipment.
_Avoid_: Workout Recommendation

**Exercise Classification**:
AI-assisted estimation of an Exercise's description, form tip, and Focus Areas from just its name.

**Activity Classification**:
AI-assisted estimation of an Activity's Focus Areas from just its name. Only for names not logged before (see Log again).
