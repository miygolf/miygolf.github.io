# H. Development Roadmap

Status as of **12 Dec 2026**. Each phase ends with: functional tests, fixes,
role-permission tests, database verification, documentation, roadmap update.

| Phase | Scope | Status |
|---|---|---|
| **1** | Project setup · design system · authentication · user roles · database architecture (all 47 tables) · RLS | ✅ **Complete** — see below |
| 2 | Admin dashboard (figures, system settings) · student management · coach management · location management (hours, closures, facilities, programmes & location pricing) | Next |
| 3 | Availability management · booking calendar (day/week) · manual booking + approval queue · automatic booking · `get_available_slots` · reschedule/cancel policy | Planned |
| 4 | Packages & purchases · payments (manual verification, receipts PDF) · refunds · attendance + credit deduction · coach pay rules, earnings, monthly statements | Planned |
| 5 | Coaching records (NUSA stages) · assessments · milestones · drill library & assignments · practice logs · swing video upload (resumable) & signed playback | Planned |
| 6 | Student portal & parent portal completion · in-app notifications + email/WhatsApp outbox worker · reports & exports | Planned |
| 7 | PWA (service worker, offline public pages, install, push) · security review & penetration checklist · mobile testing · performance · production deployment & backups | Planned |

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
