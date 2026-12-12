# D. User Role & Permission Matrix

## How access works

1. **Roles** (`user_roles`) decide which portal(s) a person can open. One person may
   hold several roles (e.g. a coach who is also a parent) and switch portals.
2. **Relationships** decide which records a person sees:
   * student → their own record;
   * parent → only juniors linked in `parent_students`;
   * coach → students assigned in `student_coaches` **or** who have booked them.
3. **Permissions** (`role_permissions`) add academy-wide powers. Super Admin holds all
   of them implicitly. Every other role's permissions are switches on
   **Super Admin → Permissions** — changes take effect on the next request.
4. A **suspended** account has no effective roles at database level, instantly.

All three are enforced by Postgres RLS, so the rules hold even if the UI is wrong.

## Default matrix

✅ = granted by default (switchable by Super Admin) · ⚪ = available but off by default ·
🔒 = only through relationship (own / linked / assigned records) · — = never

| Capability | Super Admin | Manager | Coach | Student | Parent |
|---|:-:|:-:|:-:|:-:|:-:|
| **Users** | | | | | |
| View users (`users.view`) | ✅ | ✅ | ⚪ | ⚪ | ⚪ |
| Invite users, grant Coach/Student/Parent roles, suspend (`users.manage`) | ✅ | ⚪ | ⚪ | — | — |
| Grant Manager / Super Admin roles | ✅ | — | — | — | — |
| Change role permissions | ✅ | — | — | — | — |
| View audit log (`audit.view`) | ✅ | ⚪ | ⚪ | ⚪ | ⚪ |
| System settings (`settings.manage`) | ✅ | ⚪ | — | — | — |
| **Students & coaches** | | | | | |
| View all students (`students.view`) | ✅ | ✅ | 🔒 | 🔒 own | 🔒 children |
| Manage students, link parents/coaches (`students.manage`) | ✅ | ✅ | — | 🔒 edit own details | 🔒 register / edit juniors |
| View / manage coaches | ✅ | ✅ | 🔒 own bio | — | — |
| **Locations, programmes, schedules** | | | | | |
| Manage locations (`locations.manage`) | ✅ | ✅ | — | — | — |
| Manage programmes & location pricing (`programmes.manage`) | ✅ | ⚪ | — | — | — |
| Manage any schedule (`schedules.manage`) | ✅ | ✅ | — | — | — |
| Manage own availability (`availability.manage_own`) | ✅ | ⚪ | ✅ | — | — |
| **Bookings** | | | | | |
| View all bookings (`bookings.view_all`) | ✅ | ✅ | 🔒 own lessons | 🔒 own | 🔒 children |
| Approve any request (`bookings.approve`) | ✅ | ✅ | ⚪ | — | — |
| Approve requests for own lessons (`bookings.approve_own`) | ✅ | ⚪ | ✅ | — | — |
| Create / move / cancel any booking (`bookings.manage`) | ✅ | ✅ | — | 🔒 own, within policy | 🔒 children, within policy |
| Mark attendance (`attendance.manage`) | ✅ | ✅ | 🔒 own lessons | — | — |
| **Packages & payments** | | | | | |
| View purchases & balances (`packages.view`) | ✅ | ✅ | credits only via RPC | 🔒 own | 🔒 children |
| Manage packages, sell, extend (`packages.manage`) | ✅ | ✅ | — | — | — |
| Adjust credits (`credits.adjust`) | ✅ | ⚪ | — | — | — |
| View payments (`payments.view`) | ✅ | ✅ | — | 🔒 own | 🔒 children |
| Verify payments, issue receipts (`payments.verify`) | ✅ | ✅ | — | — | — |
| Record payments, payment methods (`payments.manage`) | ✅ | ✅ | — | submit receipt only | submit receipt only |
| Refunds (`refunds.manage`) | ✅ | ⚪ | — | — | — |
| **Finance** | | | | | |
| Academy financial reports (`finance.view`) | ✅ | ✅ | — | — | — |
| Generate reports (`reports.generate`) | ✅ | ✅ | — | — | — |
| Coach pay rules, approve earnings (`coach_pay.manage`) | ✅ | ⚪ | 🔒 view own | — | — |
| **Coaching** | | | | | |
| View all coaching records (`coaching.view_all`) | ✅ | ✅ | 🔒 own students | 🔒 published only | 🔒 published only |
| Edit any coaching record (`coaching.manage`) | ✅ | ⚪ | 🔒 own students | — | — |
| Coach-only private notes | ✅ | with `coaching.view_all` | 🔒 own | — | — |
| Drill library (`drills.manage`) | ✅ | ✅ | create own drills | view assigned/library | view children's |
| Complete drills, log practice | — | — | review | 🔒 own | 🔒 children |
| Swing videos | ✅ | with `coaching.view_all` | 🔒 own students | 🔒 own (shared) | 🔒 children (shared) |
| **Notifications** | | | | | |
| Send announcements (`notifications.send`) | ✅ | ✅ | — | — | — |
| Read own notifications | ✅ | ✅ | ✅ | ✅ | ✅ |

## Safety rails that no permission switch can remove

* Public sign-up creates only **Student (18+)** or **Parent** accounts; any other
  `account_type` in sign-up metadata gets **no** role.
* Only a Super Admin can grant Manager/Super Admin or change permissions.
* The last active Super Admin cannot be removed.
* Nobody can change their own account status.
* Payers can never mark a payment verified; refunds can never exceed a payment.
* Audit log and credit ledger are append-only for every app user.
* Coach-only notes live in a separate table students and parents can never read.
* Signed-out visitors (`anon`) have no table access at all.
