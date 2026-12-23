# I. Security Review & Penetration Checklist

Reviewed **12 Dec 2026** (Phase 7). Every line marked ✅ is checked by an automated
test that runs on each phase: `npm run test:db` (database suites, the last section of
`supabase/tests/70_phase7_pwa_retention.sql` audits the whole schema) and the browser
suites in `tests/e2e/` (`phase7.e2e.cjs` runs against the production build).
Lines marked ☐ are for the academy to do on the live project.

## 1. Secrets

| Check | Result |
|---|---|
| The Supabase secret key is read only in `src/lib/supabase/admin.ts` (`server-only`); no `NEXT_PUBLIC_` secret exists | ✅ |
| `.env.local` is git-ignored; the repository holds no keys (it is public) | ✅ |
| SMTP password, WhatsApp token, VAPID private key, cron secret: server env only, never in pages or errors | ✅ |
| Delivery errors are stored without secrets | ✅ (Phase 6 suite) |
| Database backups are encrypted (GPG AES-256) before they leave the runner; the passphrase lives only in GitHub secrets | ✅ |
| ☐ Rotate the Supabase secret key, SMTP App Password and VAPID keys if anyone who had them leaves | academy |

## 2. Authentication & sessions

| Check | Result |
|---|---|
| Sessions in HTTP-only cookies (`@supabase/ssr`), refreshed by `proxy.ts`; signed-out visitors are sent to `/login` | ✅ |
| Each portal checks the role; a student opening `/admin` gets *no access* | ✅ (phase 1 e2e) |
| Public sign-up can only create Student / Parent accounts; any other role in the metadata is ignored | ✅ |
| Only a Super Admin can grant Super Admin / Manager or change permissions | ✅ |
| Invite links expire (Supabase default 1 hour); staff can send a new one (*Resend invite*) | ✅ |
| Signing out removes this device's phone-notification subscription | ✅ (phase 7 e2e) |
| ☐ Supabase → Authentication: *Confirm email* ON, leaked-password protection ON, minimum password length 8+ | academy |

## 3. Authorisation (the database is the last word)

| Check | Result |
|---|---|
| Row Level Security on **every** table in `public` and `app_private` | ✅ |
| Every view runs with the caller's rights (`security_invoker`) | ✅ |
| Every `security definer` function pins `search_path` | ✅ |
| Signed-out visitors can call no function and read or write no table | ✅ |
| `app_private` tables are out of the app's reach | ✅ |
| Worker functions (outbox, daily jobs, file removal) only for the server key | ✅ |
| No public storage bucket; files are served by short-lived signed URLs | ✅ |
| Money, coaching and booking tables accept writes only through checked functions | ✅ (Phase 3–5 suites) |
| A coach sees only their students; a parent only linked children; coach-only notes hidden from families and managers | ✅ (Phase 5 suite) |
| Public website (signed out): the browser gets no database access; the server picks each column by hand (never a coach's email or phone, a student or a booking), only from rows staff switched on; coaches start off, and a coach can take themselves off but not on; free times come as times only; a coach's photo is served only while that coach is shown | ✅ (public website suite + e2e) |
| Every role sweeps all its pages on a phone without errors, and gets blocked from the rest | ✅ (phase 7 e2e) |

## 4. Browser & network

| Check | Result |
|---|---|
| Content-Security-Policy: scripts, frames and connections only from this site and the Supabase project; `object-src 'none'`, `frame-ancestors 'none'`, `base-uri` / `form-action 'self'` | ✅ (no CSP errors on any page) |
| `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS, COOP `same-origin`, `X-Powered-By` removed | ✅ |
| Permissions-Policy: microphone and payment off; camera and location only for this site | ✅ |
| Server actions are same-origin (Next.js); `/api/push/subscription` refuses other origins (403) and signed-out callers | ✅ |
| `/api/cron/daily` needs `Authorization: Bearer CRON_SECRET` | ✅ |
| Coach calendar feed (`/api/calendar/feed/<secret>.ics`, for Google Calendar "From URL"): the link's random secret is the only key, the database stores only its SHA-256 hash, only the server key may read a feed, a new link or "Turn off" kills the old one at once, an inactive coach's link shows nothing; the feed carries lesson, place, time and students' first name + initial only | ✅ (calendar feed suite + e2e) |
| Coach calendar invitations by email: the queue fills from triggers and is readable only with the server key; coaches can only turn their own on or off; invitations go only to the coach's own login email and carry the same reduced details as the feed | ✅ (calendar invites suite + e2e) |
| Coach busy calendar (private iCal address): kept in `app_private` where the app cannot read it, the coach only sees its host; only Google Calendar, Outlook and iCloud hosts over https are accepted (database) and fetched (server, each redirect re-checked, 10 MB and time limits, no credentials in the URL); only busy start/end times are stored; only the server key reads addresses and writes busy times; a failed read keeps the last busy times | ✅ (busy calendar suite + e2e) |
| Student and parent lesson invitations: the queue and the record of what was sent are readable only with the server key; anyone signed in can only turn their own invitations off or on; invitations go only to the student's own login email and linked parents, never to staff or other families, and carry lesson, place, time and coach only | ✅ (student invites suite + e2e) |
| Push is sent only to known push services (Google, Mozilla, Apple, Microsoft) — a stored address on any other host is never called and is removed (no server-side request forgery) | ✅ |
| Website contact links: WhatsApp must be digits, social links https on that network's own site (checked in the app; plain https in the database) | ✅ |
| A lesson chosen before sign-up is carried as a `/book?…` path only; anything else is ignored (no open redirect) | ✅ (website e2e) |
| CSV exports protect cells against spreadsheet formulas | ✅ (Phase 6) |
| Uploads: declared type and size checked by the bucket (videos MP4/MOV/WebM 500 MB; receipts images/PDF 10 MB) and the upload ticket; files are private and served with `nosniff`, so a mislabelled file is never run | ✅ (Phase 4–5) |
| `npm audit` — 0 known vulnerabilities (12 Dec 2026) | ✅ |
| `'unsafe-inline'` scripts are still allowed (Next.js page data needs it without per-request nonces) | accepted — no user HTML is ever rendered as markup |

## 5. Private data on the device (PWA)

| Check | Result |
|---|---|
| The service worker caches only the offline page, icons, manifest and versioned static files | ✅ |
| After visiting every portal, no private page is in the cache | ✅ (phase 7 e2e) |
| Offline shows the offline page, never an old copy of a private page | ✅ |
| Notification bell and page are never cached | ✅ |
| Push messages carry only a title, a short text and an in-app link | ✅ |
| A phone that changes hands moves its subscription to the person now signed in | ✅ |

## 6. PDPA

| Check | Result |
|---|---|
| Consent recorded with version and time; guardian consent for juniors before bookings or videos | ✅ |
| Videos removed `privacy.video_removal_days` (30) after video consent is withdrawn | ✅ |
| Archived students anonymised after `data.retention_months` (24); bookings and payments kept as "Former student" for the accounts | ✅ |
| *Erase data* (Super Admin) for an archived student without upcoming lessons: coaching data, videos (files too), links, the login and the person's details in audit logs removed | ✅ |
| Audit logs kept `data.audit_retention_months` (36), old notifications 1 year | ✅ |
| ☐ Fill in the legal name, registration number and data-protection contact in `src/app/privacy/page.tsx` | academy |

## 7. Performance (phone, production build, local)

| Check | Result |
|---|---|
| Every page of every portal on a Pixel 7: median load ~0.7 s, slowest under 1 s (limit 2.5 s / 8 s) | ✅ |
| Login page JavaScript ~254 KB (limit 1.2 MB) | ✅ |
| No sideways scrolling on any page | ✅ |
| Every foreign key has an index; policies call `auth.uid()` once per query | ✅ |

## 8. Manual penetration checklist (repeat before a big release)

1. Sign in as a student; in the browser console call `supabase.from('payments').select()` with the publishable key — only own rows come back.
2. Try `rpc('claim_outbox')` and `rpc('retention_overview')` as a student — *permission denied*.
3. Change an id in a URL (another student, booking, statement) — *not found* / no access.
4. Upload a file of a type that is not allowed (e.g. a `.zip` as a receipt) or over the size limit — refused.
5. Open the app inside an `<iframe>` on another site — the browser refuses.
6. Sign out on a shared phone, sign in as someone else — notifications go only to the new person.
7. Turn on airplane mode after visiting private pages — only the offline page appears.
8. Call `/api/cron/daily` without the secret — 401.
