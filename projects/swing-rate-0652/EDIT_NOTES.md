# Rate swing — IMG_0652 (tee shot, rear-oblique, no speech)

Look: **Card Grade, reused on request** (owner said "ya" to a "Rate this swing" video in the Card Grade style). Kit copied from `projects/swing-rating/` on branch `ccr-beb826e1-xrjzst`.

## Timeline (23.3 s, cuts on picture beats; key frames TOP 1.62 s, IMP 1.925 s, FIN 2.30 s in the source)
| part | what |
| --- | --- |
| hook | last 0.45 s into impact at 0.5×, real strike, freeze; "RATE SWING" + "?.?" grade box on frame 0, then "berapa markah swing ni? 🤔" |
| 01 swing penuh | full swing at 1×, own sound |
| 02 breakdown | top freeze: ¾ backswing (club short of parallel) → 0.5× downswing → impact freeze with push-in: dashed address line vs rust impact line, +19 px hips toward the ball (early extension, mild) → tempo replay at 1× with bar 0.57 s : 0.30 s (1.9 : 1) → finish freeze ✓ balanced |
| slab | frame shrinks into the grading slab: SETUP 8.0 · TAKEAWAY 7.5 · TOP 6.5 · TEMPO 6.0 · IMPACT 6.5 · FINISH 8.0 → grade 7.1 (mean) |
| end | dimmed finish freeze, FIX NO. 1 pinggul stay belakang · transition slow · drill pegang pendek / kerusi, CTA "Comment RATE 👇 / Save dulu, try kat range 📌" |

## Measurements (pixels on the static camera)
- Back-of-trousers edge: address x 285, top 260, impact 304 → +19 px from address, +44 px from the top.
- Cap top y 396 → 408 at impact (head drops a little); not put on screen as a fault.
- Tempo from frames: backswing ~0.57 s, downswing ~0.30 s.
- Camera is rear-oblique, so plane, face and lead-arm calls were not made.

## Sound
Real strike played ~0.2 s early (phone audio lag), Card Grade SFX (Mixkit ids in `assets/sfx/CREDITS.md`), no music; mastered to −14 LUFS, ≤ −1 dBTP.

## Render gotcha
Preview v1 first came out with no text: the iPhone HLG tag on the a-roll made HyperFrames auto-promote to HDR, which composites the video over the overlays. `build_aroll.py` now tags the a-roll bt709; re-rendered and checked frames of the mp4.

## Status
Preview v1 (`previews/swing-rate-0652_preview_v1.mp4`). Final only on "render".
