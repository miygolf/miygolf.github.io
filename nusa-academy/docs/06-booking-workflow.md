# F. Booking Workflow

## Data model in one paragraph

A **lesson session** is a slot on a coach's calendar (coach, location, optional
exclusive facility, programme, start/end, capacity). A **booking** is one student's
place in a session — or, while it is only a *request*, a booking without a session.
Private lessons have capacity 1; group programmes have capacity up to
`programmes.max_participants`.

## Two methods

### 1. Manual (request → approval)

```mermaid
sequenceDiagram
  actor S as Student / Parent
  participant App
  participant DB as Postgres (RPC)
  actor C as Coach / Manager
  S->>App: choose coach, location, programme, preferred time
  App->>DB: request_booking(...)
  DB->>DB: validate eligibility, policy, availability (no lock needed)
  DB-->>App: booking status = requested
  DB-->>C: notification "New booking request"
  C->>App: Approve
  App->>DB: approve_booking(id)
  DB->>DB: lock coach → create/join session → confirm booking<br/>(exclusion constraints + capacity trigger)
  alt conflict (someone booked first)
    DB-->>App: friendly error, booking stays "requested"
    C->>App: suggest another time / reject with reason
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
  App->>DB: book_lesson_auto(student, coach, location, programme, start)
  DB->>DB: BEGIN · pg_advisory_xact_lock(coach) · re-validate everything ·<br/>insert session (EXCLUDE coach / facility overlap) ·<br/>insert booking (EXCLUDE student overlap, capacity) · COMMIT
  alt any constraint fails
    DB-->>App: SQLSTATE 23P01 / hint code
    App-->>S: "That time was just taken — here are the next free times"
  else ok
    DB-->>S: confirmed + notification
  end
```

## Validation performed inside the booking functions (Phase 3)

1. Caller may book for this student (self, or guardian with `can_book`, or staff).
2. Student, coach, location, programme are active; coach works at the location;
   programme offered at the location; audience matches (junior/adult).
3. Time is within location hours, not in a closure, within coach availability and
   not in coach time off.
4. Lead time ≥ `booking.min_lead_hours`, ≤ `booking.max_advance_days` ahead.
5. Credits: an eligible active package with **unreserved** credits
   (remaining − already-booked future lessons using it), or pay-per-lesson.
6. Then the write, protected by the database constraints below.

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

Credits are deducted **only** when attendance is marked (completed / no-show /
late-cancel per `credits.*` settings), by writing a `lesson_deduction` row to the
append-only `credit_ledger` — at most one per booking (unique index). Corrections
are reversal rows, never edits.
