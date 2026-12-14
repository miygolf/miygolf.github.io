# F. Booking Workflow

## Data model in one paragraph

A **lesson session** is a slot on a coach's calendar (coach, location, optional
exclusive facility, programme, start/end, capacity). A **booking** is one student's
place in a session — or, while it is only a *request*, a booking without a session.
Private lessons have capacity 1; group programmes have capacity up to
`programmes.max_participants`.

## Two methods

One function, `book_lesson(student, coach, location, programme, start, note)`,
serves both: `booking_mode(coach, location, programme)` decides whether the
booking is confirmed at once (**automatic**) or stored as a **request**. Staff use
`staff_book(…)`, which is always confirmed.

### 1. Manual (request → approval)

```mermaid
sequenceDiagram
  actor S as Student / Parent
  participant App
  participant DB as Postgres (RPC)
  actor C as Coach / Manager
  S->>App: choose location, programme, coach, then a free time
  App->>DB: book_lesson(...)  — booking_mode = request
  DB->>DB: validate eligibility, policy, availability; coach and student not busy
  DB-->>App: booking status = requested
  DB-->>C: notification "New booking request"
  C->>App: Approve
  App->>DB: approve_booking(id)
  DB->>DB: lock coach → create/join session → confirm booking<br/>(exclusion constraints + capacity trigger)
  alt conflict (someone booked first)
    DB-->>App: friendly error, booking stays "requested"
    C->>App: decline with a reason (e.g. suggest another time)
  else ok
    DB-->>S: notification "Booking confirmed" + appears in calendars
  end
```
Rejection requires a reason and notifies the student.

### 2. Automatic (instant confirmation)

Allowed only when **all** are true: global `booking.auto_enabled`, the coach's,
the location's and the programme's `auto_booking_enabled` switches.

```mermaid
sequenceDiagram
  actor S as Student / Parent
  participant App
  participant DB as Postgres (RPC)
  S->>App: select coach → location → programme
  App->>DB: get_available_slots(coach, location, programme, date range)
  DB-->>App: free start times (availability − time off − closures − sessions − hours)
  S->>App: pick a time
  App->>DB: book_lesson(student, coach, location, programme, start)  — booking_mode = automatic
  DB->>DB: BEGIN · pg_advisory_xact_lock(coach) · re-validate everything ·<br/>insert session (EXCLUDE coach / facility overlap) ·<br/>insert booking (EXCLUDE student overlap, capacity) · COMMIT
  alt any constraint fails
    DB-->>App: SQLSTATE 23P01 / hint code
    App-->>S: "That time was just taken — here are the next free times"
  else ok
    DB-->>S: confirmed + notification
  end
```

## Validation performed inside the booking functions (built in Phase 3)

1. Caller may book for this student (self, or guardian with `can_book`, or staff).
2. Student, coach, location, programme are active; coach works at the location;
   programme offered at the location; audience matches (junior/adult).
3. Time is within location hours, not in a closure, within coach availability and
   not in coach time off.
4. Lead time ≥ `booking.min_lead_hours`, ≤ `booking.max_advance_days` ahead.
5. The coach is free (or this is a group lesson at the same time with a free
   place, which the student joins) and the student has no other lesson or
   request at that time.
6. Credits: an eligible active package with **unreserved** credits
   (remaining − already-booked future lessons using it) is linked to the
   booking; otherwise the price (location price, else base price) is stored.
7. Then the write, under `pg_advisory_xact_lock` for the coach, protected by the
   database constraints below.

Staff bookings (`staff_book`) and approvals skip rule 3's *coach availability*
and rule 4 (staff may book outside published hours or at short notice); every
other rule still applies. Each refusal carries a hint code (e.g. `TOO_SOON`,
`COACH_TIME_OFF`, `SLOT_TAKEN`) that the app turns into a plain message.

## Cancellation and reschedule policy

| Who | Cancel | Reschedule |
|---|---|---|
| Student / guardian | until the lesson starts; inside `booking.cancel_window_hours` it is a **late cancellation** (`is_late_cancellation`) | until `booking.reschedule_window_hours` before; new time follows the normal rules |
| Coach (own lessons) | any time before start, reason required, never late | — |
| Staff (`bookings.manage`) | any time before start, reason required, never late | any time; confirmed at once |

A reschedule creates a new booking linked by `rescheduled_from_id`. When the new
time is confirmed at once, the old booking is cancelled in the same transaction
(a failed move changes nothing). When it needs approval, the old lesson stays
booked until the new time is approved; only one pending move per booking.


## Double-booking protection (built in Phase 1, tested)

| Risk | Protection | Where |
|---|---|---|
| Coach in two lessons at once | `EXCLUDE USING gist (coach_id WITH =, during WITH &&)` | `lesson_sessions` |
| Simulator bay used twice | `EXCLUDE USING gist (facility_id WITH =, during WITH &&)` | `lesson_sessions` |
| Student in two lessons at once | `EXCLUDE USING gist (student_id WITH =, during WITH &&)` on confirmed/completed | `bookings` |
| Group lesson over capacity | trigger counts confirmed bookings while holding `FOR UPDATE` on the session | `bookings` |
| Location over its concurrent-lesson capacity | trigger counts overlapping sessions while holding `FOR UPDATE` on the location | `lesson_sessions` |
| Two people clicking the same slot | constraints are checked at commit; the loser gets SQLSTATE 23P01 → friendly message | all |

Ranges are half-open `[start, end)`, so back-to-back lessons (10:00–11:00 and
11:00–12:00) are allowed.

## Status lifecycle

```mermaid
stateDiagram-v2
  [*] --> requested: manual request
  [*] --> confirmed: automatic / staff
  requested --> confirmed: approved
  requested --> rejected: rejected (reason)
  requested --> cancelled: withdrawn
  confirmed --> cancelled: cancelled (late if inside window)
  confirmed --> completed: attended → credit deducted
  confirmed --> no_show: absent → credit per policy
  confirmed --> confirmed: rescheduled (new booking linked by rescheduled_from_id)
```

## Credits

Credits are deducted **only** when attendance is marked, by writing a
`lesson_deduction` row to the append-only `credit_ledger`:

| Mark | Credit |
|---|---|
| Present, late | one credit |
| No-show | one credit when `credits.deduct_on_no_show` is on |
| Excused | none |
| Late cancellation | one credit when `credits.deduct_on_late_cancel` is on; a single (pay-per-lesson) lesson is charged `booking.late_cancel_fee_percent` of its price instead (50 % by default) |

The package used is the one reserved at booking (still usable if the lesson was
before its last day), otherwise the best eligible active package; with none, the
lesson price becomes payable (pay per lesson). Changing a mark writes a
`reversal` row (credit back) or a new deduction — rows are never edited, and a
trigger keeps each booking at 0 or 1 credit used and every package at or above
zero. Marks lock once the coach's pay for the lesson is approved.

Expired packages lose their unused credits (an `expiry` row), except credits
still reserved by lessons booked before the last day. Staff can extend a
package (an expired one gets its credits back) or adjust credits with a reason.

## Coach's own calendar (Google Calendar and others)

A coach opens **My account → Google Calendar → Create my calendar link** (also
reachable from **Bookings → Google Calendar**). The app shows a private link
once, with **Copy** and **Add to Google Calendar** (Google's "add calendar"
screen, pre-filled). Google then polls the link by itself, so new, moved and
cancelled lessons follow within a few hours (Google sets the pace; Apple and
Outlook honour the 1-hour refresh hint). The feed covers 30 days back and 120
days ahead, confirmed lessons only (requests waiting for approval are not
shown). **Make a new link** replaces it (the old one stops working at once);
**Turn off** removes it. Only the hash of the secret is stored.

### Instant: invitations by email (recommended)

On the same card a coach can **Turn on email invitations**. Every change to one
of their lessons (booked, moved, golfer added, cancelled, from any portal or
the daily jobs) is queued by database triggers; right after the change the
server emails the coach an iCalendar invitation (`REQUEST`, or `CANCEL` when
the lesson is gone or moved to another coach) with a rising `SEQUENCE`. Gmail
adds, moves or removes the event in Google Calendar by itself, usually within
a minute (the e2e test measures about 2 seconds to the mail server). Turning
on also sends the lessons already booked in the next 30 days; turning off stops
everything. Unchanged lessons are never sent twice. Nothing is sent to the
academy's own mailbox (Google ignores invitations from yourself, including
Gmail `+aliases` of the sending address). If events do not appear, Google
Calendar → Settings → Event settings → "Add invitations to my calendar" must
allow them.


### No double booking: busy times from the coach's own calendar

A coach opens **My account → No double booking** and pastes the private iCal
address of their own calendar once (Google Calendar → Settings → their
calendar → Integrate calendar → "Secret address in iCal format"; Outlook and
iCloud addresses work too). The server reads it straight away (a wrong or
dead address is refused and not kept) and stores **busy start/end times only**
— never titles, places or guests.

From then on every booking rule refuses a time that overlaps a busy time
(`COACH_BUSY`): the free times students see, booking, staff booking, approving
a request and moving a lesson. Like time off, it holds for staff too. Not busy:
entries marked **Free**, cancelled entries, invitations the coach declined,
and the academy's own lessons (UIDs `…@nusa-golf-academy`, and any busy time
exactly matching one of the coach's lessons).

When it is read: when a student opens the coach list (calendars older than
5 minutes), the time and confirm pages (older than 3 minutes), right before a
booking, approval or move is saved (older than 1 minute), on **Check now**,
and by the daily job. If a read fails the last busy times stay in force and
the coach sees the reason. The card also warns about lessons booked before a
clashing busy time was added. **Disconnect** frees the times at once.

## Students' and parents' own calendars

Every confirmed lesson is emailed as an iCalendar invitation to the student
(own login) and to each linked parent, so Gmail puts it in Google Calendar by
itself — including the student's own bookings, which get no other message.
A moved lesson is cancelled at the old time and invited at the new one
(UID `<booking>.lesson@nusa-golf-academy`, rising `SEQUENCE`); a cancelled one
is removed. Invitations carry a 2-hour reminder (calendars that honour it) and
a link back to Bookings. Requests waiting for approval are not sent until
approved.

On for everyone with an email. **My account → Lessons in my calendar** turns it
off for that person (nothing more is sent, not even cancellations) or on again
(their lessons in the next 30 days are sent). The queue fills from triggers on
bookings and lessons; the worker runs right after each change and in the daily
job. As with coaches, nothing is sent to the academy's own mailbox, so Gmail
`+alias` test accounts of the sending address do not receive them.

## Terms & Conditions and the late-cancellation fee

* The academy's terms live in `terms_versions` (one row per published version;
  Super Admin, or a manager with `settings.manage`, edits them on the
  Terms & Conditions tab, with a preview; publishing makes a new version. The
  same tab holds the fee % and notice windows the text quotes, and counts the
  agreements made on each version). Signed-in
  people read them at `/terms` and download them at `/terms/pdf` (`?v=N` for an
  earlier version). Words in braces are filled from the settings when shown.
* `book_lesson` and `purchase_package` refuse a student or guardian without
  `p_terms_version_id` set to the current version (`TERMS_REQUIRED`,
  `TERMS_CHANGED`). Each tick is stored in `terms_acceptances` with the fee
  percentage and cancellation window shown at the time. Staff booking or
  selling for someone are not asked.
* A late cancellation of a single lesson sets the booking's `price_myr` to the
  agreed share of the price and `late_fee_percent`; it then appears under
  *To pay* and is paid with `submit_payment` like any lesson. Staff with
  `payments.manage` can waive it with a reason (`waive_late_fee`) while nothing
  has been paid towards it.

