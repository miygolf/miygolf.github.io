# AI Golf Coach: architecture

Brand: **IQBAL YUSOFF – PERSONAL GOLF COACH**. Film your swing. Get your score. Know what to fix.

## 1. System

```
 Player's phone (PWA)                               Supabase (same project as NGShot)
 ┌──────────────────────────────────────────┐       ┌──────────────────────────────────┐
 │ record / upload                          │       │ Auth            NGShot accounts   │
 │   → PoseProvider (MediaPipe, on device)  │       │ coach_links     coach code +      │
 │   → engine    9 positions, measures      │ sync  │                 approval (001–007)│
 │   → score     0–100 + confidence         │──────▶│ swing_*         tables below      │
 │   → faults    → drills                   │◀──────│ swing-media     private bucket    │
 │ IndexedDB: swings, frames, upload queue  │       │ swing-insight   Edge Function ────┼─▶ Claude vision
 └──────────────────────────────────────────┘       └──────────────────────────────────┘   (off until a key is set)
```

**Changes from the brief, and why**

| Brief suggested | Built | Why |
|---|---|---|
| Python vision service + server queue | Pose model runs in the browser; the queue is on the phone | No server to pay for or keep alive, a result with no upload wait, and the video stays private until the player shares it. `PoseProvider` is the swap point if a server model is wanted later. |
| Next.js | Vite + React + TypeScript + Tailwind | Same stack as NGShot. It builds to plain files, so it runs on GitHub Pages at `/coach/` today and on Vercel unchanged. Nothing here needs a Next.js server. |
| New Supabase project | NGShot's project | The free plan has no room for another, and students already have accounts and an approved coach there. |

## 2. Analysis pipeline (`src/analysis`)

1. `video.ts`: open the clip, quick pass (about 10 frames a second) to find each swing, then a close pass with most frames around the downswing.
2. `provider.ts`: `PoseProvider` interface. `mediapipe` gives 33 body points per frame, in the picture and as a 3D estimate.
3. `engine.ts`: nine positions; impact is taken from the strike sound when it is heard. Then the measures.
4. `measures.ts`: guide range, label, evidence class and phase for every measure. **Coach edits ranges here.**
5. `score.ts`: measure → phase → overall. Explainable: every score lists the measures behind it.
6. `faults.ts`: groups measures into named faults, with cause, effect, correction and drill.
7. `drills.ts`: drill library with animated demonstrations.

**Evidence classes.** *Observed*: positions in the picture (head, hips, posture). *Estimated*: needs depth or fast hands (turn, hand path, sequence, arm bend). *Possible fault*: a pattern in those. *Launch monitor only*: club path, face, attack angle, ball speed. Never shown as a result.

**Scoring.** 100 in the middle of the guide range, 82 at its edge, 55 at the fault line, never below 20. In a phase the weakest measure counts 40% extra, and in the overall score the weakest phase counts 30% extra, so one real problem shows. The room outside the range grows for newer players and for limited mobility. A phase with no measure above 50% confidence shows "Not enough evidence". No overall score with fewer than five of seven phases.

**Refusals.** No result is shown when the body points could not belong to a person (`believable`), when no full swing is found, or when the video is too short of frames. A single reading far outside human range is dropped as a tracking error. If the angle in the video does not match the chosen one, the app asks.

**Not judged at all:** casting and wrist angles, low point, club shaft. Ordinary video and body tracking are not reliable enough for them, so the app says so instead of guessing.

**Confidence** = how clearly the body points were seen × evidence class (observed 1, estimated 0.75) × frames in the downswing (fast phases only) × strike heard or not (impact only).

## 3. Database (`supabase/001_ai_coach.sql`)

| Table | Holds | Player | Coach (approved link only) |
|---|---|---|---|
| `swing_profiles` | level, mobility, usual miss, goal | read/write own | read |
| `swing_analyses` | view, club, score, report, media path | own | read when shared |
| `swing_reviews` | coach's verdict, edits, comment, drawings | read when published | write |
| `swing_programmes` | training programmes | read | write |
| `swing_assignments` | drills given | read | write |
| `swing_practice` | practice log | own | read |
| `swing_insights` | Claude's second look | own | read |

Row Level Security on every table; the coach check is NGShot's `is_coach_of()`. Sharing is off until the player switches it on. Limits are enforced in the database: 30 swings and 40 files a day, 250 MB per player, 12 MB per file, 5 AI second looks a day.

## 4. Video workflow

The original file never leaves the phone. The app keeps only the swing itself (about 100 JPEG frames plus body points, 2 to 4 MB, `pack.ts`). That is the compressed video the coach replays. Upload is a queue: waiting → uploading → saved, retried when back online.

## 5. Screens

Player: Home · New swing · Report · Compare · Train · Learn · My golf. Coach (`?coach`): To review · Golfers · Golfer · Review · Compare.

## 6. Services and cost

| Service | Needed for | Cost |
|---|---|---|
| GitHub Pages | the app | free |
| Supabase free plan | accounts, history, coach dashboard | free: 1 GB storage, about 300 shared swings |
| Claude API (optional) | second look at the stills | about US$0.05 a look (estimate) |

## 7. Tests

| Command | Checks | Needs |
|---|---|---|
| `npm test` | the engine: a sound swing gets no faults, 12 known faults are each found, no score without evidence, no launch monitor claims, wording, upload format | Node 22 |
| `npm run test:db` | 37 access rules: who can read, write and delete what | Postgres |
| `npm run test:e2e` | the player's journey in a phone-sized browser: upload, analysis, score, fault, drill, history, compare, delete, bad files, wrong angle, putting | Playwright, ffmpeg |
| `npm run test:e2e -- cloud` | player and coach on two phones against real Supabase services, and the real Edge Function with a stand-in for the Anthropic API | also Docker |

The browser tests use videos of the illustrated golfer, and a stand-in for the body tracking model that knows where its joints are. The real model was checked by hand on private student clips, which are not in this repository.

## 8. Known limits

- Guide ranges in `measures.ts` are starting values, checked on a handful of real swings. Coach Iqbal should review them.
- Putting has only been tested with the illustrated golfer.
- One camera cannot measure turn well. Turn is shown as a rough guide and never scored.
