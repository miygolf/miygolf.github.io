# Iqbal Yusoff – Personal Golf Coaching Portal

Private single-coach platform: one coach, privately approved clients. Next.js (App Router) · TypeScript strict · Tailwind v4 + shadcn/ui-style components · Supabase (Postgres, Auth, private Storage) · Zod + React Hook Form · Vercel. Timestamps are stored in UTC and displayed in `Asia/Kuala_Lumpur`.

This folder is self-contained and independent of the other apps in this repository (`nusa-academy/`, the static pages).

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Scaffold, design system, authentication, roles, approval workflow | **Done** |
| 2 | Remaining schema, RLS, database functions (RPCs), storage buckets, seed, DB tests | **Done** |
| 3 | Dashboards, client management | Done |
| 4 | Booking, availability, calendar, settings | Done |
| 5 | Packages, payments, credit ledger | Done |
| 6 | Lessons, media, swing analysis (basic) | **Done** |
| 7 | Drills, practice, notifications | **Done** |
| 8 | PWA, performance, deployment prep | **Done** |
| 9 | **Private coaching space** (feed, direct messages incl. voice notes, timeline) | Added to roadmap |
| 10 | **Advanced swing analysis workspace** (player, frame stepping, drawing, comparison, voice-over, trimming) | Added to roadmap |
| 11 | **Coaching programmes** and **client progress** timeline | Added to roadmap |

Phases 9-11 depend on the media tables/storage of phases 2 and 6 and are scheduled after them. The video editor will be split into independent modules (player, overlay canvas, tool set, comparison, persistence). No AI body tracking or automatic swing analysis will be claimed unless it is implemented and tested.

### Phase 1 – what exists

- Sign in, request access (self-registration), forgot / reset password, pending-approval page, sign out.
- Roles `coach` / `client` and statuses `pending` / `active` / `rejected` / `suspended`, enforced in Postgres:
  - A sign-up trigger always creates a **pending client**; role data sent by the browser is ignored.
  - Exactly one coach can exist (unique index). The coach is created once from SQL (below).
  - Clients cannot change role, status, e-mail or approval fields (column privileges + guard trigger + RLS).
  - Approve / reject / suspend / reactivate through the `coach_set_client_status` RPC, with allowed transitions checked in the database and every change written to `activity_logs`.
- Server-side guards on every coach/client layout and action; the profile row is read on each request, so suspending someone takes effect immediately.
- Coach dashboard with real counts and approve/reject (with confirmation); client dashboard; coach drawer/sidebar and client bottom navigation (nav items appear only when their page exists).
- Rate limiting for login, registration and password reset (database-backed when `SUPABASE_SECRET_KEY` is set, in-memory fallback for local dev).
- Security headers/CSP, safe `next` redirects, no account enumeration, no secrets or personal data in logs.

### Phase 8 – what exists

- **Installable app (PWA):** web manifest (name, colours, icons incl. a maskable one, shortcuts to *Book a lesson* and *Practice drills*), the **MYGT logo** as app icon / favicon / iPhone home-screen icon (generated from `scripts/brand/mygt-logo.jpg` by `npm run icons`), an *Add to home screen* card (Chrome/Android uses the browser's own prompt, iPhone Safari gets the manual steps, remembered for 14 days when dismissed), and an offline banner.
- **Service worker (`public/sw.js`)** is deliberately minimal and safe: it caches only files that are identical for everyone (built JS/CSS, icons, manifest, offline page), never a page, API call, server action, Supabase request or signed media URL. Page loads always go to the network; with no connection a friendly offline page is shown instead. So nothing private is ever stored on the phone's cache, and signing out leaves nothing behind (both tested). Registration is production-only.
- **Caching headers:** pages with personal data (`/coach/*`, `/app/*`, `/login`, `/register`, `/api/*`) are `private, no-store`; `sw.js` is never cached; icons are cached for a day.
- **Housekeeping job** (`/api/cron/cleanup`, daily via Vercel Cron, protected by `CRON_SECRET`, timing-safe compare, disabled when the secret is unset or short): deletes private files older than 24 h that no lesson, drill or profile points at (abandoned or rejected uploads) through the new service-role-only database function `orphan_storage_objects` (migration `…000900`). This closes the "orphan uploads" limitation.
- **Health check** `/api/health` (uptime monitors): yes/no facts only (`{"ok":true,"auth":"up"}`), 503 when the auth service is unreachable.
- **Deployment guard:** `npm run check:env` validates the settings (bare Supabase URL, secret key not in a public variable, https in production, time zone…) and the same check **fails a Vercel build** that has wrong settings, instead of shipping a site that silently treats everyone as signed out. It never prints secret values.
- **Performance and polish:** loading skeletons on every list page, a last-resort `global-error` page, safe-area padding for notched phones. Measured on a simulated Slow 4G phone with 4× CPU slowdown: FCP about 0.6 s, LCP about 0.9 s, layout shift 0, 178–236 KB of compressed JavaScript per page (budget 350 KB, enforced by the test).
- **Accessibility:** automated axe-core checks (WCAG 2.0/2.1/2.2 A and AA) on **25 pages** at phone size report no violations, and the test proves axe really ran. This is an automated check only; it does not replace testing with a screen reader.

Phase 8 e2e (94 checks): manifest and icon validity (real PNG dimensions), headers (CSP, HSTS, no-store, no `X-Powered-By`), health endpoint, service worker registers/controls the page, only public files in the cache (also after browsing private pages and after signing out), offline fallback for private and public pages without leaking private content, offline banner, install card behaviour (event, accept, dismiss, iPhone steps, no nagging), housekeeping job auth (none / wrong / a user token are refused) and behaviour (old orphan deleted, recorded file kept, fresh upload left alone, repeat is harmless), axe on 25 pages, and the performance budgets.

### Phase 7 – what exists

- **Drill library** (`/coach/drills`, `/new`, `/[id]`): name, summary, step-by-step instructions, repetitions and minutes, and an optional **demo video** (MP4/MOV/WebM up to 200 MB) uploaded straight to the private `drill-media` bucket with the same signed-upload + server-side magic-byte check as swing media (a disguised file is refused and its object deleted; replacing or removing a video deletes the old object). Tabs: *Library*, *To do* (open assignments, with a remove button), *Completed* (with the client's feedback) and *Archived*. Archiving hides a drill from the assign lists without touching what clients already have; a drill that has ever been assigned cannot be deleted (history is kept).
- **Assigning**: from the drill page (pick a client) or from the client page (pick a drill), with an optional due date and a note to the client. The client is notified by the database; assigning the same open drill twice is refused. A to-do assignment can be taken back; a completed one cannot (it is history).
- **Client practice** (`/app/practice`, `/[id]`): *To do* (overdue ones flagged) and *Completed*; the drill page shows the coach's note, instructions, the demo video (signed URL, one hour) and a *Mark as done* form with optional feedback. Completion goes through the `complete_drill` database function (a client cannot write the table directly); doing it twice changes nothing and notifies the coach once.
- **Notifications** (`/coach/notifications`, `/app/notifications`): everything the database notifies (bookings, lessons, packages, drills), newest first, unread highlighted, *Unread* filter, mark one or *mark all as read*; clicking an item opens the right page and marks it read. An **unread badge** shows in the coach sidebar and the client navigation. No e-mail or push (see limitations).
- **Phones:** the client bottom bar now has Home, Bookings, Lessons, Practice, Alerts and **More** (Packages, Payments, Profile) so the labels stay readable at 390 px. The client dashboard tiles link to Packages / Practice / Alerts, and the coach's client page has a *Practice drills* card.
- No database changes: drills, assignments, `complete_drill`, notifications and the storage policies were all built and DB-tested in Phase 2.

Phase 7 e2e (93 checks, real Storage): create/validate/edit a drill, real demo-video upload, disguised HTML and a photo refused, replacing deletes the old object, signed URL refused for a client who does not have the drill (and for anonymous), assignment with due date and note, duplicate refused, another client cannot see/sign/complete anything, the unread badge, click-through that marks read, completion with feedback, writing the table directly refused, completing twice changes nothing, coach notified once, mark all read, assigning from the client page, remove vs completed history, archive / restore / delete rules, a client unable to create drills, self-assign or forge notifications, and 390 px layouts including the More menu.

### Phase 6 – what exists

- **Coach lessons** (`/coach/lessons`, `/coach/lessons/new`, `/coach/lessons/[id]`): tabs *Needs report* / *Published* / *All*; a lesson record is created automatically when a booking is marked completed, or by hand for a session without a booking. The lesson page has the **report** (technical observations, strengths, areas to improve, next-session goals) plus **private notes** (separate table, never sent to the client), and the **swing photos / videos**.
- **Publishing:** a draft is invisible to the client. *Publish to client* needs at least one saved section, makes the report and its media visible and notifies the client **once** (publishing again after an unpublish does not message them twice; migration `…000800`). *Unpublish* hides everything again.
- **Swing media:** photos (JPEG/PNG/WebP, 25 MB) and videos (MP4/MOV/WebM, 500 MB), each tagged *Face-on / Down the line / Other* with a caption. Files go **straight from the browser to private Storage** through a one-time signed upload URL for a server-chosen path `<client>/<lesson>/<uuid>.<ext>` (large videos never pass through the app server). After the upload the server re-reads the first bytes of the stored object, decides the real type itself (a renamed HTML/script file is refused and its object deleted), checks the size, and only then records it. HEIC is refused with a clear message.
- **Viewing:** clients see their own *published* lessons (`/app/lessons`, `/app/lessons/[id]`); photos load lazily, videos use `preload="metadata"` so nothing big downloads until played, and every file URL is a signed URL valid for one hour. The player has speed buttons (0.25× / 0.5× / 1×) and one-frame stepping (assumes 30 fps, so it is approximate).
- Deleting a file removes the object and the record. The advanced analysis workspace (drawing, side-by-side compare, voice-over) is Phase 10; nothing here claims automatic or AI swing analysis.

Phase 6 e2e (71 checks, against the **real Supabase Storage service**): create / save / publish rules (empty report refused), private notes in a separate table and absent from the client's page and API, drafts invisible to the client (page and API), real uploads (video + photo) with the recorded type/size/path, HTML disguised as MP4 refused and cleaned up, PDF refused in the browser, a client unable to get an upload URL or write to Storage, signed URLs refused before publishing (client, other client, anonymous) and working after, range requests, another client unable to open, sign or list the files, unpublish revoking access, one notification only, deleting removes object and row, **avatar upload through real Storage** (closes the Phase 3 gap), 390 px layouts.

### Phase 5 – what exists

- **Coach packages** (`/coach/packages`, `/coach/packages/[id]`): a catalogue (name, price, lessons, validity; editing never changes packages already sold), assigning a package to a client (grants credits, notifies the client, expiry counts from the purchase date), and a detail page per sold package with the **credit ledger**, *adjust credits* (signed, needs a reason, cannot go below what is held or used) and *cancel package* (refused while lessons still hold a credit).
- **Coach payments** (`/coach/payments`): record what is due and what has been received so far; add further amounts later; mark as refunded (final). Status follows the amounts (pending / partially paid / paid). Totals for received this month and outstanding. Payments can be linked to a package (the package page pre-fills the form).
- **Client** (`/app/packages`, `/app/payments`): balance (available / booked / used), expiry, and the credit history; payments the coach recorded, with what is outstanding. Read-only.
- Credits are reserved when a lesson is booked with a package, released on cancellation, and used on completion or a forfeited late cancellation; every step is a ledger line, one per booking and type, so retries and double clicks cannot deduct twice (concurrent repeat cancellations are tested).
- **Payments are manual records.** Nothing is "bank verified" anywhere (the database only allows `source = manual_entry`), and both screens say so.
- No database changes: all of it uses the Phase 2 functions.

Phase 5 e2e (68 checks): catalogue and assignment through the screens, balances and ledger, client isolation (another client sees no packages, ledger or payments; a client cannot call assign / adjust / record / cancel through the API or open coach pages), booking with a credit, release on cancel, forfeit on late cancel, repeated and simultaneous cancellations changing nothing, adjustments and refusals, nobody (not even the coach) editing the ledger through the API, partial / full / over-payment / zero-amount / refund rules, cancelling a package, and 390 px layouts.

### Phase 4 – what exists

- **Coach settings** (`/coach/settings`): booking rules (lesson length, buffer after a lesson, minimum notice, free-cancellation notice), locations, lesson types (price typed in ringgit, stored as integer sen), weekly availability (pick days + hours + location; each window is *instant* or *needs approval*), and one-off time off / extra sessions. Nothing is hard-coded: with an empty database clients see "booking is not open yet".
- **Client booking** (`/app/bookings/new`, `/app/bookings`): choose lesson and location, then a real slot from the database (`get_available_slots`: availability, buffers, blocked time, notice period, other bookings). Instant slots confirm at once; others become requests. A client can withdraw a pending request, or ask to cancel / reschedule a confirmed lesson (the coach decides). Optional package credit.
- **Coach bookings** (`/coach/bookings`): "Needs action" (requests, change requests, finished lessons not yet marked), upcoming, past, cancelled; confirm, decline with reason, cancel (optionally keeping a package credit), reschedule, mark completed / no-show (which creates the lesson-report draft). **Book for a client** can use any time, including outside published hours; overlaps are still refused by the database.
- **Calendar** (`/coach/calendar`): a Monday-to-Sunday week, one column per day on desktop and a day-by-day list on phones, with blocked time shown. It is an agenda-style view, not an hour-by-hour grid.
- Times are stored in UTC and shown / entered in Asia/Kuala_Lumpur (`zonedToUtc` also handles DST zones; unit-tested).
- No database changes in this phase: everything calls the Phase 2 functions, so the rules live in one place.

Phase 4 e2e (58 checks, real GoTrue/PostgREST/Postgres): set-up through the settings screens, instant booking, buffer and other-client availability, **two clients racing for one slot (exactly one wins)**, notice period and non-offered times refused by the database, approval flow with notifications, client cancellation request approved by the coach, coach booking and overlap refusal, blocked days, completing a lesson, access control (clients cannot open coach pages or write availability / bookings through the API), 390 px layouts.

### Phase 3 – what exists

- **Coach:** real dashboard (next 7 days, booking requests, pending registrations, active clients, this month's recorded payments); client list with search, status/level filters and pagination (search text is sanitised before it reaches PostgREST); create a client (account active at once, invite or temporary password); client detail with profile edit, avatar, status actions (approve/reject/suspend/reactivate, each confirmed and audited) and **private coach notes** that clients cannot read.
- **Client:** dashboard with honest empty states, profile page (goals, handicap, level, avatar), avatars in a private bucket (2 MB, JPEG/PNG/WebP checked by magic bytes, folder-per-user policies, signed URLs).
- Forms use `method="post"` and stay disabled until hydrated, so credentials can never end up in a URL (a bug the browser test caught).

**Browser e2e (`npm run test:e2e`)** drives real Chromium against the built app, a real GoTrue (auth) and PostgREST, with all migrations applied (needs Docker + a global Playwright; `npm run test:e2e phase4` runs one script, each on a fresh database). Phase 3 has 62 checks, Phase 4 has 58, Phase 5 has 68, Phase 6 has 71, Phase 7 has 93, Phase 8 has 94. The stack includes the real Supabase `storage-api` image, so uploads, signed URLs and Storage RLS are exercised for real. Phase 3: registration and approval gate, client isolation, privilege-escalation attempts straight at the API, client management, notes privacy, suspend/reactivate lock-out on the next request, sign-out, 390 px mobile overflow, rate limiting.
Not covered by it: e-mail (invites, reset links) and a real hosted Supabase/Vercel deployment.

### Phase 2 – what exists (database only; screens arrive in Phases 3-7)

Migrations, applied in order: `…100_foundation_profiles` · `…200_core_schema` · `…300_rls_policies` · `…400_booking_functions` · `…500_package_payment_functions`. · `…600_avatars` · `…700_booking_race_hardening` (a heavy-contention test found that 6+ people grabbing one slot at the same instant could make the database abort one request with a raw deadlock error instead of "that time was just taken". No double booking ever happened; the loser's message is now friendly, and `npm run test:db` fails without the fix).

**Tables** (all with RLS): `coach_settings` (singleton: duration 60, buffer 30, min advance 12 h, cancellation notice 24 h, all editable) · `locations` · `lesson_types` · `availability_rules` · `availability_exceptions` · `packages` · `client_packages` · `bookings` · `credit_transactions` · `payments` · `lessons` · `lesson_private_notes` · `client_coach_notes` · `lesson_media` · `drills` · `client_drills` · `notifications` · plus `profiles`, `activity_logs`, `rate_limits` from Phase 1. Money is integer sen. Private coach text is kept in separate tables (RLS cannot hide a column).

**Who can do what**
- Coach: everything. Active client: only their own rows; for lessons and media only *published* ones; drills only if assigned. Pending, rejected and suspended clients: nothing. Anonymous: nothing.
- Bookings, credits and payments have **no direct write grants for anyone**; they change only through the functions below, each one transactional, idempotent where retries are possible, and written to the audit log.

| Function | Who | What |
|---|---|---|
| `get_available_slots(location, lesson_type, from, to)` | coach, active client | Bookable start times; clients also get the minimum-notice rule |
| `create_booking(client, lesson_type, location, starts_at, payment_mode, notes)` | coach, active client | Instant or request, per the slot's mode. Re-validates the slot at submission; the coach can book any time |
| `confirm_booking` / `reject_booking` | coach | Confirm reserves a package credit; overlapping pending requests are auto-rejected and notified |
| `cancel_booking(id, reason, forfeit_credit)` | coach; client for own *pending* only | Releases the credit, or consumes it when the coach marks a late cancellation |
| `request_booking_change` / `decline_booking_change` | client / coach | Client asks to cancel or reschedule a confirmed lesson |
| `reschedule_booking` | coach | Keeps the credit; checks overlap and package expiry |
| `complete_booking(id, 'completed'\|'no_show')` | coach | Consumes the credit once; completion creates the draft lesson report |
| `assign_package` / `adjust_credits` / `cancel_client_package` | coach | Credits only ever change through the append-only ledger |
| `record_payment` / `settle_payment` / `refund_payment` | coach | Manual records (source is always `manual_entry`; never "bank verified"); status follows the amounts; refunded is final |
| `complete_drill` | client | Marks their own assigned drill complete with feedback |

**Guarantees (all covered by tests)**
- Two held bookings (confirmed/completed/no-show) can never overlap, buffer included: a Postgres exclusion constraint, so it holds even if application code is wrong. Real concurrent sessions are tested.
- Credits can never go negative or be over-booked (table CHECKs); each booking can be reserved, released and consumed at most once (unique ledger index); counters always equal the ledger sums.
- Booking status transitions are enforced inside the functions; final states stay final.
- `credit_transactions` and `activity_logs` are append-only, even for the database owner.
- Private storage buckets `swing-media` and `drill-media`; a client can read a file only if it is recorded against *their published* lesson / *their assigned* drill. Path convention `<client_id>/<lesson_id>/<file>`.

**Seed** (optional example data, never referenced by app logic): `supabase/seed.sql` adds the three example locations, one "Private lesson" type (RM 250) and one example 5-lesson package. Run it in the SQL editor after the migrations; it is idempotent. Replace the prices and validity with your own.

## Local setup

```bash
cd coach-portal
npm install            # .npmrc sets legacy-peer-deps (eslint-config-next peer range)
cp .env.example .env.local   # fill in your Supabase values
npm run dev            # http://localhost:3000
```

Checks: `npm run typecheck`, `npm run lint`, `npm test` (unit), `npm run test:db` (migrations, RLS, functions and concurrency tests on a throw-away local PostgreSQL 15+; needs `initdb`/`pg_ctl` installed, no Docker or Supabase account). Each DB test file runs in a fresh database.

## Supabase setup

1. Create a project in **Singapore (ap-southeast-1)**.
2. Apply `supabase/migrations/*.sql` in order: SQL editor, or `supabase db push` with the CLI.
3. Authentication → URL Configuration: Site URL = your app URL; add `<app URL>/**` to Redirect URLs.
4. Authentication → Email Templates: use the links in `supabase/templates/README.md`.
5. Copy the project URL, publishable key and secret key into `.env.local` / Vercel. **The secret key is server-only.**
6. Create the coach: sign up at `/register` with the coach's email, confirm the email, then run **once** in the SQL editor:
   ```sql
   select app_private.promote_to_coach('coach@example.com');
   ```
   It refuses to run if a coach already exists and is not callable through the API.

## Deployment (Vercel)

See `DEPLOYMENT.md` for the runbook and verification checklist. Root directory: `coach-portal`; region `sin1` and the daily cron are in `vercel.json`. Run `npm run check:env` before deploying.

## Known limitations

- Database tests run on plain PostgreSQL with a small stand-in for Supabase Auth/Storage (`supabase/tests/00_supabase_stub.sql`), **not** on a real Supabase project. Run the migrations on a real project and re-check the storage policies and signed URLs there before relying on them.
- Notifications are in-app only: there is no e-mail, push or reminder delivery yet (PWA push, if wanted, is a Phase 8 decision). Notifications are not live; the list and badge update when a page is opened or refreshed.
- Drills: no recurring/scheduled practice plans, no client-uploaded practice videos and no repetition tracking (a drill is simply to do or done). Programmes that group drills into weeks come in Phase 11.
- Not built yet in booking: recurring bookings, waiting lists, e-mail/push reminders (in-app notifications are created by the database but there is no notifications screen until Phase 7), online payment or invoices/receipts (payments are manual records), and automatic expiry reminders.
- Deleting a client who has bookings, payments or lessons is refused by design (financial/lesson history is kept); suspend them instead.
- If two availability windows overlap with different modes, the more permissive mode (instant) wins.
- Authentication has been verified by unit tests, database/RLS tests and a browser smoke test against an unreachable database. Sign-in is exercised end to end against a real GoTrue in `npm run test:e2e`; a real hosted Supabase project and Vercel deployment have **not** been exercised.
- Light theme only. PWA, offline handling and icons arrive in Phase 8.
- Private coach notes already live in their own tables (`client_coach_notes`, `lesson_private_notes`); their screens exist since Phases 3 and 6.
- Swing media: an upload that is started but never registered is removed by the daily clean-up job after 24 hours (it must be scheduled on Vercel with `CRON_SECRET` set). Unpublishing stops new signed URLs immediately, but a URL already issued stays valid for up to one hour. Frame stepping assumes 30 fps. HEIC photos/videos are not accepted (convert or export as JPEG/MP4).
- PWA: tested in desktop Chromium with phone emulation only, **not on a real iPhone or Android phone** (the install prompt event is simulated). There is no push notification and no offline data: offline you see a notice and the offline page, never cached private pages. Lighthouse itself was not run; the performance figures come from a throttled Chromium measurement. The in-app header still shows the earlier flag mark; the app icon, favicon and offline page use the MYGT logo.
