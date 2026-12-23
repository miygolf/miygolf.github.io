# H. Development Roadmap

Status as of **12 Dec 2026**. Each phase ends with: functional tests, fixes,
role-permission tests, database verification, documentation, roadmap update.

| Phase | Scope | Status |
|---|---|---|
| **1** | Project setup · design system · authentication · user roles · database architecture (all 47 tables) · RLS | ✅ **Complete** — see below |
| **2** | Admin dashboard (figures, system settings) · student management · coach management · location management (hours, closures, facilities, programmes & location pricing) | ✅ **Complete** — see below |
| **3** | Availability management · booking calendar (day/week) · manual booking + approval queue · automatic booking · `get_available_slots` · reschedule/cancel policy | ✅ **Complete** — see below |
| **4** | Packages & purchases · payments (manual verification, receipts PDF) · refunds · attendance + credit deduction · coach pay rules, earnings, monthly statements | ✅ **Complete** — see below |
| **5** | Coaching records (NUSA stages) · assessments · milestones · drill library & assignments · practice logs · swing video upload (resumable) & signed playback | ✅ **Complete** — see below |
| **6** | Student portal & parent portal completion · in-app notifications + email/WhatsApp outbox worker · reports & exports | ✅ **Complete** — see below |
| **7** | PWA (service worker, offline page, install, phone notifications) · security review & penetration checklist · mobile testing · performance · production deployment & backups · data-retention clean-up (archived students, withdrawn consents) | ✅ **Complete** — see below |
| **Website** | Public website for NUSA: home, lessons & prices, coaches, locations, live free times, booking hand-off through sign-up · staff *Website* page · search engines | ✅ **Complete** (23 Dec 2026): migration `20261223000100`, `supabase/tests/99f_public_website.sql`, `tests/e2e/website.e2e.cjs`; see DEPLOYMENT.md step 13 |
| Later | Online payment gateway (FPX / cards) · WhatsApp go-live once Meta approves the template · own domain · optional storage-file backup | Not started — ask when needed |

## Phase 7 — delivered

**Database (migration `…1800_phase7_pwa_retention`)**
- Phone-notification devices: `save_push_subscription` / `delete_push_subscription` (own devices only, https push services only, at most 10 per person; a phone that changes hands moves to the person signed in). The outbox now also queues a `push` copy for people with a device; `notifications.push_enabled` switches it off for everyone.
- File removal queue `app_private.storage_deletions`: removing a swing video row queues its file; the server deletes it through the Storage API (`claim_storage_deletions` / `finish_storage_deletion`, server-only).
- PDPA erasure `anonymise_student` (*Manage users*, archived students without upcoming lessons): bookings, packages and payments stay as "Former student"; coaching records, videos, family/coach links, the login (when not used for anything else) and the person's details in audit logs are removed. `students.anonymised_at` records when.
- Daily clean-up `retention_jobs` (added to the daily job): videos `privacy.video_removal_days` (30) after video consent is withdrawn, uploads never finished after 2 days, archived students after `data.retention_months` (24, at most 200 a run), audit logs after `data.audit_retention_months` (36), notifications after a year. `retention_overview` (*Manage settings*) shows what the next run will do.
- An index on every foreign key (about 50 added) for speed as data grows.

**Server & app**
- Service worker `public/sw.js`: caches only the offline page, icons, manifest and versioned static files; private pages always come from the network; offline shows the offline page. Shows push notifications and opens the linked page on tap. Registered in production only.
- Web Push sender (`src/lib/notify/push.ts`): VAPID signing, encrypted payload (title, short text, in-app link only), known push services only, gone devices removed. `/api/push/subscription` (same-origin, signed-in only).
- **My account → App & phone notifications**: *Install app* (Android/desktop) or *Add to Home Screen* steps (iPhone); turn phone notifications on/off for this device; *Send a test*. Signing out removes this device first.
- Messages → Delivery set-up shows *Phone notifications* (keys set, devices) and a *Phone* row in the delivery counts.
- Students → archived student → **Erase data** (Super Admin; managers do not see it). Settings → **Data clean-up (PDPA)** card with the next run's counts; new settings for video removal days and audit-log months.
- Users → invited person → **Resend invite** (a new invitation, or a "set your password" link).
- Security headers on every page: Content-Security-Policy, no framing, HSTS, `nosniff`, referrer and permissions policies, COOP.
- Encrypted nightly database backup (GitHub Action), `scripts/backup-db.sh` / `restore-db.sh`.

**Verification**
- `npm run test:db`: Phase 1–6 suites + new Phase 7 suite (push device rules and takeover, push queue and skip, file-removal queue server-only, erasure rules and results, retention job results, permission checks) and a **whole-schema security and performance audit** (RLS on every table, invoker views, pinned `search_path`, nothing callable or readable by signed-out visitors, private tables unreachable, worker functions server-only, no public bucket, every foreign key indexed, `auth.uid()` wrapped in policies) — passing; `setup_all.sql` regenerated (48 tables).
- `npm run test:e2e:phase7` against the **production build**: 47 checks — security headers; every page of every portal on a Pixel 7 (loads, no error screen, no sideways scrolling, no CSP errors); speed (median ~0.7 s, slowest under 1 s, login JavaScript ~254 KB); service worker installed and caching no private page, offline page; push shown on the phone and opening the right page; push API rules; real delivery through a local mock push service (VAPID signature, encrypted payload decrypted by the test, 410 removes the device, a foreign host is never called); resend invite; erasure (database, login and storage file); clean-up card; daily job; permission blocks.
- Phase 1–6 browser suites re-run against the production build — passing. `npm run typecheck`, `npm run build`, `npm audit` (0 vulnerabilities) — passing.
- Backup → encrypt → decrypt → restore round trip on the local Supabase database (after a reset to different data): every table's row count and the data itself match, and a restored account signs in.
- Security review and manual penetration checklist: `docs/09-security-review.md`.

**Known limits**
- iPhone: phone notifications need iOS 16.4+ and the app added to the Home Screen.
- Pages need a connection; offline shows a friendly page (private data is deliberately not stored on the phone).
- The nightly backup holds the database, not the files in Storage.

## Phase 6 — delivered

**Database (migration `…1700_phase6_notifications_reports`)**
- Delivery preferences: `profiles.notify_email` (on) and `notify_whatsapp` (off), changed by the person only. Academy switches `notifications.email_enabled`, `notifications.whatsapp_enabled` and `notifications.reminder_hours` (Settings → Notifications).
- Every new notification queues an email and/or WhatsApp copy in `notification_outbox` when the academy and the person allow it (not for suspended accounts or in-app-only messages).
- Worker functions for the server only (service role — the browser gets *permission denied*): `claim_outbox` leases due messages for 10 minutes (no double sending; a crashed worker's rows come back), skips people who opted out since, and drops messages older than 3 days; `finish_outbox` records sent / retry with back-off (5, 10, 20, 40 min) / failed after 5 tries / skipped.
- Daily jobs `run_daily_jobs`: expire finished packages, remind families of confirmed lessons in the next 36 hours, warn about packages expiring within `packages.expiry_warning_days` that still have credits; each reminder only once (`app_private.reminders_sent`, not reachable from the app); removes read notifications older than 180 days and old delivery rows.
- Announcements: `send_announcement` (*Send notifications*; everyone / students / parents / coaches / staff, optional location, in-app link only, optional email/WhatsApp) with the `announcements` log (audited). Delivery status `outbox_overview`, `retry_outbox`, `staff_run_daily_jobs`.
- Reports: `report_overview` (*Generate reports*; a period up to a year, optional location): lessons by status, attendance, by coach / programme / location, weekly lessons, students and NUSA stages, packages and credits; money (received, refunds, waiting, by method, coach pay, weekly) only for *View finance* / *View payments*.

**Server**
- Email by SMTP (any provider — Gmail with an App Password works) and WhatsApp Cloud API (approved template `nusa_update` with 3 variables), both server-only (`src/lib/notify`). Messages are sent right after the action that created them (`after()`), by the daily job, or with *Send waiting messages now*. A channel without settings marks its messages *skipped* (no endless retries); errors are stored without secrets.
- `/api/cron/daily` (Vercel Cron, 20:00 Malaysia time, `vercel.json`): needs `Authorization: Bearer CRON_SECRET`; runs the daily jobs, then delivery.

**App**
- Bell with unread count in every portal (phone top bar and desktop sidebar), refreshed every minute while the tab is open; **Notifications** page (open → marks read and goes to the page, mark all read, remove, unread filter). Nothing is cached on the device.
- **My account → Notifications**: email / WhatsApp choices (WhatsApp needs a mobile number).
- Super Admin / Manager **Messages** (*Send notifications*): new announcement, sent announcements, delivery set-up check (server key, daily job, email, WhatsApp), test email, run daily reminders now, last-30-days counts, problems with Retry.
- Super Admin / Manager **Reports** (*Generate reports*): period presets, location filter, figures, weekly charts (hover / keyboard tooltips), tables by coach / programme / location, stages, packages, money; **CSV exports** (lessons & attendance, students, packages sold, payments, coach pay) that run with the person's own access (RLS) and their permission, cells protected against spreadsheet formulas.
- Student and Parent: **Golf profile(s)** (name, experience, handicap, home range, goals, how I learn, health notes, emergency contact; date of birth, stage and links stay with the academy); confirmed lessons have **Add to my calendar** (.ics with a 2-hour alert, only for people who can see the lesson).

**Verification**
- `npm run test:db`: Phase 1–5 suites + new Phase 6 suite (preferences, queue rules, worker functions service-only, leasing, back-off and give-up, opt-out skip, retry, daily jobs once only, announcements by audience and location, in-app only, report figures add up, money hidden without finance access) — passing; `setup_all.sql` regenerated (48 tables).
- `npm run test:e2e:phase6`: 54 browser checks with local mock email and WhatsApp servers — passing.
- Phase 1–5 browser suites re-run — passing. `npm run typecheck` and `npm run build` — passing.

**Known limits**
- Vercel Hobby runs the cron once a day; messages are normally sent straight away, and the daily run (or *Send waiting messages now*) picks up any left.
- WhatsApp needs a Meta WhatsApp Business number and an approved template; until then keep it switched off.
- Web Push (phone notifications while the app is closed) comes with the PWA work in Phase 7.

## Phase 5 — delivered

**Database (migration `…1600_phase5_coaching`)**
- Coaching tables (notes, coach-only notes, assessments, milestones, drills, assignments, practice logs, swing videos) are now written **only** through functions that check permissions inside. A coach may record only for students they teach (assigned, or with a lesson); staff need *Manage coaching records*. Managers keep *View all coaching records*, which no longer shows coach-only notes.
- NUSA stage: `students.nusa_stage` set with `set_student_stage`; moving up notifies the family.
- Lesson notes: `save_coaching_note` (one note per lesson, date in the last year, sharing needs some feedback, a shared note stays shared, first share notifies the family; coach-only notes kept in their own table), `delete_coaching_note` (drafts only, unless coaching staff).
- Assessments: `save_assessment` (type, up to 20 scored areas 1–10, strengths / to improve / goals / summary, handicap −10 to 54 — sharing the latest one updates the student's handicap), `delete_assessment` (not once shared).
- Milestones: `save_milestone`, `set_milestone_achieved` (notifies), `delete_milestone` (a reached milestone stays on the record).
- Drill library: `save_drill` (https links only; only *Manage drill library* puts a drill in the academy library — a coach's own drills stay personal). Assignments: `assign_drill` (active drill and student, no duplicate open assignment, due date within a year, notifies), `update_drill_assignment`, `cancel_drill_assignment`, `review_drill` (closes it and notifies). Practice: `log_practice` (student or guardian; last 60 days; repetitions or minutes; can mark done, which notifies the coach), `delete_practice_log` (own entries).
- Video consent: `give_video_consent` (adult student or guardian in the app; staff record paper / email / verbal consent with who gave it), `video_consent_status`.
- Swing videos: `start_video_upload` gives an upload ticket (consent, MP4 / MOV / WEBM, size up to `videos.max_upload_mb`, at most 5 unfinished uploads); storage accepts a file **only** at that ticket's path from the same person; `finish_video_upload` checks the file arrived, marks it ready and notifies; `save_video_feedback`; `delete_swing_video` (the app deletes the file first — storage allows it for the same people). Playback only through short-lived signed links, which storage signs only for videos the person may see; coach-only videos are never signed for the family.
- Every change audited.

**App**
- Coach: **Students** (my students, drills waiting for review) and a student page with the NUSA stage and tabs **Lesson notes**, **Assessments**, **Milestones**, **Drills**, **Videos**; **Drill library** (academy drills + my own). Attendance has a **Lesson notes** link after marking present / late.
- Super Admin / Manager: student **Coaching record** (view with *View all coaching records*, edit with *Manage coaching records*; staff choose the coach), staff record video consent, **Drill library** (*Manage drill library*).
- Student and Parent: **Progress** (journey rail, milestones, shared notes and assessments, swing videos with coach feedback, consent, own uploads) and **Practice** (drills, how-to, log practice, mark done, coach reviews). Parents switch between juniors. Home pages show the stage.
- Video upload: resumable (6 MB chunks straight to private storage, resumes after a dropped connection, fresh sign-in token on each request), progress bar, cancel; the duration is read on the phone.

**Verification**
- `npm run test:db`: Phase 1–4 suites + new Phase 5 suite (stage, notes, assessments, milestones, drills, assignments and practice, consent, upload tickets and storage rules, write lock, audit) — passing; `setup_all.sql` regenerated.
- `npm run test:e2e:phase5`: 59 browser checks — passing (coach sets the stage; lesson notes from the attendance link with coach-only notes, draft hidden from the student, empty share refused; assessment with scores updates the handicap; milestone reached; coach and library drills, https rule; assign, duplicate refused; student logs practice on a phone and marks done; coach reviews; student sees only shared records; consent required then given; a 9 MB video uploaded in resumable chunks, signed playback, not reachable without a link; coach feedback; coach-only video not signed for the student; upload without a ticket refused; another coach blocked; manager view only; parent sees only their junior and gives consent; student deletes their video and file).
- Phase 1–4 browser suites re-run — passing. `npm run typecheck` and `npm run build` — passing.

**Known limits**
- Supabase Free plan accepts files up to **50 MB** each: set *Settings → videos.max_upload_mb* to 50 there (Pro plan allows larger).
- Drill demo videos are links (https), not uploads.
- Notifications are in-app records; the bell and email/WhatsApp arrive in Phase 6 (now delivered).

## Phase 4 — delivered

**Database (migration `…1500_phase4_finance`)**
- Money tables are now written **only** through functions that check permissions inside: payers and staff can no longer insert or edit purchases, payments, refunds, attendance or earnings directly.
- Packages: `set_package_scope` (programmes and locations a package covers). `purchase_package` (student or guardian; one unpaid purchase at a time) and `sell_package` (staff; a different price needs a reason the student sees; can start before payment). A free package starts at once. `cancel_purchase` only while nothing is paid.
- Payments: `submit_payment` (payer: bank transfer / DuitNow with a reference and a receipt photo or PDF in private storage; staff: cash or card at the counter, optionally verified at once). Never more than what is left to pay (payments waiting for checking count too). `verify_payment` issues receipt number `NUSA-YYYY-####` and starts the package once fully paid; `reject_payment` needs a reason. Online gateway methods stay off until a gateway is added.
- Refunds: `record_refund` (Manage refunds) — part or full, optionally removing credits; the payment shows refunded / part refunded and the package closes when nothing is left.
- Credits: the append-only ledger now allows corrections (deduction ↔ reversal) while a trigger keeps every booking at 0 or 1 credit used and a package never below zero; `adjust_credits` (needs a reason), `extend_package` (also revives an expired package with its expired credits), `run_package_expiry` and lazy expiry (credits still reserved by booked lessons before the last day are kept), `student_credits`.
- Attendance: `mark_attendance` (attendance.manage or the lesson's own coach; from 15 minutes before the start). Present / late use one credit; no-show uses one when `credits.deduct_on_no_show` is on; excused never does. Changing the mark gives the credit back or takes it. With no package the lesson price becomes payable. Late cancellations are charged when `credits.deduct_on_late_cancel` is on. Low-credit notice below `credits.low_threshold`. Marks lock once the coach's pay for that lesson is approved.
- Coach pay: rules (fixed per lesson, hourly, percentage of the lesson value, group per session, group per student, custom set by hand) by coach / programme / location / dates with priority; `calculate_coach_earnings`, `generate_coach_statement`, `adjust_earning` (reason), `approve_coach_statement`, `mark_statement_paid`. Lessons without a matching rule get a RM 0 line that says so.
- Notifications to the family (package ready, payment verified / not accepted, refund, low credits) and to the coach (statement approved / paid); every change audited.

**App**
- Super Admin / Manager: **Payments** (queue to check, all payments, payment detail with the uploaded receipt through a 5-minute signed link, verify / not accept, refund), **Payment methods** (bank details shown to payers), **Packages** (catalogue, scope, run expiry), student **Packages & payments** (sell, record a counter payment, adjust credits, extend, cancel sale, history), **Attendance** (last 7 days or any day, by coach), **Coach pay** (month view, build statement, pay rules, statement with adjust / recalculate / approve / paid).
- Coach: **Attendance** (four big buttons per student, made for the phone at the range), **Earnings** (month lines and statements).
- Student and Parent: **Packages** (credits left, last day, credit history, what is left to pay, receipts), **Buy a package**, **Pay** (method instructions, amount, date, reference, receipt upload straight to private storage).
- PDF documents: official receipt (`/receipts/<payment>`) and pay statement (`/statements/<statement>`), generated on the server, visible only to whoever may read the record, never cached.

**Verification**
- `npm run test:db`: Phase 1–3 suites + new Phase 4 suite (scope, purchases, payments, attendance and credits, late cancel, adjust / extend / expiry, refunds, coach pay, audit) — passing; `setup_all.sql` regenerated (loads in one transaction).
- `npm run test:e2e:phase4`: 58 browser checks — passing (manager creates a package and bank details; student buys and pays on a phone with a receipt upload; manager verifies with the signed receipt link; receipt PDF for the payer and 404 for another family; staff sale with a reasoned price, part and full cash payments, overpayment refused; pay rule; coach marks attendance on a phone, credit used / returned; refund removes a credit; statement built, approved, paid, PDF for the coach and 404 for a student; permission blocks).
- Phase 1, 2 and 3 browser suites re-run — passing. `npm run typecheck` and `npm run build` — passing.

**Known limits**
- Online payment (FPX / card) needs a payment gateway — planned with the go-live work; the method stays switched off.
- Package transfers between students are not built yet: the package only records the transfer rules; staff can refund and sell a new package instead.
- Notifications are in-app records; the bell and email/WhatsApp arrive in Phase 6 (now delivered).

## Phase 3 — delivered

**Database (migration `…1400_phase3_booking`)**
- `get_available_slots(coach, location, programme, from, to)`: free start times from the coach's weekly availability, on the academy's slot grid, inside the location's opening hours, minus closures, time off, the coach's existing lessons and full locations, and only between the minimum notice and the booking horizon. Group lessons with a free place are offered to join (with places left). Shows free times only, never who booked.
- `book_lesson`: confirmed at once when automatic booking is on for the academy, coach, location **and** programme (`booking_mode`), otherwise a request for approval. Checks who may book (the student, or a guardian allowed to book), age group, active student, every slot rule above, double booking of coach and student, and capacity, all in one transaction under a per-coach lock (the Phase 1 constraints remain the final guard).
- `staff_book` (bookings.manage): confirmed at once, may use a custom length and times outside the coach's published hours; opening hours, closures, time off, capacity and double booking still apply.
- `approve_booking` / `reject_booking` (bookings.approve, bookings.manage, or the lesson's own coach with bookings.approve_own); declining needs a reason the student sees.
- `cancel_booking`: student side until the lesson starts (inside the cancellation window it is marked a **late cancellation**); coaches and staff with a reason; an empty session is cancelled, a group lesson stays on while others are booked.
- `reschedule_booking`: student side until the reschedule window; the new time follows the same rules (instant, or a request that replaces the old lesson only when approved, one pending move at a time); staff moves are confirmed at once. A failed move changes nothing.
- `set_coach_availability` (weekly pattern per location, replaced atomically); overlapping windows refused, also across locations; time off refused over booked lessons. Availability and time off are audited.
- Package credits are **reserved** (a booking is linked to a package with unreserved credits, otherwise the location/base price is stored); deduction happens at attendance in Phase 4.
- In-app notifications for requests, confirmations, declines, moves and cancellations (coach, student and guardians); nobody is notified about their own action.

**App**
- Super Admin / Manager: **Schedule** (day and week, filter by location and coach, move or cancel a lesson, requests inline), **Booking requests** queue, **New booking** (student → location → coach → programme → date/time), coach **Availability & time off** from the coach profile.
- Coach: **Bookings** (approve/decline requests, upcoming lessons with cancel), **Availability** (weekly hours per location, time off).
- Student and Parent: **Book** (who → where → which lesson → coach with “Instant” or “On request” → week of free times → confirm with a note), **My bookings** (status, change time, cancel/withdraw with the late-cancellation warning, history with decline reasons).
- Clear messages for every refusal (too soon, closed, coach away, just taken, already busy…).
- Fix (all forms): drop-downs keep what was chosen after a refused save.

**Verification**
- `npm run test:db`: Phase 1, 2 and new Phase 3 suite (70+ checks: every slot rule, instant vs request, group joining, capacity, approvals, cancellation and reschedule policy, credit reservation, visibility per role, notifications, audit) — passing; `setup_all.sql` regenerated.
- `npm run test:e2e:phase3`: 37 browser checks — passing (availability by coach and by manager, time off, instant booking on a phone, request → approve, guardian request → decline with reason, reschedule, cancel, staff booking with refusal and kept choices, week view, staff cancel, permission blocks).
- Phase 1 and Phase 2 browser suites re-run — passing. `npm run typecheck` and `npm run build` — passing.

**Known limits**
- Facilities (bays, simulator) are not assigned to lessons yet; location capacity limits concurrent lessons.
- Notifications are in-app records; showing them in a bell and sending email/WhatsApp come in Phase 6 (now delivered).
- Credits are reserved, not deducted, until attendance is taken (Phase 4).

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
- Packages and pricing per package arrive in Phase 4.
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
