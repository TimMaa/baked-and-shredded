# Changelog

What changed in each release of Baked & Shredded, written for the person using it. Versioning rules and how to release are in the [README](README.md#releasing).

## [Unreleased]

## [1.18.0] - 2026-12-20

### Changed
- A live session on Train is easier to read mid-set: sets done, End and the rest timer stay pinned at the top as a slim bar, target reps and load show as large numbers, and Confirm sits pinned just above the bottom nav where your thumb is. Adjust moved next to Confirm as an icon button. Done sets are dimmed, and buttons give a small press response.

## [1.17.0] - 2026-12-20

### Added
- Log again: your last 4 Activities show as chips under Log Activity on Today. One tap logs it now with the same minutes, with Undo right after; the pencil lets you change minutes or date first. No AI call, so it's instant and works offline.

### Changed
- Logging an Activity by a name you've used before reuses its muscle groups instead of asking the AI again.

### Fixed
- Muscle Recovery and the week strip update right after logging an Activity, instead of on the next visit.

## [1.16.0] - 2026-12-20

### Added
- Recovery on Today is now an anatomical body figure, front and back, with every muscle colored fresh, recovering or fatigued. Tap a muscle, or its name in the line below, to see when it was last worked and by what, e.g. "Quads: recovering · worked 1 day ago (Lunge, Football)". Small muscles take taps a little beyond their edge. It replaces the list of muscle chips.

## [1.15.0] - 2026-12-20

### Added
- Today's plan lists the equipment it needs, with the dumbbell weights to have ready, e.g. "Equipment: bench, dumbbell 7.5 · 10 kg".
- Settings is now a tab in the bottom bar, reachable from every page. It replaces the small gear on Today.
- During a set, a weight shows how to load it from your Weights setup, e.g. "Load: 2.5 + 1.25 per end" or "3 kg dumbbell".

### Fixed
- Exercise search showed only one or two results before the list was cut off. All results now show, scrolling after about seven.

## [1.14.1] - 2026-12-20

### Fixed
- One-side-at-a-time exercises now say plainly what a set is: targets read "10 reps / side" (on the plan, in workouts and during a session), and the session says "Do both sides, then confirm once". It used to say "Each side counts as this set".

## [1.14.0] - 2026-12-20

### Added
- "How was it?" after an exercise's last set: Too easy, Right or Too hard. One tap, or skip it.
- Targets now adapt both ways. Too easy, or hitting the target twice, moves up one step; too hard, or missing twice, moves down one step. For weights, reps climb from 8 to 12 first, then the weight goes up to the next one your dumbbells can make and reps go back to 8.
- After a week or more without training, the plan restarts at 80% of your targets, then 90%, then your usual.
- Today's plan marks every target that changed with ↑ or ↓, why, and what it was.

## [1.13.0] - 2026-12-20

### Added
- Rest depends on what's next: the full rest before another set of the same exercise, and a shorter one (30 s by default, set in Settings) when you switch, for example when rotating between exercises. Right after confirming a set, the Rest card shows the remaining exercises so you can pick the next one, and the rest adjusts.
- The plan shows its focus: the muscle groups today's rotating exercises work.
- A timed exercise gives you 5 seconds to get into position before the stopwatch starts, with a beep and a buzz on go. "Go now" starts at once, and resuming after a pause starts straight away.

### Fixed
- The end of the rest also beeps, for phones where vibration doesn't come through.

## [1.12.0] - 2026-12-20

### Added
- Weights in Settings: describe the weights you own for a piece of equipment, such as a dumbbell handle, the plates you load on it in pairs, and any fixed dumbbells, and see every weight you can make. Exercises with that equipment now only step up to those weights (7.5 → 10 kg instead of 8.5 kg), and add a rep once you're at your heaviest. A target set to a weight you can't make counts as the one just below it.

## [1.11.1] - 2026-12-13

### Fixed
- An exercise you've only done on rough days keeps its last weight and reps in the plan, instead of starting over at the defaults, and plans 3 sets again on a normal day.

## [1.11.0] - 2026-12-13

### Added
- "How do you feel?" on Train before you start today's plan: Rough, Normal or Fresh. Rough makes the session shorter, with at most 2 sets per exercise and no weight or rep increases, and those sessions don't hold back your progression later. Fresh adds a set to each Anchor.

### Fixed
- The rest countdown no longer buzzes late when you come back to the app after it ran out, and it stops when you end the session.

## [1.10.0] - 2026-12-13

### Added
- A rest countdown starts after each set, with −15 s, +15 s and Skip; the phone vibrates when it's over. Set the rest time in Settings (Session Plan → Rest between Sets).
- The screen stays on during a session.

### Fixed
- Adjusting an odd weight (e.g. 21.3 kg) up and back down no longer ends at 21.300000000000004 and counts as a change.
- An unchanged timed set from an older workout no longer counts as adjusted.

## [1.9.0] - 2026-12-13

### Changed
- "Record Deviation" is now "Adjust": − and + buttons for reps and weight, band or time, starting at the target (or last time's weight), saved with one tap. Saving without changes counts as done as planned.
- The recent sets during a session show what you did ("16 reps @ 8.5 kg") instead of "deviation".

## [1.8.3] - 2026-12-13

### Fixed
- The cause of the blank screen after updating: another open copy of the app (an older version) blocked the update of your stored data. From now on an older copy steps aside by itself, and if one still can't, the app tells you to close it instead of staying blank.

## [1.8.2] - 2026-12-13

### Fixed
- When the app breaks, it no longer shows a blank screen. It shows what went wrong, with Reload and "Reset app files" (downloads the app again; your workouts stay).

## [1.8.1] - 2026-12-13

### Fixed
- Bodyweight Anchors no longer show "No progress in 3 sessions" forever because of old entries logged with body mass, and they now progress by reps.
- Planned sessions fill the target time better: a long exercise that doesn't fit is skipped for a shorter one, and timed sets like the warm-up no longer skew the time per set.
- A saved plan with two exercises you've removed from the library is repaired correctly; before, a good exercise could disappear instead.
- After you change the plan by hand, its reason updates right away instead of waiting for AI.

## [1.8.0] - 2026-12-13

### Added
- The app now builds today's session for you. It shows on Today and Train: your warm-up, 2 Anchors (exercises that keep coming back so they can get heavier), then exercises for your freshest muscles, sized to 20, 30 or 45 minutes from how long your sets usually take. Weights and reps come from your last sessions, a step up when you've earned it.
- The first time, you pick 3–6 Anchors (the app suggests 4). Change them and the warm-up in Settings.
- Before starting you can swap an exercise (3 similar ones are offered), remove or add one, rebuild the rest, mark one "Don't suggest", or ask AI for something new. Your changes are kept until you start or the day ends.
- An Anchor shows when its muscles are still tired, and when it hasn't progressed in 3 sessions.
- In Progress, open a built session and tap "Save as workout" to keep it as a workout. Built sessions share one row in the workout table.
- "Don't suggest in built sessions" in the exercise form, to undo it.

### Changed
- Saved workouts are under "Or use a saved workout" on Train, best fit for today first.
- Ending a session before logging any set no longer saves it.
- With no equipment selected in Settings, every exercise counts as possible.

## [1.7.0] - 2026-12-13

### Added
- Exercises now have equipment. Set it in the exercise form, or tap "Tag equipment" in the Library to let AI fill it in for every exercise that has none yet. Cards show it ("dumbbell", "No equipment").
- Adding or AI-filling an exercise fills in its equipment too, reusing the names your library already has.

### Changed
- Available equipment in Settings is now a set of chips: tap what you have, or add something new. Anything you had typed before is split into chips when you update.
- This version changes how the app stores data, so back up in Settings before tapping Reload. Older backups still import.

## [1.6.1] - 2026-12-13

### Fixed
- Reloading or reopening the app on any page (e.g. Train during a session) now works without signal. Before, only Today did, and other pages showed the browser's offline page.

## [1.6.0] - 2026-12-13

### Added
- When your sign-in has expired and new versions can't load, a "Sign in" bar appears.

### Changed
- New versions are noticed reliably: reopening the app after an update shows "New version ready", and Reload switches to it. The app also checks for updates every hour while it's open.

### Fixed
- When AI doesn't answer, "took too long" now appears after 90 seconds instead of several minutes, and "limit reached" appears right away.

## [1.5.0] - 2026-12-13

### Changed
- When AI fails, you now see why (offline, limit reached, took too long) instead of nothing happening. The exercise or activity is still saved without the AI details.
- AI answers follow a fixed format, so fewer of them come back garbled or incomplete.
- Batch add keeps every name you typed, even one the AI skips.

### Fixed
- Doing your reps with a lighter band or weight than planned no longer counts as hitting the target, so it won't suggest going heavier.
- Changing an exercise's load type also updates it in your current workouts, for example kg to band level.
- Generated workouts now know your best logged weight for each exercise. Before, it was always missing.

## [1.4.0] - 2026-12-13

Back up before updating: this version converts your data once (see Settings → Back up).

### Added
- Every exercise has a load type: weighted, bodyweight, band or timed. It's shown in the library and can be changed in the exercise form. AI fills it in for new exercises, and existing ones are sorted automatically from what you've logged.
- Resistance bands: pick one of five levels, Extra light to Extra heavy, in the workout editor and during a session. When you hit your target twice, the next level is suggested.

### Changed
- Bodyweight exercises show "Bodyweight" instead of your body weight or "No target weight", and don't ask for a weight. Past entries are kept.
- History, personal records and exercise details show each set in its own unit. Best weight only counts weighted exercises.

### Fixed
- "Last done" counts calendar days, so a workout from yesterday evening says "yesterday" this morning.

## [1.3.0] - 2026-12-13

### Changed
- Today's workout is now picked by how recovered the muscles it works are, and secondly by how long ago you did it. Activities like football count too. The reason names the muscles that are fresh or still recovering. With AI on, Gemini rewords it but no longer picks.
- Train preselects the same recommendation and shows why, replacing the "What should I train?" button.

### Fixed
- Recovery adds up how much each muscle was worked, and how many sets, over the last days. A light exercise the day after a hard session no longer makes a tired muscle look fresh.

## [1.2.0] - 2026-12-13

### Changed
- "Last time" and the progression hint during a session now use everything you've logged for an exercise, in any workout. A new workout with familiar exercises no longer starts from scratch.
- Deleting an exercise you've trained keeps its logged history: the exercise is hidden from the library and pickers instead of being removed. It's also removed from your current workouts, instead of showing up there as "Unknown".

### Fixed
- Deleting a workout you've trained no longer removes its exercise list from the history behind it.

## [1.1.1] - 2026-12-13

### Fixed
- Back up now opens the share sheet on Android, so the backup can be saved to Google Drive. Before, it silently downloaded the file. The shared backup is a .txt file, and Import accepts both .txt and .json backups.
- When a backup has to be downloaded instead, Settings says "Saved to Downloads".

## [1.1.0] - 2026-12-13

### Added
- Back up from Settings opens your phone's share sheet, so the backup can go straight to Google Drive.
- Today reminds you to back up when your last backup is more than 14 days old.
- Settings shows when you last backed up and whether your phone protects the app's data from being cleared when storage runs low.
- Settings shows the app version and build time.

### Fixed
- Importing a damaged or incomplete backup file no longer wipes your existing data. The file is checked first, and nothing changes if it can't be restored completely.

## [1.0.0] - 2026-12-13

First versioned release.

[Unreleased]: https://github.com/TimMaa/baked-and-shredded/compare/v1.18.0...HEAD
[1.18.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.17.0...v1.18.0
[1.17.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.16.0...v1.17.0
[1.16.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.14.1...v1.15.0
[1.14.1]: https://github.com/TimMaa/baked-and-shredded/compare/v1.14.0...v1.14.1
[1.14.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.11.1...v1.12.0
[1.11.1]: https://github.com/TimMaa/baked-and-shredded/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.8.3...v1.9.0
[1.8.3]: https://github.com/TimMaa/baked-and-shredded/compare/v1.8.2...v1.8.3
[1.8.2]: https://github.com/TimMaa/baked-and-shredded/compare/v1.8.1...v1.8.2
[1.8.1]: https://github.com/TimMaa/baked-and-shredded/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.6.1...v1.7.0
[1.6.1]: https://github.com/TimMaa/baked-and-shredded/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/TimMaa/baked-and-shredded/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/TimMaa/baked-and-shredded/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/TimMaa/baked-and-shredded/releases/tag/v1.0.0
