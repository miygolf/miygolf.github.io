# Nusa Planner

Yearly goal, calendar, prayer times, habits, family, money, zakat and Malaysian tax in one app: `/planner/`.
Static files only, no build step. Works offline after the first visit.

- **Data** lives in this browser (`localStorage` keys `miyPlanner.*`, receipts in IndexedDB `miyPlanner`).
- **Sync** uses the same sign-in and table as the coach portal. Planner rows are named `pln_*`; portal rows are only read. The newest edit of a row wins; prayer days, budgets and settings are joined field by field (`js/merge.js`).
- **Forgotten password** uses the reset email of the shared Supabase project (`askReset`, `fromEmail`, `newPassword` in `js/sync.js`). Emails go out through Resend (custom SMTP there, sender noreply@nusagolf.com); the text of the reset email is in `planner-site/emails/reset-password.html` and is pasted by hand into Authentication, Emails, Reset password. It is shared with NGShot. `https://planner.nusagolf.com/planner/` and `https://miygolf.github.io/planner/` must stay under Redirect URLs. Without them the link opens NGShot, where the same password can be changed. If an email cannot be sent, the planner offers WhatsApp.
- **Prayer times** come from JAKIM e-Solat and are saved per zone and year. Offline without them, the planner shows a calculated estimate and says so. The minutes added in `calc()` (`js/prayer.js`) lean to the safe side.
- **Qibla** is in `js/compass.js` (direction, sun, magnetic correction, sensor) and `js/v-qibla.js` (the screen). The magnetic model is WMM2025, valid to the end of 2029: replace its table when WMM2030 comes out. The saved location stays on the device and is never synced.
- **Tax** rules are in `js/tax.js` (YA 2026 and Budget 2027, checked 26 Dec 2026). Update `RULES`, `reliefs` and `CHECKED` when LHDN changes them.
- **Holidays** for 2027 (every state, with replacement days and school holidays) are in `js/holidays.js`. Add each new year there; `complete(year)` says whether a year is in the list.
- **Zakat** nisab is `NISAB` in `js/insight.js` (Selangor, July to December 2026). Add the new figure and year when the zakat office publishes it. Users can enter their own per year under Zakat, Amounts.
- **Scanning** receipts and invoices: `js/v-scan.js` (screens, filling the spending form) and `scan.js` (finds and straightens the paper, reads shop, date, total and number; reading files in `vendor/scan/`, about 9 MB, loaded at the first scan). Everything is read on the device. The picture part and `vendor/scan/` are copies of the ones in `portal/`. A spending keeps its first page in `receipt`, further pages in `more` and the paper's number in `rno`.
- **Receipt photos** stay on the device. If the user switches it on, they go to the same table as `plf_receipt`, which normal syncing never downloads.
- **Daily copies** (`snap-*` in IndexedDB) are kept for two weeks on each device.
- **Reminders** (`js/notify.js`, Settings, Reminders): prayer times, timed events and what is due today at 9 am, as phone notifications. They are checked once a minute while the planner is open; a web page cannot wake a closed app, so the calendar alarms (`js/ics.js`) remain the reliable way for things to ring with the app closed. Sent reminders are remembered per day in `miyPlanner.notified`.
- **Money records** (`tx` in `js/forms.js`, extra parts in `js/record.js`) can also hold `time`, `note`, `place`, `at` (latitude and longitude, only when "I am here now" is tapped), `tags`, `items` and `fees`. A share someone owes is a `loans` row with `lent` and `tx` (the record's id).
- **Dooit** (`js/dooit.js`, screens in `js/v-quick.js`): a backup file gives records, accounts with their balance, transfers and regular payments. `cfg.dooit.accts` maps Dooit's account ids to ours (empty = left out). An account starts on the day of the backup, with an opening balance that makes the total right.
- **Captured payments** (`js/capture.js`): `cfg.capture.accs` remembers the account for each wording, `cfg.capture.ends` the account for the last four digits.
- **Pro** (`js/v-pro.js`, `supabase_pro.sql`): RM 79 a year (`PRICE`), opened with a code, free codes for golf students. Only automatic capture needs it, and the server does the checking. The owner makes codes under Settings, Pro codes. Test the SQL with `tests/pro.test.sql` in an empty throwaway database.
- **Quick add** (`js/quick.js`) turns one typed line, English or Malay, into a record. `js/ics.js` reads and writes calendar files, `js/bank.js` reads statements.

**After changing any file, raise `VERSION` in `sw.js`**, otherwise phones keep the old version. The service worker removes only caches that start with `miy-planner-`.

The public page about the planner is in `/nusa-planner/`. Its pictures show the sample data, and its 2027 dates (`fly.js`) are copied from `js/holidays.js`: change both together.
`planner-site/` builds that page and this app for planner.nusagolf.com, the main address (Cloudflare Pages project `nusa-planner`, build command `sh planner-site/build.sh`, output `planner-site/dist`, built from `main`). `/nusa-planner/` and `/planner/` on miygolf.github.io stay open for people who started there. A browser keeps separate data per address, so signing in is what carries a planner from one address to the other.

Tests: `node planner/tests/engine.test.mjs` and `node planner/tests/planner.test.cjs` (Playwright with Chromium; made-up data, no internet). To go faster, run `planner.test.cjs 1/3`, `2/3` and `3/3` at the same time.
