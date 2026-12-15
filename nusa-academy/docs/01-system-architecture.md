# A. System Architecture — NUSA Golf Academy Platform

> **The NUSA Journey:** Nurture → Understand → Strengthen → Achieve

## 1. Goals that drive the architecture

| Goal | Architectural answer |
|---|---|
| One academy, many locations, coaches, programmes | Single Postgres database, location is a first-class dimension on sessions, pricing and availability |
| Five role-based portals | One Next.js app, five route areas (`/admin`, `/manager`, `/coach`, `/student`, `/parent`) sharing one design system and feature modules |
| Data must be safe even if the UI has a bug | Row Level Security (RLS) on **every** table; the browser only ever holds the user's own JWT |
| No double bookings, ever | Postgres exclusion constraints (`btree_gist`) + transaction-safe booking functions with advisory locks |
| Grow without rebuilding | Modular feature folders, config tables instead of hard-coded rules (permissions, pay rules, settings, payment methods), outbox tables for email/WhatsApp/push and payment gateway webhooks |
| PDPA compliance | Consent records, guardian consent for juniors, private storage, audit trails, minimum-necessary access |

## 2. High-level diagram

```mermaid
flowchart LR
  subgraph Client["Browser / Installed PWA"]
    UI["Next.js React UI<br/>(Server + Client Components)"]
    SW["Service worker<br/>(public assets only)"]
  end

  subgraph Vercel["Vercel (Node runtime)"]
    PX["proxy.ts<br/>session refresh + route guard"]
    RSC["Server Components<br/>data reads with user JWT"]
    SA["Server Actions / Route Handlers<br/>validated writes (zod)"]
    ADM["Admin client (service role)<br/>server-only: invites, webhooks"]
  end

  subgraph Supabase
    AUTH["Supabase Auth"]
    PG[("PostgreSQL<br/>RLS · constraints · RPC")]
    ST["Storage<br/>private buckets"]
    EF["Edge Functions / cron<br/>reminders · outbox · gateway webhooks"]
  end

  UI --> PX --> RSC
  UI --> SA
  RSC -->|user JWT| PG
  SA -->|user JWT| PG
  SA --> ADM -->|service role| AUTH
  UI -->|signed URL upload/download| ST
  AUTH --> PG
  PG --> EF
  EF -->|email / WhatsApp / Web Push| Ext["External providers"]
  GW["Malaysian payment gateway<br/>(future)"] -->|signed webhook| EF
```

## 3. Layers

### 3.1 Presentation (Next.js App Router, TypeScript, Tailwind CSS)

```
src/
  app/
    (auth)/login, signup, forgot-password, reset-password   public pages
    auth/callback, auth/confirm, auth/signout              auth route handlers
    admin/      Super Admin portal
    manager/    Manager portal
    coach/      Coach portal
    student/    Student portal
    parent/     Parent / Guardian portal
    account/    profile, consents, security (any signed-in user)
  components/
    ui/         design system primitives (Button, Card, Table, Dialog …)
    shell/      AppShell, Sidebar, BottomNav, PortalSwitcher
    brand/      Logo, NUSA Journey badges
  features/     one folder per business module (users, locations, bookings …)
                each with queries.ts (reads), actions.ts (server actions), components
  lib/
    supabase/   client.ts (browser), server.ts (RSC/actions), admin.ts (server-only)
    auth/       session context, role → portal mapping, guards
    validation/ shared zod schemas
  types/        generated database types
proxy.ts        (Next 16 "middleware") refreshes the session cookie and guards routes
```

* **Reads** happen in Server Components using the signed-in user's JWT, so RLS decides
  what comes back. No API layer duplicates the rules.
* **Writes** go through Server Actions that validate input with zod and then either
  write directly (RLS checks it again) or call a Postgres function (RPC) when the
  write spans several tables and must be atomic (bookings, credit ledger, payments).
* The **service-role key** is used only in `lib/supabase/admin.ts`, which imports
  `server-only`, so a build fails if it is ever pulled into browser code. It is used
  for: inviting staff, payment-gateway webhooks, scheduled jobs.

### 3.2 Data (Supabase PostgreSQL)

* UUID primary keys everywhere, `created_at` / `updated_at` on every table,
  `updated_at` maintained by trigger.
* Enums for closed vocabularies (booking status, NUSA stage, drill category…);
  lookup tables for anything an admin should be able to extend (roles, permissions,
  payment methods, facilities, settings).
* Business rules that protect money and time live **in the database**:
  - exclusion constraints stop overlapping sessions for a coach or facility,
    and overlapping bookings for a student;
  - the credit ledger is append-only; balances are derived, never typed in;
  - audit triggers write `audit_logs` for every change to sensitive tables.
* Helper functions in a private schema (`app_private`) answer "who am I?"
  questions for RLS: `has_permission()`, `my_student_ids()`, `my_coach_id()`,
  `coach_student_ids()`. They are `SECURITY DEFINER`, `STABLE`, fixed `search_path`,
  and not exposed through the REST API.

### 3.3 Storage (Supabase Storage)

| Bucket | Public? | Contents | Access |
|---|---|---|---|
| `swing-videos` | No | `{student_id}/{video_id}.{ext}` | RLS on `storage.objects` mirrors `swing_videos` row access; delivered by short-lived signed URLs |
| `payment-receipts` | No | `{payment_id}/{file}` | payer + finance staff |
| `drill-media` | No | drill demonstration videos | any signed-in user (read), coaches/staff (write) |
| `avatars` | No | profile photos | signed-in users |

Video uploads use resumable (TUS) upload from the phone, 500 MB limit per file
(configurable), MP4/MOV/WebM only, with client-side size check before upload.

An academy that also uses an outside video app (CoachNow, Skillest…) sets its
name and link in Settings → Swing videos (`videos.app_name`, `videos.app_url`).
Coaches, students and parents then get a menu tab that opens the link in a new
browser tab; nothing is sent to that app. The database accepts only an
`https://` link (or nothing, which hides the tab). In-app video upload stays.

Each coach can also have their own profile link (`coaches.video_app_name`,
`coaches.video_app_url`, same https-only check), set by the coach in My account
or by staff on the coach's page. The tab then points to: for a coach, their own
link; for a student or parent, the link of each assigned coach (primary first),
using the academy link for a coach without one. One link opens directly; more
than one opens `/student/video-app` (or `/parent/video-app`), a list with one
button per coach.

### 3.4 Background work (built in Phase 6)

* `notification_outbox` rows are created by a trigger on `notifications`. The
  worker (`src/lib/notify`, server-only, service role) claims due rows, sends
  email (SMTP) or WhatsApp (Cloud API template) and records the result
  (retry with back-off, give up after 5 tries, skip when a channel is not set
  up). Providers can be swapped without touching business code.
* It runs right after the action that created the notification (`after()`),
  from the daily Vercel Cron call `/api/cron/daily` (protected by
  `CRON_SECRET`), and on demand from the Messages page.
* Daily jobs (`run_daily_jobs`): lesson reminders (confirmed lessons in the
  next 36 h), package-expiry warnings, mark expired packages, clean-up.
  Low-credit alerts are sent when a credit is used (Phase 4).
* Phone notifications (Web Push, Phase 7): the same outbox queues a `push` copy
  for people who switched it on for a device (My account → App & phone
  notifications). The worker signs with VAPID keys (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY`), encrypts the message (aes128gcm) and sends only to known
  push services (Google, Mozilla, Apple, Microsoft); a device the service reports
  as gone (404/410) is removed. A message carries only a title, a short text and
  an in-app link — never coaching notes or other private detail.
* Data clean-up (Phase 7, in the daily job): removes videos after video consent
  is withdrawn (`privacy.video_removal_days`), unfinished uploads, old notifications
  and audit logs (`data.audit_retention_months`), and anonymises archived students
  after `data.retention_months`. Files are deleted through the Storage API from
  the queue `app_private.storage_deletions`.
* Payment gateway (e.g. Billplz, toyyibPay, iPay88, Stripe MY, Curlec):
  checkout is created server-side, the gateway's signed webhook marks the
  payment verified. The browser is never trusted to say "paid".

## 4. Security model (summary — details in `04-roles-permissions.md`)

1. **Authentication**: Supabase Auth (email + password, magic link, password reset).
   Session stored in HTTP-only cookies via `@supabase/ssr`; refreshed by `proxy.ts`.
2. **Authorisation**, three layers:
   * Route layer: `proxy.ts` sends signed-out users to `/login`; each portal layout
     checks the user holds that portal's role.
   * Action layer: server actions re-check permission before writing.
   * **Database layer (authoritative)**: RLS on every table. Even a bug in the UI
     cannot leak another family's data.
3. **Least privilege**: coaches see only their students; parents only linked
   children; academy-wide finance needs `finance.view`.
4. **Privilege escalation guard**: only a Super Admin can grant the Super Admin or
   Manager role or change role permissions. Public sign-up can only create
   Student or Parent accounts — the trigger ignores any other role in metadata.
5. **Audit**: `audit_logs` (append-only) for users/roles, bookings, packages,
   credits, payments, refunds, pay rules, settings.
6. **Browser hardening** (Phase 7): Content-Security-Policy (only this site and the
   Supabase project), no framing, HSTS, `nosniff`, strict referrer, microphone and
   payment APIs off (camera and location only for this site). Full review: `09-security-review.md`.

### 4.1 PWA (Phase 7)

* `public/sw.js` caches only the offline page, icons, the manifest and the
  versioned `/_next/static` files. Pages with personal data are always fetched
  from the network and are **never cached**; when offline the app shows the
  offline page.
* Installable (manifest + icons); the Account page offers *Install* (Android /
  desktop) or explains *Add to Home Screen* (iPhone).
* Signing out removes this device's phone-notification subscription first, so a
  shared phone stops receiving the previous person's notifications.

## 5. PDPA (Personal Data Protection Act 2010, Malaysia)

| Principle | How the platform meets it |
|---|---|
| General / Consent | Explicit consent checkbox at sign-up, stored in `consent_records` with policy version and timestamp |
| Notice & Choice | Privacy notice page; separate optional consents for marketing and use of swing videos for coaching content |
| Disclosure | Data only shared within the academy's coaching relationship; RLS enforces it |
| Security | RLS, private buckets, signed URLs, HTTPS, audit logs, no private data in offline cache |
| Retention | `status = archived` for leavers; the daily clean-up (Phase 7) anonymises archived students after `data.retention_months` and removes swing videos after video consent is withdrawn; a Super Admin can erase an archived student at once (*Erase data*) |
| Data Integrity | Users can update their own profile; staff changes are audited |
| Access | Users can view their data in the portal; staff export on request with the CSV exports (Reports) |
| Juniors (<18) | Junior profiles are created and managed by a parent/guardian, who records guardian consent before bookings or videos are allowed |

## 6. Backup & recovery strategy

* Supabase daily backups (Pro plan: 7 days; enable Point-in-Time Recovery when
  revenue justifies it).
* Daily logical backup (Phase 7): GitHub Action `nusa-db-backup.yml` runs
  `scripts/backup-db.sh` (data of `public`, `app_private` and the login tables),
  encrypts it with a passphrase only the academy knows (GPG AES-256) and keeps it
  30 days as a workflow artifact. Restore: `scripts/restore-db.sh` (DEPLOYMENT.md §8).
* All schema changes are migrations in `supabase/migrations`, so the database can
  be rebuilt from Git at any time.
* Storage files (videos, receipts) are not in the database backup; Supabase keeps them, and they can be downloaded from the dashboard if a separate copy is wanted.

## 7. Environments

| Env | Supabase project | Vercel | Purpose |
|---|---|---|---|
| Local | `supabase start` (Docker) or plain Postgres for SQL tests | `npm run dev` | development, seed data |
| Preview | separate "nusa-staging" project | Vercel preview deployments per branch | testing with seed data |
| Production | "nusa-production" project | `main` branch | real academy data, **never seeded** |

## 8. Key technology choices

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16 App Router | Server Components keep data access server-side; Vercel-native |
| Auth/session | `@supabase/ssr` cookies | works with RSC, server actions and proxy |
| Styling | Tailwind CSS v4 with design tokens in CSS | one source of truth for the black/white/silver system |
| Fonts | Geist Sans / Geist Mono (self-hosted via npm) | modern sports-tech feel, no runtime font fetch |
| Icons | lucide-react | consistent stroke icons |
| Validation | zod | same schema for forms and server actions |
| Charts (Phase 2) | Recharts | lightweight, accessible SVG charts |
| Dates | native `Intl` + `Asia/Kuala_Lumpur` | all times stored as `timestamptz`, shown in academy time zone |
