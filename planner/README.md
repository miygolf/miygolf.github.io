# MIY Planner

Yearly goal, calendar, prayer times, habits, family, money, zakat and Malaysian tax in one app: `/planner/`.
Static files only, no build step. Works offline after the first visit.

- **Data** lives in this browser (`localStorage` keys `miyPlanner.*`, receipts in IndexedDB `miyPlanner`).
- **Sync** uses the same sign-in and table as the coach portal. Planner rows are named `pln_*`; portal rows are only read.
- **Prayer times** come from JAKIM e-Solat and are saved per zone and year. Offline without them, the planner shows a calculated estimate and says so.
- **Tax** rules are in `js/tax.js` (YA 2026 and Budget 2027, checked 26 Dec 2026). Update `RULES`, `reliefs` and `CHECKED` when LHDN changes them.
- **Holidays** for 2027 (every state, with replacement days and school holidays) are in `js/holidays.js`. Add each new year there; `complete(year)` says whether a year is in the list.
- **Zakat** nisab is `NISAB` in `js/insight.js` (Selangor, July to December 2026). Users can enter their own under Zakat, Amounts.
- **Receipt photos** stay on the device. If the user switches it on, they go to the same table as `plf_receipt`, which normal syncing never downloads.
- **Daily copies** (`snap-*` in IndexedDB) are kept for two weeks on each device.
- **Quick add** (`js/quick.js`) turns one typed line, English or Malay, into a record. `js/ics.js` reads and writes calendar files, `js/bank.js` reads statements.

**After changing any file, raise `VERSION` in `sw.js`**, otherwise phones keep the old version. The service worker removes only caches that start with `miy-planner-`.

Tests: `node planner/tests/engine.test.mjs` and `node planner/tests/planner.test.cjs` (Playwright with Chromium; made-up data, no internet). To go faster, run `planner.test.cjs 1/3`, `2/3` and `3/3` at the same time.
