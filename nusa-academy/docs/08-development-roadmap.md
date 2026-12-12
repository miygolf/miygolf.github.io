# H. Development Roadmap

Status as of **12 Dec 2026**. Each phase ends with: functional tests, fixes,
role-permission tests, database verification, documentation, roadmap update.

| Phase | Scope | Status |
|---|---|---|
| **1** | Project setup · design system · authentication · user roles · database architecture (all 47 tables) · RLS | ✅ **Complete** — see below |
| **2** | Admin dashboard (figures, system settings) · student management · coach management · location management (hours, closures, facilities, programmes & location pricing) | ✅ **Complete** — see below |
| 3 | Availability management · booking calendar (day/week) · manual booking + approval queue · automatic booking · `get_available_slots` · reschedule/cancel policy | Next |
| 4 | Packages & purchases · payments (manual verification, receipts PDF) · refunds · attendance + credit deduction · coach pay rules, earnings, monthly statements | Planned |
| 5 | Coaching records (NUSA stages) · assessments · milestones · drill library & assignments · practice logs · swing video upload (resumable) & signed playback | Planned |
| 6 | Student portal & parent portal completion · in-app notifications + email/WhatsApp outbox worker · reports & exports | Planned |
| 7 | PWA (service worker, offline public pages, install, push) · security review & penetration checklist · mobile testing · performance · production deployment & backups · data-retention clean-up job (archived students, withdrawn consents) | Planned |

## Phase 2 — delivered

**Database (migration `…1300_phase2_admin`)**
- Students: contact email/phone; archive date stamped automatically; coaches still cannot change contact or status fields.
- Staff-recorded consent: `consent_records` can now hold consent taken on paper, by phone or email (method, who gave it, who recorded it). Juniors need guardian consent, adults PDPA consent, before a record is created.
- New RPCs, each checking its permission inside the function: `staff_create_student`, `link_guardian`, `assign_student_coach`, `set_primary_coach_location`, `set_location_hours`, `set_programme_locations`, `location_summary`; `admin_overview` extended.
- Guards: overlapping opening hours refused; a coach cannot be removed from a location, nor a location switched off, while future lessons are booked there; one primary location per coach; one primary coach per student.
- System settings: only the value can change, it must keep its type and stay in range, and the editor is recorded. Opening-hour and closure changes are audited.

**App (Super Admin, and Manager where the permission is granted)**
- Overview: live figures (students, juniors, parents, coaches, facilities) and a per-location summary; setup checklist links to every new page.
- Locations: create/edit, switch on/off, weekly hours with breaks, closures, facilities (bays, putting green, simulator…), programmes offered here and coaches here.
- Programmes: create/edit, offer per location with an optional location price (else the base price).
- Coaches: list and profile, bio/specialties, locations (primary, add, remove), assigned students.
- Students: search (name/email), filters (status, adult/junior, location), paging; add a student with consent capture; edit; status (active, paused, archived); link a parent by email; assign coaches; consent history and withdrawal.
- Settings: grouped system settings with units and limits; currency and timezone locked.
- Phone: bottom bar shows four items plus a **More** sheet for the rest.

**Verification**
- `npm run test:db`: Phase 1 suite + new Phase 2 suite (50+ checks: permissions per role, consent rules, guards, audit, settings) — passing; `setup_all.sql` regenerated and loads in one transaction.
- `npm run test:e2e:phase2`: 36 browser checks — passing (every form saves to Supabase, refused actions show a clear message, manager blocked without permission, coach blocked from admin pages, parent sees the linked student, phone More menu).
- `npm run test:e2e` (Phase 1) re-run — passing. `npm run typecheck` and `npm run build` — passing.

**Known limits**
- Coaches are added through **Users & roles** (invite + grant Coach role); the Coaches page then manages their profile and locations.
- Packages and pricing per package arrive in Phase 4; booking, availability and capacity use in Phase 3.
- A parent must have signed up before staff can link them (by email).

## Phase 1 — delivered

**Database (12 migrations)**
- 47 tables, 29 enums, UUID keys, timestamps, checks, unique and foreign keys, indexes.
- RLS enabled on every table; helper functions in a private schema.
- Double-booking constraints (coach, facility, student), session and location capacity triggers.
- Append-only audit log on 27 sensitive tables; append-only credit ledger.
- Sign-up trigger (Student 18+ / Parent only), PDPA consent capture, junior registration with guardian consent.
- Role RPCs with escalation guards; Super Admin bootstrap; private storage buckets + policies.
- Reference data (roles, 31 permissions, default role permissions, settings, payment methods); development seed (sample locations, programmes, packages, drills).

**App**
- Next.js 16 (App Router, TypeScript, Tailwind v4), Supabase SSR auth with cookie sessions, `proxy.ts` route guard.
- Design system: buttons, forms, cards, badges, alerts, tables, stat cards, empty/loading/error states, confirm dialog, NUSA logo & Journey components.
- Auth: sign in, sign up (Student/Parent, PDPA), forgot/reset password, email confirm callbacks, sign out.
- Five portals with role guard, desktop sidebar, mobile bottom bar, portal switcher, offline banner.
- Super Admin: live overview + setup checklist, users & roles (invite, grant, revoke, suspend), permission matrix, audit log.
- Manager: overview, own permissions, users (view, or manage if granted), audit (if granted).
- Coach: today's lessons, next-7-days count, assigned students.
- Student: NUSA Journey rail, upcoming lessons, credits, drills, latest feedback, coaches.
- Parent: family list, register a junior with consent.
- Account: profile editing, consent history, withdraw optional consents.
- Web app manifest + icons (full PWA in Phase 7).

**Verification**
- `npm run test:db`: migrations + RLS/constraint suite on plain PostgreSQL — passing; same suite passing on real local Supabase (Postgres 17).
- `tests/e2e/phase1.e2e.cjs`: 20 browser checks against local Supabase — passing (sign-up rules, portal routing, cross-role blocking, invites, permission switch, audit, coach/parent isolation).
- `npm run typecheck` and `npm run build` — passing.

**Known limits (by design, until their phase)**
- Navigation shows only built modules; booking, packages, payments, coaching screens come in Phases 2–6.
- Privacy notice is a template — the academy must add its legal entity and data-protection contact before launch.
- Email sending uses Supabase's built-in mailer (low hourly limit); configure custom SMTP before launch (see DEPLOYMENT.md).
