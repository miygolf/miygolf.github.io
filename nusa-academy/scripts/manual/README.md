# User manuals (PDF)

One English PDF per role, served from `public/manual/nusa-golf-<role>-manual.pdf`
(student, parent, coach, manager, admin). The last step of each home-page guide
links to the manual for that portal.

The text lives in `content.cjs`. The screenshots are taken from the real app
running on the **local** database, filled with example data.

Rebuild after a change to the app or the text:

```bash
npx supabase db reset                 # local database only
node tests/e2e/phase3.e2e.cjs         # people, coaches, availability, bookings
node scripts/manual/demo.cjs          # packages, payments, notes, drills, example names
rm -rf .next/cache/fetch-cache        # so the academy name "NUSA Golf" shows
npm run build && npm start            # needs SUPABASE_SECRET_KEY for demo.cjs
node scripts/manual/capture.cjs       # phone screenshots into scripts/manual/.shots
node scripts/manual/build.cjs         # writes the five PDFs
```

`capture.cjs` and `build.cjs` take role names to do only some
(`node scripts/manual/build.cjs coach`). `capture.cjs` warns `WIDE` when a page
scrolls sideways on a phone; fix the page before shipping the manual.

Never run `demo.cjs` against the live database: it renames people and changes
their email addresses.
