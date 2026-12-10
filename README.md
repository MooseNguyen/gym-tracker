# Gym Tracker

Personal workout tracker: routines, set logging with "last time" values, rest timer, history and per-exercise progress charts.
Installable on iPhone as a PWA.

**Stack:** Vite + React 19 + TypeScript, React Router, TanStack Query, Supabase (Postgres, Auth, RLS), Recharts, dnd-kit, three.js, vite-plugin-pwa. Tests: Vitest + Playwright.

## Setup

### 1. Supabase project

1. Create a free project at [supabase.com](https://supabase.com).
2. **Schema and built-in exercises**, both from `supabase/migrations` (the first built-ins come from `20261106000001_seed_built_ins.sql`, right after the schema, so the later migrations that update them find them):
   1. Link the CLI to the project (it asks for the database password; the ref is the subdomain of the project URL, 20 lowercase letters):

      ```sh
      npx supabase link --project-ref <ref>
      ```

   2. Apply every migration:

      ```sh
      npx supabase db push --dry-run   # lists what will run
      npx supabase db push
      ```

   > **A database set up before #42** (`init.sql` and `seed.sql` pasted into the SQL Editor) already has these built-ins, renamed by later migrations. Mark the seed migration as applied there, without running it: `npx supabase migration repair --status applied 20261106000001`. The migration also skips itself on any database that already has built-ins.

   > **Changing the schema later:** add a new file to `supabase/migrations` (never edit one that already ran), then `npx supabase db push --dry-run` and `npx supabase db push`. Apply migrations **only** with `db push`, never by pasting them into the SQL Editor: the CLI records what ran in `supabase_migrations.schema_migrations`, and a migration run by hand is missing there, so the next push tries to run it again (`type "…" already exists`). If that happens, check that the migration's tables and columns exist, mark it with `npx supabase migration repair --status applied <version>`, and push again.

3. **Authentication → Sign In / Providers → Email**: keep Email enabled.
   - "Confirm email" **on**: after creating the account, click the link in the confirmation email once (opening it in Safari is fine), then sign in.
   - "Confirm email" **off**: you are signed in right after creating the account. Fine for a personal app.
   - The default email templates work as they are; no custom SMTP needed.
4. **Authentication → URL Configuration**:
   - **Site URL**: your deployed URL, for example `https://gym-tracker.<account>.workers.dev`.
   - **Redirect URLs**: add `https://<your-domain>/reset-password` and `http://localhost:5173/reset-password`, otherwise the reset-password link is rejected.
5. Once your own account exists: **Authentication → Sign In / Providers → turn off "Allow new users to sign up"**.
   The URL is public, so anyone could otherwise create an account. RLS keeps your data private either way.

> The built-in email sender is rate-limited (a few emails per hour). Only sign-up confirmation and password reset send email, so that's fine for one user.

> **Backups:** the free plan keeps none you can restore. Run `npm run backup` every month: [docs/BACKUP.md](docs/BACKUP.md).

### 2. Local dev

```bash
cp .env.example .env.local   # fill in Project URL + anon key (Settings → API)
npm install
npm run dev
```

### 3. Deploy (Cloudflare Workers)

The app is static files on [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/), with no Worker script; [`wrangler.jsonc`](wrangler.jsonc) configures it and sends unknown paths to `index.html` so deep links like `/history/:id` work.
Workers Builds deploys every push to `main`, and gives each other branch its own preview URL.

1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository**. Name the Worker `gym-tracker`, the same as in `wrangler.jsonc`.
2. Build command `npm run build`, deploy command `npx wrangler deploy`, preview command `npx wrangler preview`. The Node version comes from `.nvmrc`.
3. **Settings → Build → Build variables and secrets**: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Vite embeds them while building, so the Worker's _runtime_ variables have no effect, and a change needs a new build.

Choose the URL once: sign-ins, the workout in progress and rest alerts belong to it, so changing it later means installing the app again on every phone.

To check the production build locally: `npm run build`, then `npx wrangler dev`.

> **No long-lived cache for `/assets/*`, on purpose.** A missing file there is answered with `index.html` and status 200, so an `immutable` rule could make a browser keep that HTML as a script for a year. The service worker already precaches the app's scripts and styles.

#### Error reporting (optional, Sentry)

Without these variables the app sends nothing; with them, crashes and failed requests on any phone reach [Sentry](https://sentry.io) (free plan: 5,000 errors a month), with readable stacks.

1. Create a Sentry project (platform **React**). In its settings, turn on **Security & Privacy → Prevent Storing of IP Addresses**.
2. Create an **Organization Auth Token** (Settings → Auth Tokens). It is only used to upload source maps.
3. In Cloudflare → the Worker → **Settings → Build → Build variables and secrets**:

| Variable            | Value                                | Secret?                                                                         |
| ------------------- | ------------------------------------ | ------------------------------------------------------------------------------- |
| `VITE_SENTRY_DSN`   | Project settings → Client Keys (DSN) | No: it ends up in the bundle, by design                                         |
| `SENTRY_AUTH_TOKEN` | The token from step 2                | **Yes.** Build-time only; never `VITE_`-prefix it, or it would be in the bundle |
| `SENTRY_ORG`        | Your organization slug               | No                                                                              |
| `SENTRY_PROJECT`    | The project slug                     | No                                                                              |

4. Run a new build. New issues are emailed to you by default (Alerts in Sentry).

**What is sent:** the error and its stack, browser and OS, the page path, URLs of recent requests (without query strings), the account's UUID, and the release (build id) and environment (production / preview).
**Not sent:** email, IP address, request or response bodies (workouts), headers (the session token), cookies, or anything in localStorage ([`monitoring.ts`](src/lib/monitoring.ts)).
**Not reported:** requests that got no answer (no signal, timeouts): they are not bugs, and saves retry by themselves.

#### Rest timer alerts (optional, Web Push)

Without these steps the Me sheet shows alerts as unavailable and nothing is sent. Run them once per Supabase project (also after restoring into a new one: Vault and function secrets are not in a backup). Keep every value below out of git and out of chats.

1. Apply the migration: `npx supabase db push --linked --dry-run`, then `npx supabase db push --linked`. Safe before the rest: the cron job does nothing until step 4.
2. Make the keys: `npx @pushforge/builder@2.0.5 vapid` prints a **public key** and a **private key** (JWK). Make the cron secret: `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`.
3. Put the function's secrets in `supabase/functions/.env` (ignored by git), set them, then delete the file:

   ```
   VAPID_PRIVATE_JWK={"kty":"EC","crv":"P-256",...}   # the private key, on one line
   VAPID_CONTACT=mailto:you@example.com                # push services may write to it
   REST_ALERTS_SECRET=...                              # the cron secret
   ```

   ```bash
   npx supabase secrets set --env-file supabase/functions/.env
   npx supabase functions deploy rest-alerts --no-verify-jwt
   ```

   `--no-verify-jwt`: the caller is the database, not a signed-in user; the function checks `x-cron-secret` instead.

4. In the Supabase dashboard → SQL Editor (Vault is not a migration: it holds secrets):

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/rest-alerts', 'rest_alerts_url');
   select vault.create_secret('<the cron secret>', 'rest_alerts_secret');
   ```

5. In Cloudflare → the Worker → **Settings → Build → Build variables and secrets**: `VITE_VAPID_PUBLIC_KEY` = the public key (not a secret: it is in the bundle by design). Run a new build.

To rotate the cron secret, change it in both places (`secrets set` and `vault.update_secret`). Changing the VAPID keys invalidates every subscription: each phone has to turn alerts off and on again.
Check it works: Database → Cron → `send-due-rest-alerts` runs every 5 s; Edge Functions → `rest-alerts` → Logs shows `{"sent":1,...}` after a rest.
A failed push is logged with the push service's status and reason, e.g. `pushes failed: 403 BadJwtToken` (usually `VITE_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_JWK` are not one pair, or `VAPID_CONTACT` is not a `mailto:`), or with an error name such as `SyntaxError` (`VAPID_PRIVATE_JWK` is not valid JSON).

### 4. Install on iPhone

Open the deployed URL in **Safari** → Share → **Add to Home Screen** → open the app from the icon and sign in **there**.
The home-screen app has its own storage, separate from Safari: signing in inside Safari does not sign in the app.
That's why login is email + password (with Keychain autofill) and not a magic link.

Forgot your password? Use "Forgot password?". The email link opens in Safari, where you set a new password.
Then open the app from the home screen and sign in with it.

## Scripts

| Command                               | What it does                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| `npm run dev`                         | Dev server                                                                      |
| `npm run build`                       | Type-check + production build                                                   |
| `npm run lint`                        | ESLint                                                                          |
| `npm test`                            | Unit tests (calc + workout draft logic)                                         |
| `npm run test:e2e`                    | Playwright on an iPhone 13 WebKit profile, with Supabase mocked                 |
| `npm run test:visual`                 | Screenshots and design measurements of every screen (see below); not run in CI  |
| `npm run db:types`                    | Generate TS types from the linked Supabase project (replace `src/types/db.ts`)  |
| `node scripts/repdb/fetch-images.mjs` | Re-download the RepDB exercise images listed in `scripts/repdb/library.json`    |
| `npm run backup`                      | Monthly backup of production data and photos ([docs/BACKUP.md](docs/BACKUP.md)) |
| `npm run restore -- <folder>`         | Restore a backup into a fresh project and check the counts                      |

### Comparing a visual change

`npm run test:visual` opens every screen (with mocked data, like the e2e
tests) on the iPhone 13 profile and at 1440×900, and writes to
`.taste-skill/visual/<label>/` (gitignored): a screenshot of the first screen,
a full-page one without the fixed bars, and a JSON file with the font sizes,
colours, radii, tap targets under 44px, low-contrast text and console errors.
Run it on `main` and on your branch, then compare:

```powershell
$env:VISUAL_LABEL='before'; npm run test:visual
$env:VISUAL_LABEL='after'; npm run test:visual
```

It asserts nothing about the design, so it is not part of CI.

### Flake hunt (scheduled CI)

[`e2e-repeat.yml`](.github/workflows/e2e-repeat.yml) runs the whole e2e suite 4 times every Sunday (20:00 UTC), with no retries and every CPU busy.
The PR checks retry a failed test once, so a flaky test passes there; this run fails on it instead.

- **Run it by hand:** Actions → **E2E repeated (flake hunt)** → **Run workflow** (pick the repeat count), or `gh workflow run e2e-repeat.yml -f repeat=8`.
- **When it fails** (GitHub emails whoever last changed the workflow file): download the `playwright-report-repeat` artifact and open the failing test's trace with `npx playwright show-trace <trace.zip>`. It shows the exact step and the page at that moment.
- A failure here is often a real timing bug, not just a bad test (the rest wheel, #27): reproduce it locally with `npx playwright test <file> --repeat-each=40 --workers=8` before changing the test.

### npm audit

`npm audit --omit=dev` (what ships to phones) must stay at **0**. The rest is build and lint tooling; what is left, checked on 2026-11-15, is accepted for now:

| Finding                                           | Pulled in by                                                 | Why it is accepted                                                                                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `glob`, `minimatch` (moderate), `deepmerge` (low) | `vite-plugin-pwa` → `workbox-build`                          | Build only, on this repo's own patterns. No fix: `npm audit` suggests a downgrade, and workbox-build 7.4.1 (latest) still uses them.                                    |
| `minimatch` (moderate)                            | `typescript-eslint` → `@typescript-eslint/typescript-estree` | Lint only, on our own globs. Its latest (8.72.2) still asks for `minimatch@^10`; the fix is in 11.                                                                      |
| `glob` → `minimatch` (moderate)                   | `@sentry/vite-plugin` 11.10.0                                | Build only. Fixed in 11.12.0 (2026-11-10): move it and `@sentry/react` to 11.12 together once that release is two weeks old.                                            |
| `ws` (high)                                       | `wrangler` → `miniflare`                                     | `wrangler dev` on your own machine only, never deployed. Fixed in newer Wrangler (4.172.1 uses a patched `ws`): move to it once it is two weeks old (after 2026-12-22). |

Re-check with `npm audit` when updating any of these.

## Architecture notes

- **Workout in progress = local draft** ([`draft.ts`](src/features/workout/draft.ts), [`draftStore.ts`](src/features/workout/draftStore.ts)).
  Every change is written to `localStorage`. "Finish" sends the whole workout in one `save_workout` RPC (one transaction).
  `workouts.id` is generated on the client, so retrying a save never creates duplicates.
- **Saving with a weak or lost signal** ([`useSaveWorkout`](src/features/workout/api.ts)). Offline, TanStack Query pauses the save and sends it when the phone is back online; a request that fails on the way (supabase-js reports status 0, turned into a `NetworkError` by [`unwrap`](src/lib/unwrap.ts)) or hangs past 15 s is retried with backoff up to 30 s. Meanwhile Finish reads "Waiting for signal…". Errors from the server are not retried.
  Sets edited while waiting are sent again with the same id once the first save lands. Only while the page is open: leave it or close the app and the draft stays, so pressing Finish again saves it.
- **RLS is the security boundary.** Every table is scoped to `auth.uid()`. The anon key in the bundle is public by design.
- **Derived numbers are not stored.** Volume, e1RM (Epley) and PRs are computed from sets ([`shared/calc`](src/shared/calc/index.ts)), so editing an old set can never leave stale stats.
- **Body weight** ([`src/features/body`](src/features/body), Me → Body weight): one weigh-in per account per day (`body_weights`, primary key `(user_id, measured_on)`), so a second one that day replaces the first. Stored in kg like sets and shown in the account's unit; the day is the phone's local date, not a timestamp. Exported as its own CSV from Me, next to the workouts. RLS is checked in CI ([`body_weights_rls.sql`](supabase/tests/body_weights_rls.sql)).
- **Routine vs workout** ([`routineSync.ts`](src/features/routines/routineSync.ts)): starting a routine copies it into the workout, so changes made while training never touch the routine by themselves. After Finish has saved the workout, it compares what was done (exercises with at least one saved set, their order and saved-set count) with the routine as the server has it now, and if they differ asks "Update routine?" listing the changes. Update rewrites the routine's exercise list through `save_routine`; name, notes, folder and the rest time of exercises it already had stay. Not asked when editing a saved workout. A failed update offers Try again / Skip; the workout is saved either way.
- **Sticky exercise notes** ([`notesApi.ts`](src/features/exercises/notesApi.ts), table `exercise_notes`): one note per account per exercise ("seat on 4, wide grip"), shown at the top of the exercise card and in How-to, up to 200 characters. Separate from the per-workout notes, which stay in that workout's history. Saved straight to the server, not through the workout draft: the screen shows the new note at once and goes back to the old one if the server refuses it ("Not saved", Retry). Offline, TanStack pauses the save and sends it when the signal is back; that wait is in memory, so closing the app before then loses that one edit. A note that fails to load just isn't shown: the workout never depends on it.
- **Duration set by hand** (tap Duration in the workout header, while training or editing a saved workout): the start stays and the draft's `endedAt` becomes start + the picked hours and minutes, which Finish / Save then sends as `ended_at`. While training this freezes the clock ("Duration (set)") until **Use live time**. At least 1 minute, at most 24 h and never past now, so `ended_at` is never in the future.
- **Editing a saved workout** (History → ⋯ → Edit, or Edit on its page): everything logged, plus **Started**, the date and time. Moving the start moves the end along, so the duration stays ([`moveStart`](src/features/workout/draft.ts)); a start that would put the end in the future is refused, in the UI only. There is one draft, so Edit never replaces a workout in progress ([`useEditWorkout`](src/features/workout/useEditWorkout.ts)). RPE and the workout's own notes can't be edited but are kept on save.
- **Folding History cards**: Collapse all / Expand all is remembered on the device (`localStorage`); a card folded by hand only until the page is left.
- **Rest timer** stores `restEndsAt` (a timestamp), not a counter, so it stays correct after the app is backgrounded.
  The screen is kept awake during a workout (Wake Lock API). iOS PWAs cannot schedule a notification for when the rest ends, so the server sends it (next note).
- **Rest-over notifications** ([`src/features/notifications`](src/features/notifications), migration [`20261123000000_rest_push.sql`](supabase/migrations/20261123000000_rest_push.sql), Edge Function [`rest-alerts`](supabase/functions/rest-alerts/index.ts)). iOS stops a Home Screen app's JavaScript when the phone locks, so the app cannot raise the alert itself. Instead:
  - With **Me → Rest timer alerts** on, this phone's push subscription is stored in `push_subscriptions` (one row per account and phone). Log out turns it off, so the next account on the phone opts in itself.
  - Every change to `restEndsAt` (new rest, −15, +15, Skip) upserts or deletes the account's single `rest_alerts` row, in order, with no retry: a rest is over within minutes.
  - `pg_cron` runs `private.send_due_rest_alerts()` every 5 s. Only when a row is due does it call the Edge Function through `pg_net`, with a secret of its own from Vault (not the service-role key: pg_net keeps request headers in a table until sent).
  - The function claims the due rows by deleting them (an overlapping run gets nothing), drops any more than a minute late, pushes "Rest over" to the account's phones (TTL 60 s, urgency high) and deletes subscriptions the push service reports gone (404/410).
  - [`public/push-sw.js`](public/push-sw.js), loaded into the generated service worker, shows it. iOS requires every push to show a notification, so it also appears with the app open.
  - Up to ~5 s late (the cron interval) plus Apple's delivery. iPhone needs iOS 16.4+ and the app on the Home Screen; in a Safari tab, Me says so. The notification is the same fixed text for everyone: no personal data leaves the database.

- **Error screen, not a blank page** ([`ErrorBoundary`](src/shared/ui/ErrorBoundary.tsx)). One boundary wraps the page inside the layout: a crashed page, or a lazy page whose code failed to download (offline, or after a deploy), shows "Something went wrong" + Reload while the tab bar keeps working, and another tab clears it. A second one in `main.tsx` catches the rest. Errors in event handlers and async code don't reach a boundary; queries and mutations show their own errors.
  `errorElement` would need a data router (`createBrowserRouter`); the app uses `<BrowserRouter>`.
- **Error reporting** ([`monitoring.ts`](src/lib/monitoring.ts)): React's root error options (`onCaughtError`, `onUncaughtError`, `onRecoverableError` in `main.tsx`) and TanStack Query's `QueryCache` / `MutationCache` `onError` send to Sentry; errors only, no tracing or replay. Sentry v11 collects request bodies, headers, cookies and query strings by default: all are turned off. Source maps are built `hidden` and deleted after the upload, only when `SENTRY_AUTH_TOKEN` is set. The e2e tests run with a fake DSN and check what is sent ([`monitoring.spec.ts`](e2e/monitoring.spec.ts)).

- **Drag and drop** uses dnd-kit ([`SortableList`](src/shared/ui/SortableList.tsx)): the HTML5 drag-and-drop API does not fire for touch on iOS.
  Only the ⠿ handle starts a drag (the card still scrolls), and Space + arrow keys reorder with the keyboard, announced by exercise name.
- **three.js is decoration, never required.** It lives in its own lazy chunk ([`src/three`](src/three)):
  - [`heroScene.ts`](src/three/heroScene.ts): dumbbell behind the Home / Login header. ~30 fps, pixel ratio ≤ 1.5, stops when the page is hidden or scrolled away, a still frame with Reduce Motion, and full disposal on unmount.
  - [`prBurst.ts`](src/three/prBurst.ts): 1.4 s particle burst when a set beats last time. One renderer per burst, released (`forceContextLoss`) right after: iOS allows few live WebGL contexts.
  - No WebGL, Reduce Motion, or chunk not loaded → a CSS gradient / the text banner only.
  - The chunk (~130 kB gzip) is precached by the service worker, so the burst also works offline.

## Exercise photos and instructions

Built-in exercises, photos (start and end of the movement) and steps come from [RepDB](https://repdb.co), free tier, pinned to one dataset commit ([`scripts/repdb`](scripts/repdb)).
Its license allows in-app use **with a visible credit** (shown on the Exercises page and in the How-to sheet), but not redistributing the data as a dataset or deriving from it with generative AI.
Instructions are loaded only when the "How to" sheet opens, so lists and history do not carry ~1 kB of text per exercise.
Retired built-ins RepDB doesn't cover are hidden: they keep their name for history but have no photo or steps.

### Adding built-ins from the app (admins)

An admin can add a built-in (for every user) from **Exercises → + New → Built-in**, with a start photo, an optional end photo and the steps, and edit or hide any built-in with ✎.
Photos are cropped to a 320px square JPEG on the phone and stored in the `exercise-images` Storage bucket (`own/<uuid>.jpg`, a new name for every upload, so they can be cached forever).
Only use photos you have the rights to.

Make an account admin once (SQL Editor), then **sign out and in again** so the new token carries the role:

```sql
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'
where email = 'you@example.com';
```

The role lives in `app_metadata`, which users cannot change themselves; RLS (`is_admin()`, [migration](supabase/migrations/20261113000000_admin_exercises.sql)) enforces it, and CI checks it ([`admin_rls.sql`](supabase/tests/admin_rls.sql)).
Built-ins added this way exist only in that database (not in the migrations): the monthly backup ([docs/BACKUP.md](docs/BACKUP.md)) keeps them and their photos.

They are marked `added_in_app` (the column defaults to true for every row the app inserts), so the **Added in app** chip in the exercise filters finds them, together with each user's custom exercises.
Library exercises from the migrations are `false`; a future migration that adds library exercises must set `added_in_app = false` itself.
The [migration](supabase/migrations/20261127000000_exercise_added_in_app.sql) guessed the existing ones from their photos: check its query on production once.

### Custom exercises (every user)

Anyone can add their own exercises (**+ New**) and edit or delete them later (✎, 🗑): name, muscle group, equipment. RLS lets each account change only its own (init migration).
Custom exercises have **no photo** (the placeholder icon): only admins upload photos, for built-ins.

- **Tracked as** can't be changed once the exercise exists: past sets were logged for that kind. This is a UI rule, not a database one; changing it through the API only mislabels that account's own history.

## Testing checklist that needs a real Supabase project

The E2E tests mock the network, so they do not cover SQL. After setting up Supabase, check by hand once:

- [ ] **RLS:** log in as user A, create a workout. Log in as user B (another email) → history is empty, and
      `supabase.from('workouts').select()` in the console returns `[]`.
- [ ] **RLS on exercises:** as user B, call `save_workout` with an `exercise_id` of one of user A's custom exercises
      → it fails with `new row violates row-level security policy`.
- [ ] Finish a workout, then start the same routine again → the "Previous" column shows the last values.
- [ ] Edit an old workout → the "Previous" column shows the workout _before_ it, not itself.
- [ ] Delete a custom exercise that is used in history → you get a clear error, not a silent delete.
- [ ] Create a folder, add a routine with "+" → it is saved in that folder. Delete the folder → the routine moves to "Unfiled".
- [ ] As user B, try to put a routine in one of user A's folders (`save_routine` with A's `folder_id`) → RLS error.

## Checklist on the iPhone

- [ ] Leave the phone on the bench during rest: the screen stays on (Wake Lock; broken in home-screen apps on some older iOS versions).
- [ ] Lock the phone with the side button during rest, unlock after a minute: the timer shows the right time left, ticked sets are still there.
- [ ] Me → Rest timer alerts → On (from the Home Screen app), start a 1:00 rest and lock the phone: "Rest over" arrives within a few seconds of the end, with sound. Tap it: the workout opens. Skip a rest: no notification.
- [ ] A pinned 📌 note on an exercise card reads well, wraps, and opens the note sheet when tapped.
- [ ] Drag an exercise by its ⠿ handle: it moves; dragging elsewhere on the card scrolls the page.
- [ ] Beat a set from last time: banner + particles. With Settings → Accessibility → Motion → Reduce Motion on: banner only.
