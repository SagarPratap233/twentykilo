# TwentyKilo

A mobile-first PWA strength-training log: pick or build a program, log sets with one tap, and let the app add weight when you earn it. React 19 + TypeScript + Vite, Supabase (Postgres + Auth) as the backend, installed to the iPhone home screen.

## Commands

```bash
npm run dev        # Vite dev server
npm run test:run   # Vitest, once (domain logic only, node environment)
npm run lint       # oxlint
npm run build      # tsc -b && vite build. tsc fails on unused variables, so this is the real gate
npm run db:staging # push supabase/migrations to staging (add -- --dry-run to preview)
npm run db:prod    # same for production; asks you to type "prod" first
```

Before calling any change done, run all three: `npx tsc -b && npm run lint && npm run test:run`.

Copy [.env.example](.env.example) to `.env` (git-ignored). The app needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` ([src/data/supabase.ts](src/data/supabase.ts) throws at startup without them); `VITE_SENTRY_DSN` is optional. `SUPABASE_STAGING_DB_URL` / `SUPABASE_PROD_DB_URL` are only for the db scripts. Every new env var goes in `.env.example` with a `<placeholder>`.

## Layout

```
src/domain/   Pure logic, no React, no I/O. Every module has a *.test.ts next to it.
  catalog.ts      Exercise list (muscles, equipment, increment, demo image id), floorFor()
  programs.ts     Program/Workout/Slot types, validation, pickWorkout(), weekly sets per muscle
  templates.ts    Starter programs (Full Body A/B, Strength + accessories, Upper/Lower, PPL)
  sets.ts         Set structures (straight, pyramid, top+back-off, rep range, AMRAP, timed), planSets(), progressSlot()
  progression.ts  nextState(): add weight on success, deload 10% after 3 failures, never below floorG
  plates.ts       kg() display formatting, plates per side, warm-up sets
  restTimer.ts    restAfter(), restFor(), secondsLeft(), formatClock()
  stats.ts        Estimated 1RM, per-exercise series, latest weights, squat+bench+deadlift total
  summary.ts      Compact set text ("5×5 72.5kg", "1×5 75kg, 3×8 65kg"), duration estimate, upcoming workouts
src/data/     Supabase calls and on-device storage
  workouts.ts     History, slot state, save_session RPC, delete
  programs.ts     Programs and user_settings (active program, rotation index)
  draft.ts        In-progress workout kept in localStorage (survives iOS killing the app)
  prefs.ts        Per-phone settings in localStorage (rest timer, warm-up, keep awake, rest lengths)
src/ui/       Screens and shared components
  WorkoutScreen.tsx  "Today" tab: overview + Start, then a full-screen SessionView
  ProgramsScreen.tsx / ProgramEditor.tsx, HistoryScreen.tsx, ProgressScreen.tsx, SettingsScreen.tsx, AuthScreen.tsx
  kit.tsx            Segmented, Chevron, Icon, ToggleRow, SelectRow
  useWakeLock.ts     Keeps the screen on during a workout
src/index.css  The only stylesheet. Design tokens are CSS variables at the top of :root.
src/monitoring.ts  Sentry setup (errors only, dataCollection all off); CrashScreen.tsx is the error-boundary fallback
scripts/db-push.mjs  Used by npm run db:staging / db:prod
supabase/migrations/  0001 (v0 schema) and 0002 (programs, per-set rows, slot state, save_session)
```

## Rules that matter

- **Weights are whole grams** everywhere (`27500` = 27.5 kg). Convert only for display via `kg()` / `formatKg()`.
- **Domain code stays pure.** Logic goes in `src/domain` with a test, and UI calls it. Don't put progression or formatting math in components.
- **Progress is per slot, not per exercise.** "Squat 5×5" and "Squat 3×8" in different workouts progress independently (`slot_state` table).
- **Saving is idempotent.** The workout id is generated on the phone; `save_session` ignores a repeated id, so a retried save never double-applies progression. The save runs as one transaction.
- **Security is RLS.** The publishable key is public; every table is owner-only via row-level security. Any new table needs RLS and the same "owner only" policy.
- **Barbell floor.** Barbell weights never go below the 20 kg empty bar: in progression (deload), in planned back-off/pyramid sets (`planSets(..., floorG)`), and in the − button. Other equipment floors at 0.
- **Rest timer stores the end time** (`restEndsAt`), not a countdown, because iOS pauses JavaScript in the background.
- **Device prefs live in localStorage** (`prefs.ts`) and are validated on read. Anything that must sync across devices belongs in Supabase.
- **Copy is plain English** for a lifter, not a developer: "Couldn't save… your workout is kept on this phone", not error codes.
- **Theme:** single dark theme, yellow accent (`--accent`). Inspired by common fitness-app layouts but with its own identity; don't copy another app's branding, colours or names.

## Gotcha: pasted code gets mangled

Code pasted from a rendered chat has broken this repo twice:
- `${...}` in template literals lost the `$`, and the text between them lost spaces and underscores (Markdown treated `$…$` as math). Symptom: `tsc` reports "declared but never read" for variables that should be interpolated.
- A stray `css` line at the top of `index.css` (from a ```` ```css ```` fence) silently disabled the whole `:root` theme.

If something renders as literal code text or the theme disappears, check for this first.

## History of the work so far

Commits T1–T7 / V1 built the base: setup + PWA + CI, the progression engine, Supabase schema with RLS, auth, a 5×5 A/B workout screen, history and exercise demos. Later work (not all committed yet):

1. **Programs (v1).** Replaced fixed 5×5 A/B with user programs: templates, a full editor (exercises from a catalog, set structures, progression methods, rest, warm-ups, rotation or fixed weekdays, weekly-sets-per-muscle check), migration `0002_programs.sql`.
2. **Bug-fix pass.** Restored mangled template literals; added `floorG` to `nextState` so dumbbells can deload below 20 kg; fixed the disabled theme; number fields in the editor can now be cleared; unsaved-changes prompt; unique workout names; scroll-to-top on tab/editor change; sign-up "check your email" message; session-restore error no longer hangs on "Loading…"; failed history delete no longer hides the list; rounded 1RM display; back-off sets floored at the empty bar.
3. **Two-layer workout flow.** "Today" shows the workout before you start (summary per exercise with ↑/↓ vs last time, estimated duration and finish time, workout picker, upcoming workouts with real dates for weekday programs, Resume/Discard for an unfinished one). "Start workout" opens a full-screen session with Workout | Warm-up tabs, tap-to-expand exercise tools, and a bottom bar (Note, elapsed time, Finish). The workout clock now starts at Start, not when the screen loads.
4. **Screens redesigned.** History: List / Calendar / Notes. Progress: search, Total, trend lines, tap for details. Settings: grouped rows with toggles. Programs: active program section, tags, template cards. Floating pill tab bar.
5. **Settings-driven rest timer.** Rest timer on/off, one rest length for every exercise or per-exercise from the program, and extra rest after a missed set. Higher-contrast cards and dividers.

## v2

v2 is built step by step from a plan, against the requirements in [docs/v2-brd.md](docs/v2-brd.md) (the BRD; read the sections a step names before writing code, and ask if a requirement is unclear). Everything is built and tested on a **staging** Supabase project first and goes to production together at the end. Testers use both iPhone (PWA) and Android, so every feature must work on both.

Rules for every v2 step:

1. Read this file and the named BRD sections first.
2. Pure logic goes in `src/domain` with tests; UI only calls it.
3. One numbered migration per step (`0003_…`, `0004_…`). Every new table gets owner-only RLS (same "owner only" policy as the existing tables).
4. Weights in whole grams; display through the formatting helpers (`formatWeight` once units land in Step 2).
5. No secrets in code, ever: the repo is public. New env vars go in `.env.example` with a placeholder; server-side keys (e.g. the Anthropic API key) are Supabase secrets, never `VITE_` vars.
6. Finish with `npx tsc -b && npm run lint && npm run test:run` passing, then summarise what changed and what to test by hand on both phones.

Step progress:

- **Step 0 (repo, staging, secrets):** code side done: `.env.example`, `.env` untracked, gitleaks in CI (`.gitleaks.toml`), Supabase CLI config + db scripts, Sentry, README, MIT licence. Still needs the dashboard parts.
- **Step 1 (v1 fixes) / Step 2 (kg/lb, `0003`):** done. Weights in grams; `src/domain/units.ts` does display and loadable rounding.
- **Step 3 (`0004`):** invite codes + 5-account limit + 18+ age gate in DB triggers; `profiles`, append-only `consents`, `delete_my_account()`. UI: invite/DOB at sign-up (`check_invite` pre-check), `ConsentScreen` (3 separate boxes), `OnboardingScreen`, `PrivacyScreen`, Settings → Profile/Privacy/Your data (download JSON, delete account with typed DELETE). `src/domain/ownedTables.ts` lists every user table; a DB test fails if one is missing.
- **Step 4 (`0005`):** `ai_limits`, `ai_usage`, `consume_ai_quota` (advisory lock), `finish_ai_usage`, `ai_quota_status`. Edge Function `supabase/functions/ai-parse` (handlers table in `handlers.ts`, zod schemas in `schemas.ts`, prompts in `prompts.ts`, `providers.ts` picks the service: Gemini free tier by default, Claude only when the secret `ANTHROPIC_ENABLED` is `true`; AI consent must be `v2`, which names Google, one retry on invalid output, 30 s deadline, tokens only logged). Client: `src/data/ai.ts`, `useAiQuota`, `PhotoPicker` (resize to 1568 px JPEG 80%, cover boxes). Checked by `tsconfig.functions.json` (Deno shim) and `src/__ai__/handlers.test.ts`.
- **Step 5 (`0006`):** `imports`, `saved_mappings`, `workouts.import_id` (cascade), `import_workouts` and `remove_import` RPCs. `src/domain/importMapping.ts` (known Strong/Hevy/StrongLifts layouts, deterministic workout ids, program + fail streaks from history). Fixtures in `src/domain/__fixtures__/imports/` are synthetic: replace with real anonymised exports.
- **Step 6 (`0007`):** `body_weights`, `measurements`; `src/domain/trend.ts` (EMA α=0.1/day, gap-aware, `losingTooFast`). Today: weigh-in + weekly measurement cards. Progress → Body chart with tap-to-edit.
- **Step 7 (`0008`):** versioned `targets`; `src/domain/targets.ts` (Mifflin/Katch, floors, 1%/week cap, formula steps). `GoalScreen` with "How this is calculated". Activity is a fixed 1.375 until steps (Step 10).
- **Step 8 (`0009`):** `foods` (shared, read-only; 44 approximate starter foods), `household_measures` (shared + per-user), `food_entries` (client ids, offline queue), `recipes`, `saved_meals`, `food_favourites`, `user_settings.day_start_hour`. `src/domain/nutrition.ts`, `mealDraft.ts`. Food tab, meal builder, recipes, ring on Today. `scripts/seed-foods.mjs` loads INDB/IFCT from a file you download (licence: check first; repo holds no data).
- **Step 9:** ai-parse handlers `meal_text`, `meal_image`, `meal_label`, `meal_match`; review cards (numbers come from: the user's own > printed label > food DB × grams > AI estimate, which is labelled and must be checked; every item has "Edit numbers"; protein-heavy foods need grams confirmed; corrections save "my katori"). Food tab is describe-first when AI consent is on; offline typed meals queue. Eval: `tests/eval/meals.json` (10 starter meals, not weighed) + `npm run eval:meals` (needs `EVAL_EMAIL`/`EVAL_PASSWORD`).
- **Import fix (`0010`):** the real StrongLifts export (paired set columns, `YYYY/MM/DD`, skipped/assisted/timed sets); the program comes from the latest program in the file.
- **Step 10 (step counting, Android app):** skipped for now at the owner's request. Android uses the PWA.
- **Step 11 (`0011`):** `body_reports`, `src/domain/bca.ts`, `BodyReports.tsx`. AI reading of reports and weekly totals is `private: true` in ai-parse: refused unless the provider is Claude; the app offers it only with `VITE_PRIVATE_AI=true`. Needs a new consent version first.
- **Step 12 (`0012`):** goal weight; `energy.ts` (measured maintenance, goal dates, adaptive targets), `gapFill.ts`, `plateau.ts`, `weekly.ts`. Progress → Trends, cards on Today.
- **Step 13 (`0013`):** `bodyShape.ts`, `bodyProjection.ts`, Progress → Ahead. Photos in the private bucket `progress-photos`, read with `download()` so no link exists; `deleteMyAccount` deletes them first.
- **Step 14 (`0014`):** web push on both phones (no Capacitor). `claim_due_reminders()` decides what is due; pg_cron calls `send-reminders` every 15 min; `public/push-sw.js` shows it. Hidden until `VITE_VAPID_PUBLIC_KEY` is set. `feedback` + `FeedbackForm` (Settings, crash screen).
- **Files in, analysis out (after Step 15):** InBody app CSV (`reportsFromTable`: compact dates, segments, device; weights can also fill missing weigh-ins). Food diary by Excel: `src/domain/foodSheet.ts` + `FoodHistory.tsx` (download with logged meals, upload; ids come from the content plus the user id, so re-uploading adds nothing; undo). `src/domain/bodyStory.ts` + `StoryCard.tsx` (Progress → Trends) lines up tests, workouts and food; tests under 21 days apart are grouped; it states patterns, never causes.
- **Open sign-up (`0015`):** invite codes removed at the owner's request. The 18+ check and the account limit (`app_config.max_accounts`, 5) stay in `enforce_signup`. `check_invite` now only answers 'ok' or 'full'; the `invites` table is unused.
- **Step 15:** version 2.0.0 and [docs/RELEASE.md](docs/RELEASE.md) (order, secrets, rollback, phone checklist).

## Open items

- `.env` (Supabase URL + publishable key only) was committed in `dbc92af` and is in public history. The publishable key is designed to be public, so the risk is low; rotate it or purge history if a clean history matters.
- The main JS bundle is just over Vite's 500 kB warning (~149 kB gzipped); consider code-splitting later.
- Not tested against the real Supabase project from here: saving a workout, deleting data, sign-up email, Resume after the app is closed, wake lock on iOS (needs 16.4+).
- AI runs on Gemini's free tier: Google may use and review what is sent and its terms say not to send personal data. Body-composition reports and weekly totals must never go through it.
- Not built: Apple Health / Health Connect steps (Step 10).
