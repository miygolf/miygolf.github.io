# C. Database Schema

The schema is defined **only** by the migrations in `supabase/migrations/` (run in
filename order). This page is the readable summary. Every table has a UUID primary
key (except pure link tables, which use a composite key), `created_at`, and — where
rows change — `updated_at` kept current by trigger. Row Level Security is enabled on
**every** table (`10_access_control.sql` proves it).

| Migration | Contents |
|---|---|
| `…0100_foundation` | `btree_gist`, private `app_private` schema, all enums, `set_updated_at()` |
| `…0200_identity_access` | profiles, roles, permissions, role_permissions, user_roles, consent_records, audit_logs, system_settings + reference data |
| `…0300_people_locations` | locations, hours, closures, facilities, coaches, coach_locations, coach_availability, coach_time_off, students, parents, parent_students, student_coaches |
| `…0400_programmes_packages` | programmes, programme_locations, packages, package_programmes, package_locations, package_purchases, credit_ledger, `package_balances` view |
| `…0500_booking` | lesson_sessions, bookings, booking_attendance + double-booking constraints and triggers |
| `…0600_payments` | payment_methods, payments, refunds, receipt sequence, `purchase_balances` view |
| `…0700_coaching` | coaching_notes, coaching_private_notes, assessments, student_milestones, drills, student_drills, practice_logs, swing_videos |
| `…0800_remuneration_notifications` | coach_pay_rules, coach_statements, coach_earnings, notifications, notification_outbox, push_subscriptions |
| `…0900_access_helpers` | RLS helper functions |
| `…1000_rls_policies` | grants, RLS policies for all tables, guard triggers |
| `…1100_auth_rpc_audit` | sign-up trigger, `get_my_access`, role RPCs, `register_junior`, bootstrap, audit triggers |
| `…1200_storage` | private buckets and storage policies |
| `…1300_phase2_admin` | student contact fields, staff-recorded consent, admin RPCs, hours/location/coach guards, settings guard, extra audit triggers |
| `…1400_phase3_booking` | availability, slots and booking RPCs, booking guards |
| `…1500_phase4_finance` | packages, payments, refunds, attendance, credits and coach pay RPCs; write lock on money tables |
| `…1600_phase5_coaching` | `students.nusa_stage`, coaching RPCs, write lock on coaching tables, video upload tickets and storage rules, audit triggers |
| `…1700_phase6_notifications_reports` | delivery preferences on `profiles`, outbox trigger and worker functions, daily jobs, `announcements`, reports overview |
| `…1800_phase7_pwa_retention` | phone-notification devices and push delivery, file-removal queue, `students.anonymised_at` + erasure, daily data clean-up, `retention_overview`, an index on every foreign key |

## 1. Identity & access

| Table | Purpose | Key rules |
|---|---|---|
| `profiles` | One per `auth.users` row | email/phone format checks; owners may edit only name, phone, avatar, language (column grants); status changes only via `set_profile_status` |
| `roles` | super_admin, manager, coach, student, parent (+ future custom) | read-only to app users |
| `permissions` | 31 permission keys (`module.action`) | catalogue |
| `role_permissions` | which role holds which permission | changed only by `set_role_permission` (Super Admin) |
| `user_roles` | which user holds which role (a person may hold several) | changed only by `grant_role` / `revoke_role` |
| `consent_records` | PDPA consents incl. guardian consent per junior | append-only except `withdrawn_at` |
| `audit_logs` | before/after JSON of every change to sensitive tables | append-only, readable with `audit.view` |
| `system_settings` | key/value configuration (booking windows, credit policy…) | `is_public` settings readable by all signed-in users |
| `guided_tours_seen` | which home-page guide (student, parent, coach, manager, admin) each person has finished or skipped, so it opens on its own only once | each person reads and inserts only their own rows; no update or delete; the "?" button replays the guide without a new row |

## 2. People

| Table | Purpose | Key rules |
|---|---|---|
| `students` | Every golfer. `profile_id` is NULL for juniors without their own login | owners/guardians cannot change status/links; coaches may only edit golf fields (guard trigger) |
| `parents` | Guardian accounts | |
| `parent_students` | guardian ↔ junior link, `can_book` | only staff link EXISTING students (prevents claiming someone else's child); parents create new juniors via `register_junior` |
| `student_coaches` | assigned coaches, one primary | unique primary per student |
| `coaches` | Coach record (public display name, bio, photo, specialties) | coach may edit own bio but not active/auto-booking flags |

## 3. Locations & availability

| Table | Purpose | Key rules |
|---|---|---|
| `locations` | Coaching venues | `max_concurrent_sessions` = location lesson capacity; `auto_booking_enabled` |
| `location_operating_hours` | weekly opening hours (several ranges per day allowed) | `closes_at > opens_at` |
| `location_closures` | holidays / maintenance dates | |
| `location_facilities` | bays, greens, simulators | `is_bookable` = exclusive resource |
| `coach_locations` | where each coach works | availability rows must reference an existing coach-location pair (composite FK) |
| `coach_availability` | weekly recurring availability per location | effective date range |
| `coach_time_off` | leave/tournaments as a `tstzrange` | GiST index |

## 4. Programmes & packages

| Table | Purpose |
|---|---|
| `programmes` | private, semi-private, group, junior, performance, playing lesson, assessment; duration, max participants, base price, NUSA stage focus, `auto_booking_enabled` |
| `programme_locations` | which programmes run where, with optional location price |
| `packages` | price (MYR), credits, validity days, transfer rules, audience, active |
| `package_programmes`, `package_locations` | eligibility (no rows = everywhere) |
| `package_purchases` | a student's package: price/credits **snapshot**, start/expiry, status |
| `credit_ledger` | **append-only** credit movements: purchase, lesson_deduction, lesson_reversal, adjustment, extension, refund, expiry, transfer. Sign enforced per type; adjustments/refunds/transfers need a reason; one deduction per booking (unique index) |
| `package_balances` (view) | credits used / expired / adjusted / remaining, derived from the ledger |

## 5. Booking

| Table | Purpose | Protection |
|---|---|---|
| `lesson_sessions` | the calendar slot: coach, location, facility, programme, time, capacity | `EXCLUDE (coach_id =, during &&)` and `EXCLUDE (facility_id =, during &&)` for non-cancelled sessions; trigger checks coach works at the location, facility belongs to it, and location concurrency (under a row lock) |
| `bookings` | one student's place (or request) | `EXCLUDE (student_id =, during &&)` for confirmed/completed; trigger copies time/coach/location from the session and enforces session capacity under a row lock; one live booking per student per session |
| `booking_attendance` | present / late / absent / excused, credit-deducted flag | one per booking |

## 6. Payments

| Table | Purpose | Protection |
|---|---|---|
| `payment_methods` | cash, bank transfer/DuitNow, online, other (configurable) | |
| `payments` | MYR amount, method, reference, uploaded receipt path, gateway fields | a payer can only insert `status = submitted` with no verification fields; receipt number issued only on verification; `unique (gateway, gateway_transaction_id)` makes webhooks idempotent |
| `refunds` | partial/full refunds, credits reversed | trigger stops refunds exceeding the payment |
| `purchase_balances` (view) | paid / refunded / outstanding per purchase | |

## 7. Coaching & practice

| Table | Purpose |
|---|---|
| `coaching_notes` | per-lesson record: NUSA stage, objectives, observations, technical feedback, practice recommendations, progress summary/rating; visible to student only after `published_at` |
| `coaching_private_notes` | coach-only notes (separate table so RLS can hide them completely) |
| `assessments` | NUSA-stage assessments with flexible `scores` JSON; shared when `shared_at` set |
| `student_milestones` | goals and achievements per stage |
| `drills` | library (9 categories, difficulty, reps, duration, video) — academy-wide or coach-personal |
| `student_drills` | personalised assignment; written only through RPCs (assign, edit, cancel, practice, review) |
| `practice_logs` | each practice session a student logs |
| `swing_videos` | file metadata + coach feedback; size/mime checked; `is_shared`; status `uploading` → `ready` (only the uploader sees an unfinished upload) |

`students.nusa_stage` (with `stage_changed_at`) is the student's current NUSA stage; only their coach or coaching staff change it.

## 8. Remuneration & notifications

| Table | Purpose |
|---|---|
| `coach_pay_rules` | per lesson, hourly, percentage, group per session, group per student, custom — by coach / programme / location / dates; **no rate is hard-coded** |
| `coach_earnings` | one line per session (or per booking), with the rule and a human-readable calculation; unique to prevent double counting |
| `coach_statements` | monthly statement per coach (draft → approved → paid) |
| `notifications` | in-app notifications (recipient may only mark read/delete) |
| `notification_outbox` | email / WhatsApp / push delivery queue — service role only |
| `push_subscriptions` | Web Push endpoints per device |
| `announcements` | academy announcements: title, message, audience, optional location, how many people got it — read by *Send notifications* staff, written only by `send_announcement`, audited |

## Transaction-safe operations

Writes that span several rows run inside a single Postgres function (RPC), so they
either fully succeed or fully roll back:

* Phase 1 (built): `grant_role`, `revoke_role`, `set_role_permission`, `set_profile_status`, `register_junior`, `give_pdpa_consent`.
* Phase 2 (built): `staff_create_student` (student + consent records together), `link_guardian`, `assign_student_coach`, `set_primary_coach_location`, `set_location_hours` (replace a week at once), `set_programme_locations`, `location_summary`, `admin_overview`.
* Phase 3 (built): `get_available_slots`, `booking_mode`, `book_lesson` (instant or request), `staff_book`, `approve_booking`, `reject_booking`, `cancel_booking`, `reschedule_booking`, `set_coach_availability`; guards on overlapping availability and on time off over booked lessons.
* Phase 4 (built): `set_package_scope`, `purchase_package`, `sell_package`, `cancel_purchase`, `run_package_expiry`, `submit_payment`, `verify_payment` (receipt number, starts the package), `reject_payment`, `record_refund`, `adjust_credits`, `extend_package`, `student_credits`, `mark_attendance` (credit per policy, earnings), `calculate_coach_earnings`, `generate_coach_statement`, `adjust_earning`, `approve_coach_statement`, `mark_statement_paid`. Money tables (purchases, payments, refunds, attendance, earnings, statements) accept writes only through these functions.

* Phase 5 (built): `set_student_stage`, `save_coaching_note` (with coach-only notes, share once), `delete_coaching_note`, `save_assessment` (scores 1–10, shared handicap updates the student), `delete_assessment`, `save_milestone`, `set_milestone_achieved`, `delete_milestone`, `save_drill`, `assign_drill`, `update_drill_assignment`, `cancel_drill_assignment`, `review_drill`, `log_practice`, `delete_practice_log`, `give_video_consent`, `video_consent_status`, `start_video_upload` (upload ticket: the only path storage accepts), `finish_video_upload` (checks the file arrived), `save_video_feedback`, `delete_swing_video`. Coaching tables accept writes only through these functions.

* Phase 6 (built): a trigger on `notifications` queues email / WhatsApp copies in `notification_outbox` (academy switches `notifications.email_enabled` / `whatsapp_enabled` and each person's `profiles.notify_email` / `notify_whatsapp`; never for suspended people or in-app-only messages). Server-only (service role): `claim_outbox` (leases due rows for 10 minutes, skips opted-out or 3-day-old ones), `finish_outbox` (sent / retried with back-off / failed after 5 tries / skipped), `run_daily_jobs` (expire packages, lesson reminders within `notifications.reminder_hours`, package-expiry warnings — each sent once, remembered in `app_private.reminders_sent` — and clean-up of old read notifications). Staff (*Send notifications*): `send_announcement`, `outbox_overview`, `retry_outbox`, `staff_run_daily_jobs`. Reports (*Generate reports*): `report_overview` (money figures only with *View finance* or *View payments*).

* Phase 7 (built): `save_push_subscription` / `delete_push_subscription` (own devices only; https push services; at most 10 devices; a phone that changes hands moves to the new person), the outbox also queues `push` copies (`claim_outbox` returns the recipient). Server-only: `claim_storage_deletions`, `finish_storage_deletion` (files queued in `app_private.storage_deletions` when a video row is removed). `anonymise_student` (*Manage users*; archived students without upcoming lessons: keeps bookings, packages and payments as "Former student", removes coaching records, videos, links and the login when it is not used for anything else, and clears the person's data from audit logs). The daily job adds `retention_jobs` (video removal after consent withdrawal, unfinished uploads, old notifications and audit logs, anonymising archived students after `data.retention_months`). `retention_overview` (*Manage settings*) shows what the next run would do.

## Testing the schema

```bash
npm run test:db        # plain PostgreSQL 15+: all migrations + Phase 1 and Phase 2 suites + seed + setup_all check
```
The same suite also passes against the real local Supabase stack (`supabase start`).
