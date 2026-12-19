# Releasing v2

Do the steps in this order. The new app needs the new tables, so the database goes first. The old app keeps working with the new tables.

## 1. Back up

Supabase → Database → Backups. The free plan has none: in the app, use Settings → Download my data instead (it doesn't include progress photos).

## 2. Database

Supabase → SQL Editor. Run each file in [supabase/migrations](../supabase/migrations) that hasn't run yet, one at a time, in number order. Each should end with "Success".

| File | Adds |
|---|---|
| `0003`–`0009` | Units, invites and consent, AI limits, import, body, targets, food |
| `0010_import_timed_sets.sql` | Planks and other timed sets in imports |
| `0011_body_reports.sql` | Body-composition reports |
| `0012_goal_weight.sql` | Goal weight |
| `0013_progress_photos.sql` | Private photo storage |
| `0014_reminders_feedback.sql` | Reminders and problem reports |
| `0015_open_signup.sql` | Sign-up without an invite code |

Then check that every table is locked to its owner. This must return no rows:

```sql
select relname from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;
```

`npm run db:prod` does the same from a terminal, but only if every earlier migration was also applied that way. Files run by hand aren't in its records, and it would try to run them again.

## 3. Functions

| Function | Needs these secrets |
|---|---|
| `ai-parse` | `GEMINI_API_KEY`. Optional: `ANTHROPIC_ENABLED`, `ANTHROPIC_API_KEY` |
| `send-reminders` | `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` |

```bash
npx supabase functions deploy ai-parse --use-api --project-ref <project-ref>
npx supabase functions deploy send-reminders --use-api --project-ref <project-ref>
```

Both run with "Verify JWT" off: `ai-parse` checks the user itself, `send-reminders` checks `CRON_SECRET`.

## 4. Reminders (optional)

Until this is done the Reminders section stays hidden and everything else works.

1. Make the keys: `npx web-push generate-vapid-keys`. Keep the private key out of the repo.
2. Supabase → Edge Functions → Secrets: add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (the app's `https://` address) and `CRON_SECRET` (a long random password: `openssl rand -hex 32`).
3. Supabase → SQL Editor, so the database can call the function:
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<the same CRON_SECRET>', 'cron_secret');
   ```
4. Vercel → Settings → Environment Variables: add `VITE_VAPID_PUBLIC_KEY` (the public key only), then redeploy.

## 5. Foods

`0009` includes 44 starter foods. For more, download a food table, check its licence, then run `npm run seed:foods`.

## 6. App

`npx tsc -b && npm run lint && npm run test:run`, then push to `main`. Vercel publishes it.

## 7. Before turning Claude on

Body reports and weekly totals are never sent to Gemini's free tier; the server refuses. They are offered to AI only when `ANTHROPIC_ENABLED=true` (Supabase) and `VITE_PRIVATE_AI=true` (Vercel). **The consent text doesn't mention them yet.** First update the AI text in `src/domain/profile.ts`, raise `CONSENT_VERSION`, and update the accepted versions there and in `ai-parse`, so everyone is asked again.

## Going back

- **App:** Vercel → Deployments → pick the last good one → Promote to Production. Nothing needs undoing in the database.
- **Reminders:** `select cron.unschedule('send-reminders');`
- **AI:** set the limits in `ai_limits` to 0, or delete the `GEMINI_API_KEY` secret. Everything can be logged by hand.

## Test on both phones

- [ ] Sign up, consent, onboarding
- [ ] Import a history file; import it again and nothing is added twice
- [ ] Three workouts, one with the app closed halfway
- [ ] Meals for a week: typed, photographed, and one while offline
- [ ] Weigh in daily; tape measurements once
- [ ] Type in a body report; open Trends and Ahead
- [ ] Take a front and a side photo, then delete one
- [ ] Switch kg ↔ lb
- [ ] A meal reminder arrives; none arrives in quiet hours or after turning it off
- [ ] Report a problem, and see it in the `feedback` table
- [ ] Delete a test account; its rows and photos are gone

During the test, look at Sentry, `feedback` and `ai_usage` every day or two.

## Not in this release

Step counting (Step 10) and the Android app it needs. Android uses the web app.
