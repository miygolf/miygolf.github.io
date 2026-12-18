# Deployment runbook and checklist

Hosting: **Vercel** (app, region `sin1`) + **Supabase** (database, auth, private storage, region Singapore).
Nothing in this guide has been run against a real Supabase project or Vercel account yet; the tests use a local stand-in stack (see the README). Treat the first deployment as a rehearsal and tick the verification list at the end.

## 1. Supabase

- [ ] Create a project in **Singapore (ap-southeast-1)**.
- [ ] Apply every file in `supabase/migrations/` **in filename order** (SQL editor or `supabase db push`). Do not skip one: later files change functions from earlier files.
- [ ] Authentication → URL Configuration: Site URL = the production address; add `<production address>/**` (and the Vercel preview pattern if you test there) to Redirect URLs.
- [ ] Authentication → Email: **confirm email = ON**; use the templates in `supabase/templates/README.md`.
- [ ] **Custom SMTP** configured (Supabase's built-in mail is heavily rate limited and often lands in spam). Invites and password resets depend on it.
- [ ] Storage → Settings → **global upload size limit** ≥ the largest file you allow. The migrations set swing videos to 500 MB, drill videos to 200 MB, avatars to 2 MB, but Supabase also has a project-wide cap (the free plan allows only 50 MB). Either raise it (paid plan) or lower `VIDEO_MAX_BYTES` in `src/lib/lessons/media.ts` and the bucket limit to match; otherwise large uploads fail with "The upload was refused".
- [ ] Storage: the buckets `swing-media`, `drill-media`, `avatars` exist and are **not public**.
- [ ] Copy the project URL, **publishable** key and **secret** key (Settings → API).

## 2. Vercel

- [ ] Import the repository. **Root Directory: `coach-portal`**. Framework: Next.js. Node 20.9+.
- [ ] Environment variables (Production, and Preview if used). `.env.example` explains each:

  | Variable | Notes |
  |---|---|
  | `NEXT_PUBLIC_SITE_URL` | public https address, no trailing slash |
  | `NEXT_PUBLIC_SUPABASE_URL` | bare address `https://xxxx.supabase.co`, **no** `/rest/v1/` |
  | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | safe for browsers |
  | `SUPABASE_SECRET_KEY` | **server only**; never prefix with `NEXT_PUBLIC_` |
  | `CRON_SECRET` | 16+ random characters (`openssl rand -hex 24`); enables the daily clean-up job |
  | `NEXT_PUBLIC_APP_TIMEZONE` | optional, default `Asia/Kuala_Lumpur` |

- [ ] The **build fails on purpose** if these are missing or obviously wrong (secret key pasted into a public variable, `/rest/v1/` in the URL, http in production). Run the same check locally before deploying: `npm run check:env` (add `-- --production` for the strict rules, and `node --env-file=.env.local scripts/check-env.mjs` to read a file).
- [ ] `vercel.json` already sets region `sin1` and a daily cron (`/api/cron/cleanup`, 19:17 UTC = 03:17 Malaysia). Vercel sends `Authorization: Bearer $CRON_SECRET` itself.
- [ ] **Custom domain: `coach.nusagolf.com`** (a subdomain of the domain that already runs the NUSA academy; the portal is its **own** Vercel project and its **own** Supabase project, never shared with the academy, so client data stays separate).
  1. Vercel → this project → Settings → Domains → add `coach.nusagolf.com`. Vercel shows the exact DNS record to create.
  2. Namecheap → Domain List → `nusagolf.com` → Advanced DNS → add **one** record: Type `CNAME`, Host `coach`, Value = what Vercel shows (normally `cname.vercel-dns.com`). Do **not** change or delete the existing `@` / `www` records: they serve the academy.
  3. Wait until Vercel shows the domain as valid (a few minutes, sometimes longer). https is issued automatically; the app also sends HSTS.
  4. Set `NEXT_PUBLIC_SITE_URL=https://coach.nusagolf.com` in Vercel (Production) and **redeploy**, so e-mail links use it.
  5. Supabase (the portal's project) → Authentication → URL Configuration: Site URL `https://coach.nusagolf.com`, Redirect URL `https://coach.nusagolf.com/**`.
  6. Only after `https://coach.nusagolf.com/api/health` answers OK, add the "Client portal" link to the MIY Golf website pointing at `https://coach.nusagolf.com/login`.

## 3. First run

- [ ] Open `<site>/api/health` → `{"ok":true,"auth":"up"}`. Point an uptime monitor at it.
- [ ] Register the coach's account at `/register`, confirm the e-mail, then run **once** in the SQL editor:
  ```sql
  select app_private.promote_to_coach('coach@example.com');
  ```
  (It refuses if a coach already exists and cannot be called through the API.)
- [ ] Sign in as the coach → Settings: add the location(s), lesson type(s) and weekly availability. Until then clients see "booking is not open yet".

## 4. Verification (do each once, on the real deployment)

Access control
- [ ] Register a test student → they see "pending approval" and cannot open `/app/*`. Approve them from the coach side → they can.
- [ ] Suspend them → the very next page load sends them away.
- [ ] A second test student cannot see the first one's bookings, packages, payments, lessons, drills or notifications.

Core flow
- [ ] Book a lesson as the student; confirm / decline from the coach side; the student is notified.
- [ ] Complete the booking → a draft lesson report appears. Write the report with a private note, upload a swing photo and a short video, publish.
- [ ] As the student: the report and media are visible, the **private note is not**. As the *other* student: neither is reachable, and pasting a media URL from the first student's page after it has expired (1 hour) fails.
- [ ] Create a drill with a demo video, assign it, complete it as the student, check the coach is notified.
- [ ] Assign a package, book with a credit, cancel, and confirm the ledger shows hold then release.

Storage
- [ ] Upload a file larger than your global limit → friendly failure, nothing left behind.
- [ ] Open a media URL in a private window without signing in → refused. (Signed URLs, while valid, work for whoever holds them; that is why they last one hour.)

PWA
- [ ] Android Chrome: "Install app" appears; the icon and name are right; it opens full screen. iPhone Safari: Share → Add to Home Screen.
- [ ] Airplane mode → opening the app shows the offline page, never old private data.
- [ ] Lighthouse (Chrome DevTools, mobile) on `/login` and the client dashboard: note the scores; the test suite measured about 0.7 s LCP on a simulated slow phone.

Housekeeping
- [ ] Vercel → Settings → Cron Jobs shows `/api/cron/cleanup`; run it once from the dashboard and check the log says `"ok":true`.
- [ ] `npm run typecheck && npm run lint && npm test && npm run test:db` pass on the commit you deployed.

## 5. Operating it

- **Backups.** Supabase's free plan has none; the paid plans keep daily backups. Whatever the plan, take a manual `pg_dump` before every migration. Files in Storage are *not* part of a database backup.
- **Migrations.** Add a new numbered file; never edit one that has already run in production. Run it in the SQL editor in a transaction, then deploy the code that needs it.
- **Rotating keys.** Generate a new secret key in Supabase, update `SUPABASE_SECRET_KEY` in Vercel, redeploy, then revoke the old one. If a secret key was ever put in a `NEXT_PUBLIC_` variable, rotate it immediately.
- **Updating the installed app.** The service worker file is never cached, so a new deployment reaches installed copies on their next launch. If you ever change what `public/sw.js` caches, bump `VERSION` in it.
- **Logs.** The app logs error *codes* only (no names, e-mails or request bodies). Audit entries for approvals, payments, credits and publishing are in `activity_logs`.
- **Rate limits** are stored in the database (shared by all serverless instances) and trimmed automatically.
- **If something goes wrong**: Vercel → Deployments → promote the previous deployment (instant). Database changes are forward-only: fix with a new migration rather than editing history.

## 6. Never

- [ ] Never commit `.env*` files or paste the secret key into chat, issues or screenshots.
- [ ] Never make a Storage bucket public, and never add a Storage policy that lets clients list or write the private buckets.
