# Deployment — NUSA Golf Academy platform

Everything below can be done from a browser (phone or computer). Use a **new,
separate Supabase project** for NUSA — do not reuse another app's project.

## 1. Supabase (database, sign-in, file storage)

1. supabase.com → **New project** → name `nusa-production`, region **Southeast Asia
   (Singapore)**, strong database password (keep it private — never paste it into chat or code).
2. **SQL Editor → New query** → paste the whole of `supabase/setup_all.sql` → **Run**.
   It creates all 47 tables, security rules, storage buckets and reference data in one
   transaction (all or nothing). Do **not** run `seed.sql` on production — it is sample data.
3. **Authentication → URL Configuration**
   - Site URL: your Vercel address, e.g. `https://nusa-academy.vercel.app`
   - Redirect URLs: `https://nusa-academy.vercel.app/**` (add your own domain later)
4. **Authentication → Sign In / Providers → Email**: keep *Confirm email* ON for production.
5. **Authentication → Emails → Templates**: for **Confirm signup**, **Invite user** and
   **Reset password**, replace the message body with the matching file in
   `supabase/templates/` (`confirmation.html`, `invite.html`, `recovery.html`). Their links
   use the token_hash flow, so they work even when the email is opened on another phone
   or in the Gmail app. With Supabase's default templates a reset link only works in the
   browser that asked for it.
6. **Authentication → Emails → SMTP**: set up custom SMTP (e.g. Resend, Brevo, Amazon SES)
   before launch. The built-in mailer only sends a few emails per hour.
7. **Project Settings → API Keys**: copy the **Project URL**, the **publishable key**
   (`sb_publishable_…`) and the **secret key** (`sb_secret_…`). The secret key goes
   only into Vercel's environment variables.

## 2. Vercel (the app)

1. vercel.com → **Add New → Project** → import the GitHub repo `miygolf/miygolf.github.io`.
2. **Root Directory**: `nusa-academy` (important — the repo also holds the website).
3. Framework: Next.js (auto-detected). Build command and output: defaults.
4. **Environment Variables** (Production and Preview):

   | Name | Value | Secret? |
   |---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL | no |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` | no (safe in browser; RLS protects data) |
   | `NEXT_PUBLIC_SITE_URL` | your app address, e.g. `https://nusa-academy.vercel.app` (optional on Vercel: falls back to the production .vercel.app address) | no |
   | `SUPABASE_SECRET_KEY` | `sb_secret_…` | **yes — never prefix with NEXT_PUBLIC_** |
   | `CRON_SECRET` | any long random text (16+ characters) — protects the daily job | **yes** |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | email sending (Gmail: `smtp.gmail.com`, `465`, your Gmail, a 16-letter App Password, `NUSA Golf Academy <you@gmail.com>`) | `SMTP_PASS` **yes** |
   | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE`, `WHATSAPP_TEMPLATE_LANG` | optional — Meta WhatsApp Cloud API; template with 3 body variables: title, message, link | `WHATSAPP_TOKEN` **yes** |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | phone notifications (step 7); optional `VAPID_SUBJECT` = `mailto:you@example.com` | `VAPID_PRIVATE_KEY` **yes** |

5. **Deploy**. Open the URL — you should see the NUSA landing page.

   **Phone shortcut:** Supabase → your project → **Connect** (top bar) → **App Frameworks** →
   Next.js → copy the `.env.local` block. In Vercel → Settings → Environment Variables, paste
   it into the first **Key** box: Vercel splits it into separate variables. Either key name
   (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`) works.
   `SUPABASE_SECRET_KEY` is needed to invite staff and to send email / WhatsApp notifications.
   The daily job (reminders, expiry warnings, delivery) is set in `vercel.json` and runs at
   20:00 Malaysia time once `CRON_SECRET` is set. Check everything on **Messages → Delivery set-up**.
   Environment variables take effect on the next deployment (Redeploy, or the next push to main).

   **Region.** `vercel.json` runs the app's functions in Singapore (`sin1`), next to the
   Supabase database (keep every academy's Supabase project in Singapore, ap-southeast-1).
   Each page asks the database several times, so a function far from it (Vercel's default is
   Washington, `iad1`) adds a trip across the Pacific to every request. Check it at
   `https://YOUR-DOMAIN/api/health`: `region` should read `sin1`, and `database_round_trip_ms`
   is usually 30–80 ms (each trip goes through Supabase's API gateway; the first one in a while
   is slower while the connection opens). The check reads no data (the database refuses its query).

## 3. Create the first Super Admin (one time)

1. Supabase → **Authentication → Users → Add user → Create new user** with the owner's
   email and a password, tick *Auto confirm*. (Accounts created here start with no role.)
2. Supabase → **SQL Editor**:
   ```sql
   select app_private.bootstrap_super_admin('owner@your-email.com');
   ```
   It refuses to run a second time once a Super Admin exists.
3. Sign in on the app → you land in the **Super Admin** portal.
4. **Users & roles → Invite user** for managers and coaches. They receive an email,
   set a password and land in their portal.
5. **Permissions**: review what managers may do.
6. **Owner** (optional, hidden): for the platform's owner. An Owner opens the same
   portal and holds every permission, managers and permissions included, but cannot
   grant Super Admin or change a Super Admin's account (unless also a Super Admin).
   Only an Owner sees who the Owner is: to everyone else, the Super Admin included,
   the account and the Owner role do not appear anywhere in the app (the Owner's
   actions stay in the audit log as "System"). Nobody changes an Owner in the app.
   The role is set and removed only in the Supabase **SQL Editor**; the person must
   have an account first:
   ```sql
   -- make Owner
   insert into public.user_roles (user_id, role_id)
   select p.id, r.id from public.profiles p, public.roles r
   where lower(p.email) = lower('owner@example.com') and r.key = 'owner'
   on conflict do nothing;
   update public.profiles set status = 'active' where lower(email) = lower('owner@example.com');

   -- remove Owner
   delete from public.user_roles
   where role_id = (select id from public.roles where key = 'owner')
     and user_id = (select id from public.profiles where lower(email) = lower('owner@example.com'));
   ```

## 4. Before inviting real students

- [ ] Edit `src/app/privacy/page.tsx` with the academy's legal name, registration
      number and data-protection contact (PDPA).
- [ ] Custom SMTP configured (step 1.5).
- [ ] Confirm email ON.
- [ ] Supabase **Database → Backups** checked; consider PITR on the Pro plan.
- [x] Own domain: **www.nusagolf.com** (bought at Namecheap). Vercel → Settings → Domains
      (`nusagolf.com` redirects to `www`); Namecheap → Advanced DNS: `A @ 76.76.21.21` and
      `CNAME www` → the value Vercel shows. Supabase → Authentication → URL Configuration:
      Site URL `https://www.nusagolf.com`, Redirect URLs `https://www.nusagolf.com/**` and
      `https://nusagolf.com/**`. Redeploy so email links use it.
- [ ] Phone notifications set up (step 7) and tried on your own phone.
- [ ] Backups running (step 8) and the passphrase stored somewhere safe.
- [ ] Go through the production checklist (step 9).

## 5. Updating the database later

(Riise Golf Academy gets the same update from GitHub, see section 11.)

Each new phase adds files to `supabase/migrations/`. Apply **only the new files**, in
order, in the SQL Editor (or `supabase db push` from a computer with the Supabase CLI).
`setup_all.sql` is only for a brand-new empty project.

## 6. Local development (computer)

```bash
cd nusa-academy
npm install
npx supabase start            # needs Docker; applies migrations + dev seed
cp .env.example .env.local    # fill with the keys `supabase start` prints
npm run dev                   # http://localhost:3000
npm run test:db               # database + security tests (plain PostgreSQL)
npm run typecheck && npm run build
```
Promote your local admin with the bootstrap SQL above (`psql` to port 54322).

## 7. Phone notifications (Web Push)

1. Make a key pair once: the setup page has a generator, or on a computer
   `npx web-push generate-vapid-keys`.
2. Vercel → Settings → Environment Variables: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (public key)
   and `VAPID_PRIVATE_KEY` (private key, secret). Optional `VAPID_SUBJECT`
   (`mailto:` your email). **Redeploy.**
3. On the phone: open the app → **My account → App & phone notifications** →
   *Turn on* → allow. *Send a test* should pop up a notification.
   - Android (Chrome): works in the browser or installed.
   - iPhone (iOS 16.4+): first *Share → Add to Home Screen*, open the app from the
     home screen, then turn it on there.
4. Keep the same keys: new keys make every phone turn notifications on again.
5. Settings → Notifications → `notifications.push_enabled` switches it off for everyone.

## 8. Backups and restore

Supabase keeps its own daily backups (Database → Backups). On top of that, a
GitHub Action (`.github/workflows/nusa-db-backup.yml`) takes an **encrypted**
copy of all academy data every night at 02:17 Malaysia time and keeps it 30 days.

**Set up (one time):** GitHub → the repo → **Settings → Secrets and variables →
Actions → New repository secret**:

| Name | Value |
|---|---|
| `SUPABASE_DB_URL` | Supabase → **Connect** → *Session pooler* connection string, with the database password filled in |
| `BACKUP_PASSPHRASE` | a long random passphrase (20+ characters). **Keep a copy somewhere safe** — without it a backup cannot be opened |

Then **Actions → NUSA database backup → Run workflow** once and check it turns green.
Spaces, line breaks and quotes around the connection string are ignored. If it is
still wrong (a psql command, `[YOUR-PASSWORD]` left in, the Direct connection that
GitHub cannot reach), the run fails with that reason and never prints the value.
The repository is public: anyone with a GitHub account can download the file, which
is why it is encrypted. Never change the workflow to upload an unencrypted dump.

**Restore** (on a computer with PostgreSQL 17 tools; replaces every row):
```bash
gpg -d nusa-backup-YYYYMMDD-HHMM.tar.gz.gpg | tar -xz      # asks for the passphrase
# a new or emptied project: run supabase/setup_all.sql first (and any later migrations)
bash scripts/restore-db.sh "<session pooler connection string>" nusa-backup
```
`nusa-backup/manifest.txt` lists the row count of every table at backup time.
The backup holds the database (including sign-in accounts, passwords hashed), not the
files in Storage (videos, receipts).

## 9. Production checklist

- [ ] Vercel production uses the **production** Supabase project; it was never seeded.
- [ ] All migrations applied (Settings → Data clean-up card shows; Messages → Delivery set-up all ticks).
- [ ] `CRON_SECRET` set; Vercel → Cron Jobs shows `/api/cron/daily`.
- [ ] Supabase → Authentication: *Confirm email* on; Site URL and redirect URLs = the app address;
      custom SMTP; optionally Email OTP expiration 86400 (invite links last 24 h).
- [ ] Supabase → Authentication → Attack protection: leaked-password protection on (Pro plan).
- [ ] Backups (step 8) green; Supabase Backups checked.
- [ ] Website → contact filled in (the privacy notice names it); `privacy.video_removal_days`, `data.retention_months`,
      `data.audit_retention_months` agreed with the academy (Settings).
- [ ] Phone check: sign in on Android and iPhone, install the app, turn on notifications,
      airplane mode shows the offline page.
- [ ] Security review (`docs/09-security-review.md` §8) repeated by hand.

## 10. Demo academy (for people trying the system)

A second, separate copy of the app with **made-up data only**, so a possible buyer
or tester can sign in as any role without seeing a real student. It never shares a
database with the live academy.

1. **Supabase:** create a *new* project (e.g. `nusa-demo`). Do not run any SQL in it.
2. **GitHub secret** `DEMO_DB_URL`: that project's *Session pooler* connection string,
   with its password. Then **Actions → NUSA demo reset → Run workflow**. The first run
   creates every table (all migrations) and loads the example academy; after that it
   runs every night at 03:07 (Kuala Lumpur), bringing in new migrations and putting
   the example data back.
3. **Vercel:** a *new* project from the same repository, root directory `nusa-academy`,
   with these variables (values from the **demo** Supabase project):

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | demo project URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | demo publishable key |
   | `SUPABASE_SECRET_KEY` | demo secret key |
   | `NEXT_PUBLIC_SITE_URL` | `https://demo.nusagolf.com` |
   | `NEXT_PUBLIC_DEMO_MODE` | `true` |

   No email, WhatsApp, push or cron variables: the demo sends nothing.
4. **Domain:** add `demo.nusagolf.com` to that Vercel project and the CNAME record it
   shows at the DNS provider.

In demo mode the app shows a banner on every page and one-tap sign-in for each role
(the accounts and the shared password are in `src/lib/demo.ts` and
`supabase/demo/data.sql`). Sign-up, invitations, password emails, password changes,
suspending accounts and removing roles are off, so the demo accounts keep working
for everyone until the nightly reset.

**Safety.** `scripts/demo-reset.sh` first runs `supabase/demo/guard.sql`, which marks a
brand-new, empty project as the demo and refuses any other database (one that has the
academy's tables or any sign-in account) without changing anything. The workflow also
refuses when `DEMO_DB_URL` and `SUPABASE_DB_URL` point at the same project. Never set
`NEXT_PUBLIC_DEMO_MODE` on the live project.

Files uploaded in the demo (receipts, videos) stay in its storage after a reset; the
Supabase free plan allows 1 GB. A free project that is idle for a week may be paused:
restore it from the Supabase dashboard.

## 11. Another academy on the same code (Riise Golf Academy)

The same code runs more than one academy. Each academy has **its own Supabase
project** (its own students, payments and logins: nothing is shared) and **its own
Vercel project**. One push to `main` updates every academy.

`NEXT_PUBLIC_BRAND` picks the look and wording (see `src/lib/brand.ts`):

| Value | Academy | Logo and colours | Journey |
|---|---|---|---|
| *(not set)* or `nusa` | Nusa Golf | black, white, silver | NUSA: Nurture · Understand · Strengthen · Achieve |
| `riise` | Riise Golf Academy | RIISE logo, black and orange | RIISE: Refine · Inspire · Improve · Strengthen · Excel |

Set up Riise Golf Academy like this:

1. **Supabase:** a new project in the Riise account (region Singapore). Do not run
   any SQL in it. Put its *Session pooler* connection string (with its password) in the
   GitHub secret `RIISE_DB_URL`, then **Actions → Riise database → Run workflow**
   (`.github/workflows/riise-db.yml`, `scripts/academy-db.sh`). The first run creates
   every table and applies `supabase/brands/riise.sql` (academy name, RIISE Journey,
   first stage Refine, receipts numbered `RIISE-2026-…`); after that it runs on every
   push to `main` that adds a migration, so Riise gets database updates by itself. It
   refuses any database that is not Riise's. (Without GitHub: paste
   `supabase/setup_riise.sql` in the SQL Editor once instead, and later migrations by hand.)
   Then steps 3–7 of section 1, with these values:
   - Site URL `https://www.riisegolfacademy.com`; Redirect URLs `https://www.riisegolfacademy.com/**`
     and `https://riisegolfacademy.com/**`.
   - Email templates: the files in `supabase/templates/riise/` (orange RIISE header).
   - SMTP sender name: `Riise Golf Academy`.
2. **Vercel:** Add New → Project → the same repository, root directory `nusa-academy`,
   with the Riise Supabase values and:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_BRAND` | `riise` |
   | `NEXT_PUBLIC_SITE_URL` | `https://www.riisegolfacademy.com` |
   | `CRON_SECRET` | a new random text (not Nusa's) |
   | `SMTP_*`, VAPID keys | as in section 2 (VAPID keys: make a new pair) |

3. **Domain:** in the Riise Vercel project → Settings → Domains → add
   `riisegolfacademy.com` and `www.riisegolfacademy.com` (the domain was bought at
   Vercel, so DNS is set automatically). Make `www` the main one.
4. **First Super Admin:** section 3, on the Riise project.

Database updates (section 5) are still run by hand on Nusa Golf; the Riise
workflow brings them to Riise.
Riise has no user manual PDFs yet, so its guided tours do not offer one.

## 12. Changing the academy's Gmail

Each academy (Nusa, Riise) is changed on its own:

1. New Gmail: turn on 2-Step Verification, then create an **App password**.
2. Vercel (that academy's project) → Environment Variables: `SMTP_USER` = new Gmail,
   `SMTP_PASS` = the App password (and `EMAIL_FROM` if it is set). Redeploy.
3. Supabase (that academy's project) → Authentication → Emails → SMTP Settings:
   Sender email, Username and Password.
4. App → Settings: the academy email.
5. Test Forgot password and Messages → Send test email. Coaches add the new address
   to their Contacts and Gmail "Never send it to Spam" filter, so calendar invites
   do not land in Spam.

## 13. The public website

NUSA's address opens a public website for people who are not signed in; Riise keeps its simple
sign-in page (`publicSite` in `src/lib/brand.ts`). Everything on it comes from the academy's own
records, so there is no second place to keep up to date.

1. The database needs migration `20261223000100_public_website.sql`. Until it has run, visitors keep
   seeing the simple sign-in page; nothing else breaks.
2. **Website** (Super Admin, or a manager with *Manage settings*): switch on each coach who agrees to
   be shown (all start **off**), add photos, add WhatsApp, email and social names. Programmes,
   packages and locations start **on**: switch off whatever visitors should not see.
3. Google, link previews and the sitemap use the site's own address (`NEXT_PUBLIC_SITE_URL`, or the
   one Vercel gives). `nusagolf.com` forwards to `www.nusagolf.com`; the pages then name the `www.` one.
4. Google: add the site in Search Console and submit `https://www.nusagolf.com/sitemap.xml`.

The whole website can be switched off on the same page (back to the sign-in page, not listed).

## Security notes

- The secret key bypasses Row Level Security. It is read only in
  `src/lib/supabase/admin.ts`, which is marked `server-only`.
- Never commit `.env.local` (it is git-ignored).
- Rotate the secret key in Supabase if it is ever exposed.
- The service worker never caches private pages; signing out removes the device's
  phone-notification subscription. Full review: `docs/09-security-review.md`.
