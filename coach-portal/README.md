# Iqbal Yusoff – Personal Golf Coaching Portal

Private single-coach platform: one coach, privately approved clients. Next.js (App Router) · TypeScript strict · Tailwind v4 + shadcn/ui-style components · Supabase (Postgres, Auth, private Storage) · Zod + React Hook Form · Vercel. Timestamps are stored in UTC and displayed in `Asia/Kuala_Lumpur`.

This folder is self-contained and independent of the other apps in this repository (`nusa-academy/`, the static pages).

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Scaffold, design system, authentication, roles, approval workflow | **Done** |
| 2 | Remaining schema (settings, locations, bookings, packages, payments, lessons, drills, notifications, ledger), RLS, RPCs, seed | Next |
| 3 | Dashboards, client management | |
| 4 | Booking, availability, calendar | |
| 5 | Packages, payments, credit ledger | |
| 6 | Lessons, media, swing analysis (basic) | |
| 7 | Drills, practice, notifications | |
| 8 | PWA, performance, deployment prep | |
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

## Local setup

```bash
cd coach-portal
npm install            # .npmrc sets legacy-peer-deps (eslint-config-next peer range)
cp .env.example .env.local   # fill in your Supabase values
npm run dev            # http://localhost:3000
```

Checks: `npm run typecheck`, `npm run lint`, `npm test` (unit), `npm run test:db` (migrations + RLS tests on a throw-away local PostgreSQL 15+; needs `initdb`/`pg_ctl` installed, no Docker or Supabase account).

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

See `DEPLOYMENT.md` for the checklist. Root directory: `coach-portal`; region `sin1` (in `vercel.json`).

## Known limitations (Phase 1)

- Authentication has been verified by unit tests, database/RLS tests and a browser smoke test against an unreachable database. A full sign-in round trip needs a real Supabase project and has **not** been exercised yet.
- Light theme only. PWA, offline handling and icons arrive in Phase 8.
- Client private coach notes will be a separate table (Phase 3) so they can never share a row with client-readable data.
