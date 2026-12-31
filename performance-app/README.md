# NGShot — *Feel The Motion*

(Formerly "MIY Golf Performance". The web address, saved data and accounts are unchanged.)

A mobile-first golf app (PWA) for players and coaches: GPS distances, scorecard,
shot tracking, club distances, performance analytics and coaching.

Built with React, TypeScript, Tailwind CSS and Vite. Data is saved on the
device first (IndexedDB), so it works offline, and syncs to Supabase when the
player is signed in and online.

- **Preview (GitHub Pages):** https://miygolf.github.io/performance/
- **Production:** Vercel (see *Deploy to Vercel* below)

## Build phases

| Phase | What | Status |
|---|---|---|
| 1 | PWA, dashboard, navigation, profile & settings, accounts, sync engine | **Done** |
| 2 | GPS, course selection, 9/18-hole scorecard (offline), shot marking | **Done** |
| 3 | Shot tracker clubs + distances, My Bag club distances | **Done** |
| 4 | Performance analytics and charts | **Done** |
| 5 | Coach dashboard, students, lessons, reports | **Done** |
| 6 | Strokes gained (shot-by-shot entry, by part of the game) | **Done** |
| 7 | Updates: "New for you" in the app + phone notifications | **Done** |
| 8 | Coaching programme: lessons, packages, practice & review, assessments, timeline, progress report | **Done** |
| 9 | Coach-approved students (pending / approved / paused) | **Done** |
| 10 | Lesson bookings: open times, requests, confirm / decline, cancel | **Done** |
| 11 | Package credits on bookings, payments record | **Done** |
| 12 | Google Calendar: busy times are never offered to students | **Done** |
| 13 | Version 1.0 for players: hole maps, games with a flight, handicap, insights, share pictures, dark look | **Done** |
| 14 | Version 1.1: scoring fixed after an outside review | **Done** |
| 15 | Version 1.2: shot by shot, Shot Tracker, replay | **Done** |
| 16 | Version 1.3: shots go in while walking, honest strokes gained | **Done** |
| 17 | Version 1.4: two devices, one account, nothing lost | **Done** |
| 18 | Version 1.7: NGShot Pro | **Done** (switch it on, see below) |
| 19 | Version 1.9: Galaxy Watch screen | **Done**, not yet tried on a real watch |
| 20 | Version 1.11: draw the course map by hand, honest map updates | **Done**, not yet tried on a course |

## Run it on your computer

You need Node.js 20 or newer.

```bash
cd performance-app
npm install
cp .env.example .env.local   # optional: add Supabase keys (see below)
npm run dev                  # opens on http://localhost:5173
```

Without Supabase keys the app still works fully, in **device-only** mode: no
account, everything stays on that phone.

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Production build into `dist/` (for Vercel) |
| `npm run build:pages` | Build into `../performance/` for the GitHub Pages preview |
| `npm run typecheck` | Type-check only |
| `npm run test:player` | Rules behind the player's screens: handicap, games, map, wind, backup, shot by shot |
| `npm run test:player:e2e` | The player's screens in a real browser, offline included (needs Playwright) |
| `npm run test:e2e watch` | A phone and a watch on one account (needs Docker) |
| `npm run test:wear` | The Wear OS app's rules, without a watch |
| `npm run icons` | Re-make the PNG icons from `brand/logo.svg` |

## NGShot Pro (version 1.7)

RM 49 for one year (`PRICE` in `src/lib/pro.ts`). *Buy Pro* shows the owner's DuitNow QR (`public/pay/duitnow-qr.png`,
no amount in it: the buyer types it) and sends the slip on WhatsApp. The owner checks the payment by hand and sends a code
from *NGShot Pro → Pro codes*. A code opens Pro for 365 days on the account that types it.

- **Receipts** (version 1.8, `supabase/migrations/012_pro_receipts.sql`): a paid code gets a number (NG-0001), the amount
  and the buyer's name when it is made. The receipt opens when the code is used and stays on the NGShot Pro page; the owner
  opens it from Pro codes. Taking a code back marks its receipt as cancelled. The seller is `SELLER` in `src/lib/receipt.ts`.
  Run 012 before putting 1.8 online. After running `011_pro.sql` again, run 012 again.

| | Free | Pro |
|---|---|---|
| Player | GPS, scorecard and games, recording shots, handicap, averages, personal bests, bag, courses, backup, sync | Strokes gained, Shot Tracker, replay, trends, insights, report, share cards |
| Coach | - | All coach's tools (students, lessons, bookings, packages, reports) |

- **Students of an owner** have Pro free for as long as their link is approved. That does not open the coach's tools.
- **Students of another coach with Pro** use Coaching with that coach for free; their own analysis needs their own Pro.
- **Where it is locked:** the coach's side in the database (`supabase/migrations/011_pro.sql`), also for reading a
  student's data. The player's tools work on the phone without signal, so they are locked on the screen only.
- **Without signal** the last answer counts: a bought year until its end date, a student's free Pro for 30 days.
- **Sample rounds and sample students** show everything, so people can look first.
- **Switch it on:** run `011_pro.sql` (or `setup_all.sql`). Nothing is locked yet. Then name the owner once:
  `insert into public.ng_owners values ('<account id>');`. Deleting that row opens everything again.
- **Satellite pictures:** an app that is sold needs its own key. It is in `.env.production` and `.env.pages` as
  `VITE_ESRI_KEY` (version 1.8.2), from the ArcGIS Location Platform account of organization NGSHOT, item *NGShot map*,
  privilege *Basemap styles service*. **The key ends on 29 December 2027.** Before that: open the item, *Settings* >
  *Generate a secondary API key*, put the new key in both files and build again.
- 2 million map tiles a month are free. With pay-as-you-go off nothing can be charged; past that the photos stop and
  the drawn map stays. Esri checks the web address on its styles, not on the photo tiles, so a copied key could use up
  the free tiles: if that happens, regenerate the key.

## What version 1.0 added for players

No SQL is needed: the new fields are stored inside the round and the course.

- **Hole map** (`components/CaddieMap.tsx`): satellite picture with the hole playing up the screen, green, bunkers
  and water from OpenStreetMap. Tap anywhere to measure. Courses saved earlier need *Update course map* once.
- **Wind** is set by the player (there is no weather service). *Plays like* is a rule of thumb.
- **Games:** stroke, Stableford, match, skins, for up to 4 players on one phone, with handicap strokes by stroke index.
  System 36 is shown for full 18-hole rounds. Partner names and scores are part of the round, so they sync with it
  and a linked coach can read them. The same goes for the round notes.
- **Handicap** (`lib/handicap.ts`): follows the World Handicap System sums, without caps and playing-conditions
  adjustments. It is not an official index. Rounds without a course rating use par and slope 113 and say so.
- **Share:** story, post and a see-through picture for videos, drawn on the phone (`lib/sharecard.ts`).
- **Backup** can be restored, and rounds exported as CSV.

## What version 1.1 fixed

- **Picked-up holes** (`HoleScore.picked`, `Partner.picked`): 0 points in Stableford, hole lost in match and skins, no
  result in stroke play, net double bogey for the handicap. In a finished round an empty hole can no longer win.
- **One current hole** for the scorecard and the GPS page (`openHole` in `lib/rounds.ts`).
- **A set score is only removed by Clear.** The whole flight is scored on one screen, also from the map.
- **Nothing is left out silently:** the finish sheet, the round and the Handicap page name the holes without a score.
- **GPS:** a lost signal keeps the last position, marked as old. Worse than ±100 m shows no yardage.
- **Par** missing on the map is asked on the hole and saved to the course (`HoleScore.guess`).
- **Courses with only an outline on the map** (1.1.1) can be played: `fillHoles` adds numbered holes with no par, and the
  scorecard and GPS page fill in the pars and greens.
- **Sync** never deletes a refused round unless the cloud shows it belongs to someone else.

## What version 1.2 added: shot by shot

No SQL is needed: everything is stored inside the round (`HoleScore.track`, `pin`, `holed`).

- **One list of shots per hole** (`lib/shots.ts`), whatever way they came in: a GPS mark, a tap on the map, or typed.
  GPS marks from older versions (`HoleScore.shots`) are read in and move to the list on the first change.
- **Score only / Shot by shot** switch on the scorecard. Shot by shot asks one thing at a time: where the ball is, how
  far, which club. *It went in* fills in the score, putts, penalties and fairway, and the score then follows the shots.
  A score typed by hand is never changed by them.
- **Drop** and **OB or lost** add the penalty stroke; OB also puts the next shot on the same spot. A card that already
  has a score can be laid out as shots, so only distances are left to fill in.
- **Place on the map:** tap where each shot was played, drag a ball or the flag. Measured distances follow.
- **Replay** (`/rounds/:id/shots`): each hole plays shot by shot, with what every shot gained or lost and why.
- **Shot Tracker** (`/shots`) has five tabs: Focus (what costs most, with a drill), Clubs (distance and spread), Approach,
  Chipping, Putting.
- **Share a hole** as a story, post or see-through video layer in earth tones (`lib/holecard.ts`).
- **Coaches** see where a student's strokes go, replay their rounds and comment on a hole.
- What the app only assumes is marked: a lie the map cannot tell says *Check the lie*, and a distance nobody measured
  stays empty and is asked. A putt marked by GPS is always asked, because a phone is metres out.

## What version 1.3 changed: after a fresh review of 1.2

No SQL is needed. Strokes gained against the 8–16 handicapper is worked out in a new way, so numbers of past rounds move.

- **Courses with no green on the map:** a place is enough. *I'm at my ball* and a club add the shot, and its distance
  follows once the green is known: from the place of the first putt, from *I'm on the green now*, or from the map. Only
  what is still empty when the hole is over is asked.
- **The phone comes along:** a typed distance also saves where the player stands, but only when GPS is good (±20 m) and
  agrees with it (`placeFor`). The scorecard has its own *Use GPS* button and says when GPS is too weak.
- **Wrong hole:** the scorecard, like the map, says *You look to be on hole N*. A shot that ends much further from the
  hole than the last one is asked about, and shots can be moved to another hole from the shot's sheet.
- **Double taps** never add a second shot, a second OB or a false score: a new question takes no taps for the first
  0.45 seconds (`useSettle`). A long shot that *went in* is confirmed first.
- **Finish as 9 holes** names holes that have shots but no score, and says how many shots it would delete.
- **Weak or old positions:** worse than ±10 m the lie is asked; worse than ±20 m (or a tenth of the distance) the
  distance is asked. A position from before the phone was locked is not used.
- **What the player said stays** when a ball is nudged on the map by less than 15 m. A typed distance that does not fit
  its place is shown next to the measured one, to choose.
- **Lies nobody checked** are asked at the end of the hole and are not in the fairway count.
- **Long second shots** (over 200 yards, not from the tee) have their own line instead of counting as missed greens.

## What version 1.4 fixed: the same round on two devices

No SQL is needed. Before 1.4 a device sent its whole copy first and looked afterwards, so an older copy could replace a
newer one, and a new phone could blank the profile.

- **Look, merge, then send** (`lib/sync.ts`). Each device keeps the version it last had in common with the cloud (`db.base`).
  An update is sent only on top of that version (`synced_at` must still be the same); otherwise the newer copy is
  fetched, merged and tried again. So two devices sending at the same moment both count.
- **Merging** (`lib/merge.ts`) goes hole by hole, partner by partner, green by green, club by club: what only one device changed is kept.
- **The same hole changed on both:** the later entry shows, the other one is kept in `Round.clash` and the round asks which is right (`ClashCard`).
- **Taken away on one, changed on the other:** what was entered stays. A round deleted on one device comes back when a score was
  added on the other. A round finished as nine holes stays an 18-hole round when a score was added on the other nine.
- **Weak signal:** every send carries a count per device (`rev`), so a device knows its own earlier version when the answer
  got lost or arrived late, and does not mistake it for another device.
- **Phones still on 1.3** send without looking. A device on 1.4 notices that and puts back what was overwritten.
- **Sooner:** a change is sent about 6 seconds after it was made, and the app looks for changes when it is opened again.
- Forms (profile, round details, notes) save only what was changed in them.

## What version 1.5 fixed: the distance follows the player, to the pin

No SQL is needed. A player reported that the app did not find their location: with GPS off the map showed distances from
the tee, and the button to turn it on was below the map.

- **GPS comes on by itself** on the GPS page. iPhones answer "prompt" on every visit, so waiting for "granted" left it off.
  A player who said no is not asked again until they tap (`miy.gpsOn` = `0`).
- **What is in the way is said above the map**, also in full screen: off, blocked, no signal, too rough, or how far the
  player is from the hole. A phone that never answers says so after 25 seconds.
- **Set pin** on the map: tap where the pin is today and the big number is the distance to it. In a round it is
  `HoleScore.pin`; without a round it is kept on the phone for the day (`lib/pins.ts`).
- **Another nine:** without a round, the hint *You look to be on* also looks at the other nines of the club.

## What version 1.6 added: the live distance to the pin

No SQL is needed.

- **A line from the player to the pin** on the map, with the distance on it. It moves with every GPS position (about one a
  second). The beating green dot means live; grey means an old position.
- **Pin (mid)** means nobody has set the pin, so the middle of the green is used. *Set pin* makes it exact. The
  scorecard's map button uses the same pin during a round.
- **Away from the hole** the live distance from the player to the pin is shown above the map, so it can be tried anywhere.
  The map itself still measures from the tee there.

## What version 1.9 added: Galaxy Watch

`/watch` is a screen for a round watch with its own browser (Samsung Internet, Galaxy Watch4 and later). The plain
address opens it by itself on a screen under 320 px. No app store, no SQL.

- **What it does:** middle (or pin), front and back from the watch's own GPS, previous and next hole, score and putts,
  pick up, finish, courses nearby, distances without a round. Map, shots, flights and analysis stay on the phone.
- **One source of rules:** position (`lib/position.ts`), score steps (`lib/score.ts`), par and finishing (`lib/rounds.ts`)
  are shared with the phone screens. Signed in, the watch is simply a second device for the sync of version 1.4.
- **No number instead of a wrong one:** while GPS is searching, off or rough the watch shows a dash. A tee distance is grey.
- **Looks:** `pages/Watch.css` measures everything in hundredths of the screen (`--u`), so 40 to 47 mm get the same picture.
- **Not known until tried on a watch:** GPS accuracy in the watch browser, whether the screen stays on, and the battery.
- Tests: `ONLY=watch` in `tests/e2e/player.e2e.cjs`; phone and watch together in `npm run test:e2e watch`.

## What version 1.13 added: a coach shares a course map

**Run `supabase/migrations/013_shared_maps.sql` first** (or `setup_all.sql` again). Without it the app works as before.

- **Share with my students** on the course page (`components/ShareMap.tsx`), for a coach with Pro. Every approved student
  gets the holes, pars, stroke indexes, greens, bunkers and water at the next sync. Tees, rounds and scores are not sent.
- **It follows by itself** (`lib/sharemap.ts`, part of every sync). A student's course remembers in short marks what the
  coach had last time (`Course.coach`). What still looks like that is replaced; what the student drew, measured or cleared
  is left alone. A course the student removes does not come back.
- Pending and suspended students, other coaches and visitors cannot read a map (tests: `60_shared_maps.sql`,
  `maps.e2e.cjs`). When sharing or the link ends, the student keeps the map as it is.

## What version 1.12 added: every club keeps its own holes

No SQL is needed. KLGCC and KGPA share a fence, and holes used to be picked by the box around a club, so KLGCC came with
nine holes of KGPA. On 31 December 2026 that was so for 17 clubs in and around Malaysia, Saujana among them.

- **The outlines decide** (`buildCourse` in `lib/osm.ts`): a hole of which more runs inside another club's outline belongs
  to that club. Without outlines on the map nothing changes.
- **Saved courses are cleaned by the map update**, which says how many holes go. A hole the player drew or measured stays.
- **Another course at the same club** (`components/AddCourse.tsx`): OpenStreetMap has KLGCC West but not East. Add it on the
  course page and draw it.
- **Search by the full name works** (`courseSearches`): "Kuala Lumpur Golf & Country Club" used to find nothing.

## What version 1.11 added: the course map, also where there is none

No SQL is needed. On 31 December 2026 OpenStreetMap had 212 golf courses in and around Malaysia, and 154 of them without a
single hole. *Update course map* could bring nothing there, and still said that the map was up to date.

- **Draw the course map** (`/courses/:id/map`, `pages/CourseDraw.tsx`): tap the tee, tap the green, next hole. A bend, the
  edge of the green, bunkers and water when wanted. Everything can be dragged, removed and undone, and a tee or green can
  be put where the player stands (GPS of ±12 m or better). Also for moving a hole the map has wrong.
- **What is drawn is marked** (`CourseHole.own`, `HoleFeature.own`) and `mergeCourse` in `lib/osm.ts` never replaces it.
  The rules for drawing are in `lib/coursemap.ts`.
- **Greens and water on a map without holes** are kept in `Course.spare` and join the hole that is drawn past them.
- **An update says what came in**, or that OpenStreetMap still has no holes. The app looks by itself once a week per course
  (`hooks/useMapNews.ts`), and nothing changes until the player taps *Update course map*.
- **Holes keep their name.** A club that got its course names since (Saujana: Main, now Bunga Raya and Palm) used to be
  saved twice. Now the saved holes get the new map under their old name, where their rounds are kept.
- **The whole course as a drawing** on the course page (`components/CourseOverview.tsx`), without signal too.
- A drawn map stays with the player's account. Sharing it with other players is not built.

## The Wear OS app (`wear/`)

A real watch app for Wear OS 3 and later (Galaxy Watch4+, Pixel Watch, OnePlus Watch 2, Xiaomi Watch 2, TicWatch Pro 3+),
for watches whose browser is missing or gives no position. It needs no phone app.

- **`wear/brain/`** says what the screen shows. It runs the phone's own files (`src/lib`: rounds, scores, courses, merge, sync)
  unchanged, on a small stand-in for Dexie and supabase-js. `scripts/build-wear.mjs` bundles it into one file.
- **`wear/app/`** is Kotlin: it runs that file (QuickJS), draws it, and gives it the GPS, the storage and the internet.
- **GPS:** the watch's own. While a hole is open it also runs with the arm down (a location service with the NGShot mark on
  the watch face) and stops by itself after half an hour without a look.
- **Look:** the same measures as `src/pages/Watch.css`. Change both. The rules for what may be shown are shared (`lib/face.ts`).
- **Build:** `npm ci`, then `cd wear && ./gradlew :app:assembleTryout` (needs JDK 21 and the Android SDK, `sdk.dir` in `wear/local.properties`).
  This makes a test app with its own name, `com.nusagolf.ngshot.test`, signed with a key that is public on purpose.
- **Google Play:** `:app:bundleRelease`, signed with a key that is **never** put in this repository.
- **Tests:** `npm run test:wear` (rules and screens as data), `npm run test:e2e wear` (watch and phone on one account, needs Docker),
  `cd wear && ./gradlew :app:testDebugUnitTest` (the real app on a round screen, pictures in `wear/app/build/screens`).

## Set up Supabase (accounts + cloud sync)

1. Go to https://supabase.com → **New project**. Pick a region close to your
   players (e.g. Singapore) and save the database password somewhere safe.
2. **SQL Editor → New query.** Paste everything from
   `supabase/setup_all.sql` and press **Run**. The result at the bottom should
   list 16 tables. (That file is the files in `supabase/migrations/` in order,
   plus table grants and a schema reload. Running it twice does no harm.)
3. **Authentication → Sign In / Providers → Email:** keep it on. *Confirm
   email* is safer, but Supabase's built-in email only sends about 2 emails an
   hour (and only to your project team). Either turn *Confirm email* off, or set
   up your own email sender in **Authentication → Emails → SMTP Settings**
   (e.g. Brevo or Resend) before inviting players.
4. **Authentication → URL Configuration:**
   - *Site URL:* your Vercel address, e.g. `https://miy-golf-performance.vercel.app`
   - *Redirect URLs:* add the same address with `/**` at the end, plus
     `http://localhost:5173/**` and `https://miygolf.github.io/performance/**`
     if you use those.
5. **Project Settings → API:** copy the *Project URL* and the *anon public*
   key into `.env.local` (and into Vercel, below):

   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```

### Approving students (Phase 9)

A student who types your coach code is now **pending**: you see only their name (and home club) under
*Coaching → Requests to join*, with **Approve** and **Decline**. Only after you approve can you see their
profile, rounds, practice and send them lessons. On a student's page, **Pause** stops all access at once
(*Paused* list → **Reactivate**); **Remove** ends the link. Students already linked before this update stay
approved. Run `supabase/migrations/007_client_approval.sql` (or `setup_all.sql` again) to turn it on.

Limits: a declined student can ask again with your code (use *New code* in Coaching to stop that), and
approval is only about the coach–student link: Phone notifications still say "new student connected".

### Lesson bookings (Phase 10)

**Coach:** *Coaching → Bookings → My available times*. Add weekly windows (day, from, until, where) and the
rules (lesson length, how early a student can book, how far ahead). Students then see only the free slots cut
from those windows. A request lands in *Bookings → Requests*: **Confirm** puts the lesson in your lessons list
(and your upcoming lessons), **Decline** can give a reason. **Cancel** works on confirmed lessons.

**Student (approved):** *Coaching → Book a lesson*: pick a day, a time, add a note, **Request this time**.
You can have up to 3 requests waiting. Cancelling a confirmed lesson under 24 hours before it starts is marked
as a *late cancellation* (the coach sees it; the app does not charge anything).

Safety: only approved students see slots; a slot can't be held twice (the database refuses it, and two phones
tapping at the same instant get one winner and one clear message); a lesson the coach planned by hand also blocks
its time; bookings can't be edited directly, only through the confirm/decline/cancel functions.
Run `supabase/migrations/008_lesson_bookings.sql` (or `setup_all.sql` again) to turn it on.

Limits: times are shown in the viewer's phone time zone while windows are set in the coach's time zone; there is
no reschedule button (cancel and book again); booking notifications are in the app (the *New for you* list), not
phone push.

### Credits and payments (Phase 11)

**Credits.** Packages already count lessons left (done lessons use a credit). A **confirmed booking** now counts
against the student's oldest running package that still has a lesson left, shown as "booked" until the lesson is
marked done; a cancelled booking gives the credit back; with no package left the lesson is pay-per-lesson.
Each package card has a **Credit history** list (package started, each lesson, the balance after it). The history
is worked out from the lessons, so it follows any lesson the coach edits or deletes: it is a view, not a locked ledger.
Late cancellations (under 24 hours) are flagged for the coach; no credit is taken and nothing is charged by the app.

**Payments.** On a student's *Lessons* tab the coach taps **Record payment** (amount in RM, date, method, optional
package, note). The student sees their own list and total under *Lessons*. A payment can never be edited or deleted:
a mistake is **voided** (it stays listed, struck through, and stops counting). Only the coach records; the app does
not take money or issue receipts. Run `supabase/migrations/009_credits_payments.sql` (or `setup_all.sql`).

### Google Calendar (Phase 12)

A coach connects their Google Calendar so students are never offered (and cannot request) a time when the
coach already has something on. It also stops the coach confirming a request that now clashes.

**How.** Coaching → Bookings → My available times → **Google Calendar**: paste the calendar's *Secret address in iCal
format* (Google Calendar in a browser, "Desktop site" on a phone → Settings → the calendar → Integrate calendar).
The `sync-calendar` Edge Function reads it and keeps **only start and end times** (never titles, places or guests)
for the next 120 days, repeating events included. It re-reads when a student or the coach opens Bookings, at most
every 5 minutes; the coach's **Read it now** button works every 20 seconds.
Free ("transparent") events, cancelled events, events the coach declined and the lessons this app adds to the
calendar ("Add to Google Calendar" notes carry `ngshot-booking:`) do not block anything.

**Set up (once).**
1. Run `supabase/update_google_calendar.sql` in the Supabase SQL Editor (or `setup_all.sql` on a new project).
2. Supabase → Edge Functions → Deploy a new function → *Via Editor* → name it exactly `sync-calendar` → paste
   `supabase/functions/sync-calendar/index.ts` → Deploy. No keys to add. If asked about "Verify JWT", either
   setting works (the function checks the signed-in user itself).

**Safety.** The link is a secret, stored in plain text in `coach_calendar`: only that coach can read it (row level
security) and only calendar.google.com addresses are accepted (database rule + function check, no redirects).
Students can read neither the link nor the busy list; only the function (connecting as the database owner)
can write it. A failed read keeps the last busy times and shows the reason on the coach's screen. Errors written to
the function log hide the link. Resetting the secret in Google Calendar invalidates the old one.

**Limits.** It is a read of a Google link, not a two-way sync: events are not written into Google. A booking made in
this app only appears in Google if the coach taps *Add to Google Calendar*. If Google is unreachable the last known
busy times stay in force (and the coach sees "last read … ago"). Busy times are only as fresh as the last read
(up to 5 minutes, plus Google's own delay, which can be a few minutes to hours for its iCal feed).

### Tests for Phases 9–12

- `npm run test:db`: SQL rules on a throw-away local Postgres (approval, bookings incl. a double-booking race,
  credits, payments, calendar busy times; also checks `setup_all.sql` and `update_google_calendar.sql` run twice without error).
- `npm run test:unit`: the calendar reader (time zones, repeating events, all-day, who may call it), no database needed.
- `npm run test:e2e`: browser tests against a real mini-Supabase in Docker (needs Docker + Playwright).

### Keeping data safe

- The **anon key is meant to be public** — it is built into the app. What keeps
  data private is **Row Level Security** (RLS), which the SQL turns on: each
  signed-in person can only read and change their own rows.
- **Never** put the `service_role` key in the app, in `.env.local` or in Vercel
  environment variables for this app. It bypasses RLS.
- A coach only sees a student's profile and rounds after the **student** types
  the coach's code (only the student can create the link). Either side can end
  it; the coach then loses access at once. Choosing "Coach" in the profile does
  not unlock anyone's data. Coaches can only read students' rounds, never change them.
- One device is tied to one account: if a different account signs in on a phone
  that already synced, sync stops until the data on that phone is erased.

### Phone notifications (optional)

The app always shows new things inside it: a **New for you** list on Home and a
number on *More → Coaching* (a new lesson or comment for a student; a new
student or a finished round for a coach). To also get **phone notifications**
when the app is closed:

1. If you ran `setup_all.sql` before Phase 7, run
   `supabase/migrations/005_notifications.sql` in the **SQL Editor** (or run
   `setup_all.sql` again).
2. **Edge Functions → Deploy a new function → Via Editor.** Name it `notify`,
   delete the sample code, paste everything from
   `supabase/functions/notify/index.ts` and press **Deploy**.
3. Open the function's **Details** and turn **off** *Verify JWT* (also called
   *Enforce JWT verification*), then save. The database calls this function,
   and the function checks every message against the database itself.
4. In the app: **Profile → Notifications → Turn on notifications**, allow it,
   then **Send a test**.

Notes:

- No extra keys are needed. The function makes its own notification keys the
  first time and keeps them in a locked table (`push_keys`) nobody can read
  from the app. Do not paste any secret key anywhere.
- **iPhone/iPad:** notifications only work after *Share → Add to Home Screen*
  and opening the app from that icon (iOS 16.4 or newer). Android and desktop
  Chrome/Edge/Firefox work in the browser.
- Each phone must turn notifications on once. Signing out turns them off for
  that phone.
- If the project lives at a different address, change the URL in the last
  lines of `005_notifications.sql` (table `push_settings`).

### Upgrading to the coaching programme (Phase 8)

If your database was set up before Phase 8 (it already has students and lessons):

1. **SQL Editor → New query**, paste everything from
   `supabase/migrations/006_coaching_programme.sql` and press **Run**. The
   last result should list 4 tables. It only **adds** columns and tables:
   existing students, links, lessons, comments and rounds stay as they are.
   It also makes a private Storage bucket, `coaching-media`, for videos.
2. **Edge Functions → notify → Code**: paste the new
   `supabase/functions/notify/index.ts` and **Deploy** (Verify JWT stays off).
   This adds the notifications for booked lessons, drills, practice, reviews
   and assessments.

Videos: each upload can be up to 50 MB. Supabase's free plan has 1 GB of file
storage in total, so ask for short clips (10–30 seconds), or paste a YouTube /
Google Drive link instead of uploading.

## Deploy to Vercel

1. Push this repository to GitHub (already done for `miygolf/miygolf.github.io`).
2. Go to https://vercel.com → **Add New… → Project** → import the repository.
3. Settings on the import screen:
   - **Root Directory:** `performance-app`
   - **Framework Preset:** Vite (found automatically)
   - **Build Command:** `npm run build` · **Output Directory:** `dist`
4. **Environment Variables:** add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (Production, Preview and Development).
5. Press **Deploy**. Every push to `main` then deploys again automatically.
6. Optional: **Settings → Domains** to add your own domain, e.g.
   `app.miygolf.com`. Add that address to Supabase *URL Configuration* too.

`vercel.json` already sends every page address to the app (so refreshing on
`/scorecard` works) and makes sure phones always get the newest service worker.

## Install on Android

Open the app in **Chrome** → menu **⋮** → **Install app** / **Add to Home
screen**. The app also shows its own **Install** button when Chrome allows it.
It opens full screen with the NGShot splash screen (Chrome builds the splash
from the app name, the black background colour and the 512px icon in
`manifest.json`).

## How the app is put together

```
src/
  App.tsx              routes
  main.tsx             start-up: auth, auto-sync, persistent storage
  components/          AppShell (top bar, bottom tabs, side rail), UI kit, lists
  pages/               one file per screen
  hooks/               useOnline, useInstall, live data hooks
  lib/
    db.ts              IndexedDB (Dexie): profile, rounds, outbox (sync queue)
    sync.ts            fetches what other devices sent, merges, sends the outbox
    merge.ts           puts two versions of a round, course or profile together
    auth.tsx           Supabase sign-in (password or email link)
    stats.ts           scoring, fairway, GIR and putting statistics
    sample.ts          optional demo rounds (marked "Sample", never synced)
supabase/migrations/   database tables and security rules
```

**Offline:** the service worker (generated by `vite-plugin-pwa`) caches the
whole app, so it opens with no signal. Every change is written to the device
first and added to the *outbox*; the outbox is sent a few seconds later, or when
the phone is back online (on reconnect, every 5 minutes, and with **Sync now**).

## Shot Tracker and My Bag

- **My Bag** starts with a usual 14-club set (driver, 3 and 5 wood, 4 hybrid,
  5–9 iron, PW, GW, SW, LW, putter). Tick clubs in or out, add your own (e.g.
  "52° wedge"), and type your usual carry distance for each.
- **Shot distances** are measured, never estimated: from where a shot was hit to where the next one was played, by GPS
  (*Mark shot* on the GPS screen, *I'm at my ball* on the scorecard) or tapped on the map. The last shot of a hole, a
  shot before a drop, and putts have no club distance.
- Marks with GPS weaker than ±20 m are left out of club averages. So are chips and part swings: shots from within 40 m of
  the hole, or with less room to it than 80% of how far that club usually goes. The Clubs tab says how many.
- The Clubs tab shows each club's typical (median) distance, the middle half of your shots, and shortest–longest. Tap a
  club to see where the shots finished left and right of the line. With 3 or more tracked shots you can copy the tracked
  distance into My Bag.
- The Focus tab ranks parts of the game by strokes lost per 18 holes. A part needs at least 5 shots to be listed.
- On the GPS screen the app suggests the club for the middle of the green from
  *your own* distances (typed in, or tracked with 3+ shots).

## Performance analytics

- Uses finished rounds with every hole scored; rounds still in play are not
  counted. Filters: last 5 / 10 / 20 / all rounds, 9 & 18 / 18 / 9 holes, and
  course. The filters are remembered on the device.
- Summary: scoring average (per 18), fairways %, GIR %, putts per round,
  driving distance and best 18. For "last N", each number is compared with the
  N rounds before (shown when there are at least 3 earlier rounds).
- History charts for score to par, fairways, GIR and putts, one dot per round,
  oldest on the left, with a dashed average line. When 9- and 18-hole rounds
  are mixed, score and putts are scaled to 18 holes (the chart says so). Tap or
  drag to read a round; every chart also has a "Show numbers" table.
- Score on each hole (birdies, pars, bogeys…), average score on par 3s/4s/5s,
  1-putt and 3-putt rates and putts per green hit.
- Driving distance = Driver tee shots on par 4s and 5s, measured from the tee
  mark to the next shot mark (same GPS rules as the Shot Tracker).

## Strokes gained

- A hole counts once it has a score, its shots plus penalties equal that score, and every shot has a distance. If not,
  the hole says what is missing and offers a one-tap fix. Holes without shots are simply left out.
- Distances are only ever typed by the player or measured from real data: a position to the flag (or the middle of the
  green when the flag was not placed), or for the tee shot the hole line from OpenStreetMap.
- **Compare with:** a switch on every strokes gained screen (round page,
  Performance, report, coach's student page) chooses the benchmark:
  **8–16 handicap** (the default) or **PGA Tour**. The choice is remembered on
  the device and applies everywhere, including the hole-by-hole entry.
- 8–16 handicap means a **typical 8–16 handicap golfer** (handicap 12, the
  middle of the band): 0 means you played like one, plus is better. PGA Tour
  compares with a tour player, so most club golfers are below 0.
  - The same sum for every shot: expected strokes from where it started − expected strokes from where it finished − 1 −
    penalties (holed = 0). So a ball that goes nowhere costs exactly 1, and out of bounds exactly 2, whoever you
    compare with. What happens after a shot never changes what it was worth.
  - Expected strokes for the Tour: the approximate table after Mark Broadie (the same table as the /practice/ app).
  - Expected strokes for the 8–16 handicapper: the Tour's plus a gap that depends on lie and distance (`GAP` in
    `lib/sg.ts`). Source: M. Broadie, *Assessing Golfer Performance Using Golfmetrics* (Science and Golf V, 2008),
    amateurs scoring 70–83 and 84–97, taken 60% of the way to the second group. Putts are read off its chart; other
    shots are worked out from its greens hit and distance left. Beyond 60 ft and 200 yards it is an estimate.
  - Over a normal par 72 the gap adds up to about 16 strokes. These are averages, so treat single holes as a rough guide.
  - Categories: on the green = putting; tee shot on a par 4/5 = off the tee;
    within 30 yards = around the green; anything else = approach.
- Shown on the round page (totals and each hole), in **Performance** (per 18
  holes, the part of the game losing most shots, and a trend chart for rounds
  with at least 6 holes entered), in the report, and to a linked coach.
- The shots are saved inside the round, so they sync with it; no new
  Supabase migration is needed.

## Coaching

Coaching needs cloud accounts (Supabase, with `004_coaching.sql` and
`006_coaching_programme.sql` run). Without them, the Coaching screen explains
this and offers a **sample preview** with made-up students (kept in memory,
nothing saved).

The idea: **Coach → Lesson → Practice → Review → Performance → Improvement.**
Every part uses the same student records (the coach–student link from the
coach code), so nothing is entered twice.

- **Linking:** the coach sets *I use the app as → Coach* in Profile and gives
  students the 6-letter coach code. The student types it in Coaching and
  agrees to share. *Stop sharing* ends it at any time.
- **Coach dashboard** (Coaching): active students, lessons done this month,
  upcoming lessons, practice waiting for review, a *Needs your attention* list
  (practice to review, programmes nearly used up or expiring, no initial
  assessment, no practice for a week) and every student's practice
  consistency and skill change.
- **A student's page** has tabs:
  - *Overview* — programme, key numbers, performance comparison (first vs
    latest assessment, first 5 vs latest 5 rounds), round stats and charts.
  - *Lessons* — programmes (5 or 10 sessions, or custom, with expiry; lessons
    left are counted automatically) and lessons: book a lesson (planned) or
    write one up (date, time, duration, skills covered, observations, swing
    analysis, technical corrections, before/after videos, next objectives).
    Lesson numbers are counted automatically.
  - *Practice* — assign drills (start from a ready drill or write your own):
    instructions, checklist, demonstration video, balls/target, how often,
    and the lesson it came from. Saving a finished lesson offers to assign
    practice straight away. Each practice session the student logs can be
    reviewed with feedback.
  - *Assess* — initial and progress assessments: 8 skills scored 1–10,
    handicap, strengths, areas to improve, recommendations and evaluation.
  - *Timeline* — the student's development in order: assessment, programme,
    lessons, drills, practice, reviews and the next lesson.
  - *Rounds* — every finished round's scorecard, with comments.
- **Student dashboard** (Coaching): current programme and lessons left,
  lessons done, this week's practice, consistency, skill average, upcoming
  lesson, assigned drills, coach feedback and improvements. The *Practice* tab
  is where the student logs each session: result (made X of Y), checklist,
  self-assessment (1–5 stars), a note and an optional video.
- **Progress report** (coach: student → Overview → *Progress report*;
  student: Coaching → *My progress report*): student details, lessons and
  practice completed, skills developed, strengths, areas to improve, coach
  recommendations, next objectives, lesson history and practice results.
  Print / Save as PDF, or share a text summary. The rounds-only
  **Performance report** is still there too.
- **Who sees what:** a student sees only their own records. A coach sees and
  writes only for students linked to them now; when a student stops sharing,
  the coach loses access to their rounds, practice and videos, and the student
  keeps everything written for them. Videos are in a private bucket, one
  folder per student, opened with short-lived links.
- New items show under **New for you** on Home and as a number on
  *More → Coaching*; with phone notifications set up they also arrive as
  notifications. A copy of each screen is kept on the phone for reading offline;
  saving needs the internet.

## GPS and course data

**Rule:** distances are only ever worked out from the phone's real GPS position
and real course coordinates. No distances or course coordinates are made up.
Where data is missing the app shows "—" and says so.

Where course data comes from:

1. **OpenStreetMap** (free, © OpenStreetMap contributors, ODbL). *Courses near
   me* and name search download a course's holes (`golf=hole`: number, par,
   stroke index, tee-to-green line) and greens (`golf=green` outlines). 27-hole
   clubs come in as their nines (e.g. KGPA: Forest, Hills, Lakes) and you pick
   any two for 18. How complete a course is depends on how well volunteers have
   mapped it — some have every green, some only the outline.
2. **The player.** On the GPS screen you can save the middle of a green by
   standing on it, or tap the map to place the front, middle or back. These are
   saved to your copy of the course (and synced).

Front and back are worked out from the green outline: where the line from you
through the middle of the green enters and leaves it. Elevation is not used.

Services the phone talks to (no keys needed):

| What | Service | Note |
|---|---|---|
| Course data | `overpass-api.de` (two public mirrors as backup) | Free public service; fine for normal use |
| Course name search | `nominatim.openstreetmap.org` | Max about 1 search per second |
| Satellite map | Esri World Imagery | Credits on the map (tap to read all); key in `VITE_ESRI_KEY`, ends 29 December 2027 |
| Street map | `tile.openstreetmap.org` | Light use only |

If the app grows to many daily users, switch the map tiles to a paid provider
(e.g. Mapbox or MapTiler) in `src/components/HoleMap.tsx`, as the free tile
services ask heavy users to do.

**Offline on the course:** a course is stored on the phone once downloaded,
and map tiles you have looked at are kept (satellite for one day, by Esri's terms). Scores and
marked shots save on the phone straight away and sync later.
