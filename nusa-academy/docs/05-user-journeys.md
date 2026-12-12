# E. User Journeys — five portals

✅ = built in Phase 1 · (Pn) = phase in which the step ships

## A. Super Admin — "run the academy"

```mermaid
flowchart LR
  A[Sign in] --> B[Overview: live academy figures + setup checklist ✅]
  B --> C[Users & roles: invite managers/coaches, grant/revoke roles, suspend ✅]
  B --> D[Permissions: switch manager/coach/student/parent powers ✅]
  B --> E[Locations · programmes · packages (P2/P4)]
  B --> F[Revenue, bookings, coach & location performance, retention (P2–P6)]
  B --> G[Audit log ✅ · System settings (P2)]
```
1. First account is created in the Supabase dashboard and promoted with
   `bootstrap_super_admin` (one time) ✅.
2. Invites managers and coaches by email; they set a password from the email ✅.
3. Reviews manager permissions (e.g. turn on `programmes.manage`) ✅.
4. Sets up locations, programmes, packages, pay rules (P2, P4).
5. Monitors revenue, bookings, retention, coach and location performance (P2–P6).
6. Reviews the audit log ✅.

## B. Manager — "day-to-day operations"

1. Signs in → Manager overview with live figures and "your permissions" ✅.
2. Views users (and manages them if granted) ✅.
3. Manages students, coaches, locations, schedules (P2–P3).
4. Approves booking requests in a queue (P3).
5. Sells packages, verifies payments, issues receipts (P4).
6. Monitors attendance, runs financial reports (P4, P6).

## C. Coach — "my coaching day"

```mermaid
flowchart LR
  A[Sign in on phone] --> B[Today: lessons + assigned students ✅]
  B --> C[Approve requests for own lessons (P3)]
  B --> D[Mark attendance → credit deducted per policy (P4)]
  D --> E[Lesson record: NUSA stage, objectives, feedback, drills, video (P5)]
  E --> F[Publish → student/parent notified (P5–P6)]
  B --> G[Weekly calendar · availability (P3)]
  B --> H[Earnings & monthly statement (P4)]
```

## D. Student (18+) — "my NUSA Journey"

```mermaid
flowchart LR
  A[Sign up: 18+ confirmation + PDPA consent ✅] --> B[My journey: stage rail, lessons, credits, drills, feedback ✅]
  B --> C[Browse locations / programmes / coaches (P3)]
  C --> D{Auto-booking on for coach+location+programme?}
  D -- yes --> E[Pick a free slot → confirmed instantly (P3)]
  D -- no --> F[Send request → coach/admin approves (P3)]
  B --> G[Buy package, upload transfer receipt → pending verification (P4)]
  B --> H[Read feedback, watch swing videos, complete drills, log practice (P5)]
  B --> I[Account: profile, consents ✅]
```
Reschedule/cancel follows the academy policy (`booking.cancel_window_hours`):
inside the window it becomes a late cancellation and may use a credit (P3–P4).

## E. Parent / Guardian — "my family's golf"

```mermaid
flowchart LR
  A[Sign up as Parent + PDPA consent ✅] --> B[My family ✅]
  B --> C[Register a junior: DOB, relationship, guardian consent, optional video consent ✅]
  B --> D[Ask academy to link an existing junior (staff action, P2)]
  C --> E[Book lessons for each child (P3)]
  E --> F[See schedules, attendance, feedback, progress (P5–P6)]
  B --> G[Package balances, payments, notifications (P4–P6)]
```
Parents see **only** linked children — enforced by the database, tested in
`supabase/tests/10_access_control.sql`.
