# TwentyKilo

A strength-training log for your phone. Pick a program (or build your own), tap each set as you finish it, and TwentyKilo adds weight when you've earned it and backs off when you've stalled.

It's a Progressive Web App: open it in Safari or Chrome and add it to your home screen, and it runs full screen like a native app, keeps an unfinished workout if the phone closes it, and keeps the screen awake while you train.

> Screenshots: _coming soon_

## Features

- **Programs**: start from a template (Full Body A/B, Strength + accessories, Upper/Lower, Push/Pull/Legs) or build your own: exercises, set styles (straight, pyramids, top set + back-offs, rep ranges, AMRAP, timed), progression rules, rest times and a rotation or fixed weekdays.
- **Today**: see the workout before you start (sets, weights, ↑ when the weight went up, estimated time), then start a full-screen session with warm-ups, one-tap sets, a rest timer and plates per side.
- **Automatic progression**: weight goes up when every set is hit, and deloads 10% after three failed sessions, never below the empty bar.
- **History** as a list, calendar or notes; **Progress** charts with estimated 1-rep max and a squat + bench + deadlift total.
- **Import** your history from StrongLifts, Strong, Hevy or a spreadsheet, and carry on with the same program and weights.
- **Food**: describe a meal, photograph it log by hand or fill in an Excel sheet for past meals, against calorie and protein targets worked out from your own data.
- **Body**: weight trend, tape measurements, InBody and smart-scale files, how your body tests line up with your training and food, private progress photos, and where you're heading in 12 weeks.
- **Reminders** by notification, with quiet hours.

## Stack

- React 19 + TypeScript, built with Vite, installable as a PWA (vite-plugin-pwa)
- Supabase: Postgres, Auth, row-level security on every table
- Vitest for the domain logic, oxlint for linting
- AI reading through a Supabase Edge Function: Google Gemini by default, Anthropic's Claude optional
- Sentry for error reporting (errors only, no personal data)

## Run it locally

You need Node (version in `.nvmrc`) and a Supabase project.

```bash
npm install
cp .env.example .env    # then fill in your Supabase URL and publishable key
npm run dev
```

Apply the database schema to your Supabase project with `npm run db:staging` (set `SUPABASE_STAGING_DB_URL` in `.env` first). The SQL lives in [`supabase/migrations`](supabase/migrations).

## Tests and checks

```bash
npm run test:run   # unit tests (progression, set planning, stats, formatting…)
npm run lint       # oxlint
npm run build      # type-check and production build
```

To release, follow [docs/RELEASE.md](docs/RELEASE.md).

CI runs all three on every push, plus a [gitleaks](https://github.com/gitleaks/gitleaks) scan that fails the build if a key or password is committed.

## Security and privacy

- The app only ever holds the Supabase **publishable** key. Every table is locked to its owner with row-level security, so one user can never read another's data.
- No secrets live in this repository. Real values go in `.env`, which is git-ignored.
- Error reports to Sentry exclude user details, request data, typed input and console output.

## License

[MIT](LICENSE)
