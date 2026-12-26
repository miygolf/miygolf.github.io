# MIY Planner

Yearly goal, calendar, prayer times, fitness, family, money and Malaysian tax in one app: `/planner/`.
Static files only, no build step. Works offline after the first visit.

- **Data** lives in this browser (`localStorage` keys `miyPlanner.*`, receipts in IndexedDB `miyPlanner`).
- **Sync** uses the same sign-in and table as the coach portal. Planner rows are named `pln_*`; portal rows are only read.
- **Prayer times** come from JAKIM e-Solat and are saved per zone and year. Offline without them, the planner shows a calculated estimate and says so.
- **Tax** rules are in `js/tax.js` (YA 2026 and Budget 2027, checked 26 Dec 2026). Update `RULES`, `reliefs` and `CHECKED` when LHDN changes them.
- **Holidays** for 2027 are in `js/calendar.js` (`HOL`). Add each new year there.

**After changing any file, raise `VERSION` in `sw.js`**, otherwise phones keep the old version. The service worker removes only caches that start with `miy-planner-`.

Tests: `node planner/tests/engine.test.mjs` and `node planner/tests/planner.test.cjs` (Playwright with Chromium; made-up data, no internet).
