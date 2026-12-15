# User manuals (PDF)

One PDF per role (student, parent, coach, manager, admin), served from `public/manual/`.
The last step of each home-page guide links to the manuals for that portal.

| Academy | Files | Languages |
|---|---|---|
| NUSA Golf (default) | `nusa-golf-<role>-manual.pdf` | English |
| Riise Golf Academy (`BRAND=riise`) | `riise-golf-<role>-manual.pdf`, `riise-golf-<role>-manual-zh.pdf` | English, Simplified Chinese |

The English text lives in `content.cjs`, the Chinese in `content.zh.cjs` (same
sections and pictures; the app's own labels stay in English, in **bold**). Each
academy's name, site, journey stages, logo and colours are in `brands.cjs`; the app
reads the same switch from `NEXT_PUBLIC_BRAND` (`src/lib/brand.ts`). The screenshots
are taken from the real app running on the **local** database, filled with example data.

Rebuild after a change to the app or the text (add `BRAND=riise` to the three
`scripts/manual` steps and `NEXT_PUBLIC_BRAND=riise` to the app for Riise):

```bash
npx supabase db reset                 # local database only
npm run build && npm start            # needs SUPABASE_SECRET_KEY for demo.cjs
node tests/e2e/phase3.e2e.cjs         # people, coaches, availability, bookings
node scripts/manual/demo.cjs          # packages, payments, notes, drills, example names
rm -rf .next/cache/fetch-cache        # so the academy name shows; then restart the app
node scripts/manual/capture.cjs       # phone screenshots into scripts/manual/.shots(-riise)
node scripts/manual/build.cjs         # writes the PDFs, every language of the academy
```

`capture.cjs` and `build.cjs` take role names to do only some
(`node scripts/manual/build.cjs coach`); `build.cjs --lang=zh` builds one language.
`capture.cjs` warns `WIDE` when a page scrolls sideways on a phone; fix the page
before shipping the manual. The Chinese PDFs need a CJK font on the machine that
builds them (`apt-get install fonts-noto-cjk`).

Never run `demo.cjs` against the live database: it renames people and changes
their email addresses.
