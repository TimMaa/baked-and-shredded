# Load type lives on the Exercise; logged Sets keep the unit they were logged with

Every Set used to be either kg or seconds. Bodyweight exercises were logged as 72, 71, 0 or no weight, so "Last time" showed "72 kg" for push-ups, and bands had no way to be recorded at all.

Now each Exercise has a required `loadType`: weighted, bodyweight, band or timed. It sets defaults, and changing it moves the Exercise's plans in non-archived Workouts to the new unit (`planForLoadType`): which unit a new Workout Exercise gets, whether a weight field shows, how loads are shown and how progression is suggested. A Set's `targetUnit` is fixed when it's logged and is never rewritten. For unit "band", the weight field holds the band level 1-5 (Extra light to Extra heavy), so no new field was needed.

Existing data gets a load type in the DB v5 migration, and older backups get one on import, by the same `normalizeLoadData()`:
- newest use in seconds → timed; "band" in the name → band; weighted equipment → weighted;
- otherwise bodyweight only if at least 80% of the 10 most recent kg loads are 55-90 kg (body mass);
- unused Exercises are judged by name.

It changes only Exercises and live plans: band plans become Medium band, and empty weighted targets are filled from the last logged weight. For bodyweight Exercises, stored kg values are ignored when showing and logging, not deleted.

Why:
- Nothing is lost. A wrong guess costs one tap in the Exercise form, and the old numbers come back when the load type is changed.
- History stays true: a Set says what was actually logged, in the unit it was logged in.
- Storing the band level in the weight field avoids a schema change to every reader of Sets.

Trade-offs:
- The body-mass heuristic misjudges a weighted lift done at body mass (e.g. a 70 kg squat for a 72 kg person). It was checked against all 49 real Exercises.
- Readers of `actualWeight` must check the unit (and the load type for kg), since a "weight" can be a band level. `formatLoad()`/`formatSet()` in `lib/load.ts` are the one place that turns them into text.
