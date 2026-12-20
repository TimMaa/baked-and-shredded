# Baked and Shredded

Personal Workout Tracker PWA. React 19 + Vite 6 + TypeScript 5.8 + Tailwind CSS 4 + shadcn/ui. Client-side only (IndexedDB), deployed as static site to Cloudflare Pages.

## Commands

```
npm run dev        # Vite dev server
npm run build      # tsc -b && vite build
npm run lint       # oxlint
npm run preview    # vite preview (serve built output)
npm run serve      # build + preview
npm run deploy     # manual fallback: build + wrangler pages deploy + cleanup (pushes to main auto-deploy)
npm run test       # vitest run
```

## Workflow

All work happens on `main`. Temporary local branches are fine for exploration, but only `main` is pushed to the remote. No feature branches, no PRs. Commit and push only when the user says so: every push to `main` deploys to production.

The improvement plan lives in GitHub issue #8 (map) and its sub-issues. Pick the next unblocked one; see `docs/agents/issue-tracker.md` for the commit and closing-comment format.

### Definition of done

Each issue ships with its own docs, never batched:

- `npm run build`, `npm run lint` and `npm run test` pass.
- Checked in a real browser at phone width. AI changes are checked with one real Gemini call. For headless checks, drive Chrome over CDP with `Emulation.setDeviceMetricsOverride` (390×844, mobile); `--window-size` can't go below ~500 px. Steps that need a real device are listed under "Verified" as still pending.
- `CONTEXT.md` has every new or changed domain term.
- An ADR in `docs/adr/` for every decision that is hard to reverse, surprising without context, and a real trade-off.
- This file's Architecture section still matches the code.
- Existing data and older backups keep working: a stored-data change needs a DB version migration (`db.ts` `upgrade`) and tolerant reads for imported older records, plus a test.
- Export/import (`src/lib/dataTransfer.ts`) covers any new stored data.
- User-visible changes are in `CHANGELOG.md`, and the release follows the rules in `README.md` (Releasing).

## Architecture

```
src/
  main.tsx              Entry point (StrictMode + createRoot, uncaught errors → crash screen), requests persistent storage
  App.tsx               BrowserRouter, routes, ThemeProvider (next-themes), update/sign-in/install bars (usePWA)
  index.css             Tailwind imports, theme tokens, light/dark variables

  pages/                Route-level components
    HomePage.tsx          Today (/): Session Plan (read-only), active/last session, week strip, Muscle Recovery (BodyHeatmap), log Activity (Log again chips with Undo), backup reminder
    ExecutePage.tsx       Train (/train): edit and start the Session Plan, or a saved Workout (ranked), live session (sticky top bar with progress, End and the Rest pill; Confirm and Adjust pinned above the bottom nav), auto-advance, exercise switch, stopwatch, Rest (full or switch rest, pick next from the Next chips while resting), Feedback after an Exercise's last Set
    HistoryPage.tsx       Progress (/progress): PRs from Sets, sessions with drill-down, workout and deviation analytics
    ExerciseDrilldownPage.tsx Progress for one Exercise (/progress/exercise/:id)
    LibraryPage.tsx       Library (/library): tabs for ExercisesPage and WorkoutsPage (not routes of their own)
    ExercisesPage.tsx     Exercise CRUD, AI classification, batch add, CSV import, load type
    WorkoutsPage.tsx      Workout list, AI Workout Generation, manual create/delete
    WorkoutDetailPage.tsx Workout editor (/library/workout/:id): exercises, inline param editing, reorder
    SettingsPage.tsx      Settings (/settings): theme, available equipment (EquipmentPicker), Weight kits, Session Plan (warm-up, rest, Anchors), backup/import, storage status, version

  components/
    ui/                 shadcn components (generated, don't hand-edit)
    layout/             AppShell, BottomNav (Today, Train, Progress, Library, Settings)
    workouts/           MuscleGroupSelector, MuscleGroupCoverage, ExerciseSelector (search list in the page flow: Cards clip overflow), LoadInput (kg/s number or band level), EquipmentPicker (tag chips + free add), WeightKitEditor (Weight kits in Settings)
    recovery/           BodyHeatmap (anatomical front/back SVG coloured by Muscle Recovery, tap for detail), bodyPaths.ts (generated muscle paths from react-native-body-highlighter, MIT)
    sessions/           SessionStopwatch (5 s get-ready countdown from zero), SetAdjuster (± steppers for an adjusted Set), SessionPlanCard (plan list, Focus, Equipment, edits, readiness check-in, first-use Anchor setup), AnchorPicker

  hooks/
    useExercises.ts     CRUD for exercises
    useWorkouts.ts      CRUD for workouts (enriched with exercise count, focus areas)
    useWorkoutDetail.ts Single workout: exercises, add/remove/reorder/inline-edit params
    useWorkoutSession.ts Session state machine: start, resume, auto-advance, end
    useSessionAids.ts   Rest countdown after a Set (beep scheduled on the audio clock + vibration at zero, setLength() for the switch rest), useCountdown() (get-ready before a timed Set) and screen wake lock during a Session
    usePreviousPerformance.ts "Last time" and progression hint from Exercise history (only when today repeats last time's targets)
    useSessionPlan.ts   Today's Session Plan for Today and Train: draft, edits, Gemini reason, start as a Generated Workout
    useRecovery.ts      Muscle Recovery for Today (computeRecovery over stored data)
    useDashboard.ts     Today: active Session, last Session summary, week strip
    useActivities.ts    Activity CRUD, recentActivities() (Log again chips)
    useHistory.ts       Session history, workout analytics, exercise deviation analytics
    usePWA.ts           Install prompt, update detection and checks, Access sign-in prompt, online/offline (ADR 0005)

  lib/
    db.ts               IndexedDB singleton via `idb`, versioned migrations in `upgrade`; an older open copy reloads when a newer version needs the DB (`blocking`), a blocked one says so (`blocked`). All CRUD, getActiveSession(), createSession() (refuses a second Active Session), getRecentPerformances() (Exercise history), soft-delete (archive) for Workouts/Exercises with history
    muscleGroups.ts     13 muscle groups, 25-point budget, rating utilities
    recovery.ts         computeRecovery(): per-muscle fatigue from Sets + Activities (decay model, thresholds), with the names that worked each muscle
    planner.ts          Session Planner (ADR 0006): buildPlan(), alternatives(), repairPlan(), plateau(), time per Set, comeback ramp, ↑/↓ change notes, planEquipment(), draft in localStorage
    progression.ts      Adaptive targets (ADR 0007): computeProgression() from recent Performances + Feedback, stepUp()/stepDown(), rep range 8-12
    recommendation.ts   rankWorkouts()/loadRankedWorkouts(): orders saved Workouts on Train (ADR 0003)
    load.ts             Load type: formatLoad()/formatSet() (the one place loads become text), band levels, normalizeLoadData() for the v5 migration and import (ADR 0004), Weight kits: weightsFor()/nextWeight()/buildableWeight() for weight steps, howToLoad() (fewest plates per end)
    equipment.ts        Equipment tags: normalizeEquipment() (lowercase singular, 'none' dropped), libraryEquipment(), canDoWith()
    gemini.ts           All Gemini calls via askJson() (see External APIs)
    dataTransfer.ts     Export/import all data as JSON
    utils.ts            cn() (clsx + tailwind-merge), local date helpers, calendarDaysAgo()

  types/index.ts        Exercise, Workout, WorkoutExercise, Session, SessionSet, Activity, UserPreferences, WeightKit, LoadType, TargetUnit
  sw/service-worker.ts  Workbox precaching, navigation route, skipWaiting on install (separate tsconfig)
```

### Key patterns

**Session persistence**: `useWorkoutSession` resumes active sessions (completedAt === null) from IndexedDB on mount. No session data is lost on refresh or navigation.

**Auto-advance with override**: After confirming a set, `computeNextSet()` suggests the next logical set. Remaining exercises render as tappable chips for easy switching (supports super-setting).

**Inline editing**: Workout exercise parameters (sets/reps/weight/unit) are editable in-place via pencil icon on WorkoutDetailPage.

**Data model**: IndexedDB version 9, 7 stores — `exercises`, `workouts`, `workoutExercises` (indexes: byWorkout, byExercise), `sessions` (indexes: byWorkout, byStartedAt), `sessionSets` (indexes: bySession, byExercise), `activities` (index: byPerformedAt), and `userPreferences` (available equipment as tags, Weight kits). Exercise `equipment` is a tag list, `null` when untagged; Exercise `noSuggest` keeps it out of rotation. Session `readiness` (rough/normal/fresh, null for older Sessions and saved Workouts) shapes the plan (ADR 0006). Session `feedback` (Exercise id → easy/right/hard, `{}` for older Sessions) drives Adaptive targets, which are derived from history and never stored (ADR 0007). Workout `generatedAt` marks a Generated Workout: check Workouts only through `isTemplate()`/`isFrozen()` in `db.ts`, never `archivedAt` directly (ADR 0006). Session Plan settings (warm-up, Anchor pool, target time) and the rest times (`restTimerSeconds`, `switchRestSeconds`) live in `userPreferences`. v6 dropped the never-written `personalRecords` store; older backups that carry it still import.

**Routing**: React Router DOM v7, classic `BrowserRouter` + `Routes` + `Route`. No data routers, no loaders, no code splitting.

**State management**: No external library. Custom hooks wrapping IndexedDB calls with `useState`/`useEffect`/`useCallback`.

**Forms**: Plain controlled inputs with `useState`. No form libraries.

**Layout**: Mobile-first single-column (`max-w-md` centered) with fixed bottom nav.

## UI layer

**shadcn/ui v4** with `base-nova` style (Base UI primitives, not Radix). Add components: `npx shadcn add <component>`.

Key difference from Radix-based shadcn: `DialogTrigger` has no `asChild` — use controlled state (open/onOpenChange on Dialog root).

**Tailwind CSS 4** via `@tailwindcss/vite` plugin. Config lives in `src/index.css` using `@theme inline`.

**Color system**: oklch-based potato-inspired palette. Light mode: creamy background (hue 75), russet-brown primary (hue 55). Dark mode: deep earthy brown, golden accents (hue 65). Dark mode via `@custom-variant dark (&:is(.dark *))` + `next-themes` (defaultTheme="light").

**Icons**: `lucide-react`. **Font**: Geist Variable (`@fontsource-variable/geist`).

## TypeScript

Project references with three configs:

| File | Scope | Notable settings |
|---|---|---|
| `tsconfig.app.json` | `src/` (excludes `src/sw`) | `target: es2023`, `jsx: react-jsx`, `noUnusedLocals`, `noUnusedParameters`, `erasableSyntaxOnly` |
| `tsconfig.node.json` | `vite.config.ts` | `module: nodenext` |
| `tsconfig.sw.json` | `src/sw/` | `lib: ["ES2023", "WebWorker"]` |

`strict` is not enabled. Lint-style flags catch common issues without strict null friction.

## Linting

OxLint (not ESLint). Config in `.oxlintrc.json`. No formatter, no pre-commit hooks.

## Testing

Vitest: IndexedDB logic (`db.test.ts`, `db.migration.test.ts`, `dataTransfer.test.ts`) and pure logic (`load`, `equipment`, `planner`, `recovery`, `recommendation`, `utils`, `progression` via `hooks/usePreviousPerformance.test.ts`, `recentActivities` via `hooks/useActivities.test.ts`). Config in `vitest.config.ts`. This isn't a blanket "write tests" mandate, just infrastructure for testing IndexedDB logic against `fake-indexeddb` when a seam calls for it.

## PWA

`vite-plugin-pwa` with `injectManifest` strategy. Manifest defined inline in `vite.config.ts`. Service worker at `src/sw/service-worker.ts` (Workbox precaching, every app route served from the precache except `/cdn-cgi/` and `?reauth=`, `skipWaiting` on install). `usePWA` manages the install prompt, "New version ready" (on `controllerchange`, or when the page's own bundle is no longer precached), update checks on open and hourly, and "Sign in" when a check fails while online (expired Cloudflare Access session). Don't add code splitting without revisiting ADR 0005. `index.html` has an inline crash screen (plain script, outside the bundle): any error, or no render within 8 s, shows the error with Reload and "Reset app files" (unregisters the service worker and clears caches, never IndexedDB).

## External APIs

Environment variables use `VITE_*` prefix. Template in `.env.example`:

```
VITE_GEMINI_API_KEY=your_gemini_api_key_here
```

Vite inlines `VITE_*` values into the bundle. The Gemini key is acceptable there only because the whole site is behind Cloudflare Access (ADR 0002). Don't add other secrets.

API client: `src/lib/gemini.ts` — Google Gemini AI (`gemini-3.1-flash-lite`, `@google/genai` SDK) for exercise and activity classification, workout generation, the Session Plan's reason and "something new" for a rotating slot. Every call goes through `askJson(prompt, schema)`: JSON-schema output, a 90 s deadline, and errors rethrown with a message the UI shows as is. The schema is a request, not a guarantee, so results are still validated (`normalizeMuscleRatings`, load type, band level). Pages show AI failures inline (`role="alert"`); only the plan's reason falls back quietly to its calculated one.

## Deployment

Cloudflare Pages static hosting. No Workers, no server-side logic. The production domain and every `*.pages.dev` deployment URL are behind Cloudflare Access, so only the user can load the app.

Cloudflare Pages builds and deploys automatically on every push to `main` (Git integration). The `deploy` script (type-check + build → wrangler pages deploy → clean up old deployments, keeping the 2 most recent) is a manual fallback.

## Data export/import

`src/lib/dataTransfer.ts`: `exportAllData()` dumps all stores to JSON. On phones it opens the share sheet as a `.txt` file (Chrome's Web Share allowlist rejects `.json`), otherwise it downloads `.json`, and it records the last-backup time in `localStorage` (Today reminds after 14 days). `importData()` is an exact restore: `parseExport()` validates the whole file before one transaction clears and rewrites every store, aborting on any error. Never await non-IndexedDB work inside that transaction, because it auto-commits. `main.tsx` requests persistent storage (`navigator.storage.persist()`); Settings shows whether it was granted. Migration from old SQLite app via `scripts/export-sqlite.mjs`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `TimMaa/baked-and-shredded`, using the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical labels (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (root `CONTEXT.md` + `docs/adr/`). See `docs/agents/domain.md`.
