# NUSA Golf Academy Platform

**Nurture · Understand · Strengthen · Achieve**

Multi-location golf academy management: five role-based portals (Super Admin and
Owner, Manager, Coach, Student, Parent/Guardian), bookings with database-level
double-booking protection, packages and lesson credits, MYR payments, coach
remuneration, NUSA-Journey coaching records, drills, swing videos and notifications.

Live: **https://www.nusagolf.com** (Vercel; `nusagolf.com` redirects to `www`).

Stack: Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · Supabase
(PostgreSQL, Auth, Storage, Row Level Security) · Vercel · PWA.

## Documents

| | |
|---|---|
| A. System architecture | [docs/01-system-architecture.md](docs/01-system-architecture.md) |
| B. Entity relationship diagram | [docs/02-entity-relationship-diagram.md](docs/02-entity-relationship-diagram.md) |
| C. Database schema | [docs/03-database-schema.md](docs/03-database-schema.md) · [supabase/migrations](supabase/migrations) |
| D. Role & permission matrix | [docs/04-roles-permissions.md](docs/04-roles-permissions.md) |
| E. User journeys | [docs/05-user-journeys.md](docs/05-user-journeys.md) |
| F. Booking workflow | [docs/06-booking-workflow.md](docs/06-booking-workflow.md) |
| G. Multi-location workflow | [docs/07-multi-location-workflow.md](docs/07-multi-location-workflow.md) |
| H. Roadmap & phase status | [docs/08-development-roadmap.md](docs/08-development-roadmap.md) |
| I. Security review | [docs/09-security-review.md](docs/09-security-review.md) |
| Deployment | [DEPLOYMENT.md](DEPLOYMENT.md) |

## Status

**Phase 1 complete** (setup, design system, authentication, roles, full database, RLS).
**Phase 2 complete** (admin dashboard, settings, students, coaches, locations, programmes & location pricing).
**Phase 3 complete** (coach availability & time off, available slots, instant and request booking, approvals, schedule day/week, reschedule & cancellation policy).
**Phase 4 complete** (packages & purchases, payments with receipt upload and manual verification, receipt PDF, refunds, attendance with credit deduction, coach pay rules, earnings and monthly statements).
**Phase 5 complete** (NUSA stage, lesson notes with coach-only notes, assessments, milestones, drill library and assignments, practice logs, video consent, resumable swing-video upload with signed playback).
**Phase 6 complete** (notification bell and page, email & WhatsApp delivery with a daily reminder job, announcements, reports with CSV exports, golf profiles, add-to-calendar).
**Phase 7 complete** (installable PWA with an offline page, phone notifications, data clean-up and erasure for PDPA, security headers and review, mobile and speed checks, encrypted daily database backups).
**Public website** (NUSA only, signed out: home, lessons & prices, coaches, locations, free lesson times, booking hand-off through sign-up; staff choose what shows under **Website**).

## Project layout

```
docs/                 design documents (A–H)
supabase/migrations/  the database, in order (source of truth)
supabase/setup_all.sql   all migrations in one file for a new project (generated)
supabase/seed.sql     development sample data — never production
supabase/tests/       database + RLS test-suite (runs on plain PostgreSQL)
src/proxy.ts          session refresh + signed-out redirect
src/app/              routes: (site) = public website, (auth), admin, manager, coach, student, parent, account
src/components/       design system (ui), app shell, brand
src/features/         business modules (users, access, audit, overview, journey, locations, programmes, coaches, students, settings, booking, finance, site = public website, website = its staff page)
src/lib/              supabase clients, auth/access helpers, errors, utils
tests/e2e/            browser end-to-end checks
public/sw.js          service worker (offline page + phone notifications; no private data cached)
scripts/              setup-SQL builder, database backup and restore
```

## Scripts

| | |
|---|---|
| `npm run dev` | local app |
| `npm run build` / `npm start` | production build / serve |
| `npm run typecheck` | TypeScript |
| `npm run test:db` | migrations + security tests on a throw-away PostgreSQL |
| `npm run test:e2e` | Phase 1 browser tests (needs local Supabase + running app) |
| `npm run test:e2e:phase2` | Phase 2 browser tests (fresh `supabase db reset` first) |
| `npm run test:e2e:phase3` | Phase 3 browser tests (fresh `supabase db reset` first) |
| `npm run test:e2e:phase4` | Phase 4 browser tests (fresh `supabase db reset` first) |
| `npm run test:e2e:phase5` | Phase 5 browser tests (fresh `supabase db reset` first; needs ffmpeg) |
| `npm run test:e2e:phase6` | Phase 6 browser tests (fresh `supabase db reset` first; start the app with the mock delivery settings listed at the top of the test file) |
| `npm run test:e2e:phase7` | Phase 7 checks on the **production build** (`node tests/e2e/phase7.e2e.cjs --prepare` first; see the top of the file) |
| `npm run test:e2e:website` | public website and its staff page (demo data: `supabase/demo/reset.sql`, then `data.sql`) |
| `node scripts/site-shots.cjs` | renew the website's app pictures and link-preview image in `public/site/` (demo data) |
| `npm run db:setup-sql` | regenerate `supabase/setup_all.sql` after adding a migration |
