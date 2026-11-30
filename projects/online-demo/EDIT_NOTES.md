# Edit notes — Online-class demo (IMG_0543, for student Chai)

Owner: "kau ejas bagi clean, jangan skip part penting macam starting takeaway, top of backswing. ni demo aku buat utk online class"
+ Drive folder 1o7Pfe1ATr_-kj6hpaih33WyXYksU30DT (30 Nov 2026): one take, 3:30, indoors, barefoot demos with a chair, a hanger and a training aid.
`tools/fetch.sh` -> `.src/` (not committed).

## Clean-up (194.4 s, `tools/build_aroll.py`)
Real speed throughout, nothing sped up. Only these are removed (crop transcripts, large-v3):
- 0-2.36: walking back from the phone.
- 80.62-86.14: "Dia ada, jap." + fetching the hanger ("And then kita kena pakai… / Ambil hanger kat rumah ni" kept).
- 100.12-104.95: the slip "lengan kanan, eh, lengan kiri, sorry" (the hanger on the left arm is labelled on screen: "Hanger rapat lengan kiri").
- 207.12-end: walking up to stop the recording.
A pause-shortening pass (quiet AND still, motion-gated) was tried and then switched off: every pause it found was a deliberately held position
(setup holds, the top of the backswing with the hanger at 118.3 s, the back-view holds at 134-141 s). So every takeaway, top of backswing and hold
plays in full. Joins re-transcribed: clean.

## Overlays: "Class Notes"
A ruled index card at the top with a red margin line: chapter (DRILL 1 kerusi · body sway / DRILL 2 hanger · takeaway terlalu panjang / OPTION 2
training aid) and the steps he names, in his words, dropping in as ruled lines with a blue number/tick. No captions (private class video).
Work Sans 800/600 + Noto Color Emoji. Card #fdfcf7, ink #1a2240, margin red #e2483d, tick blue #2747d8. Card y 190-600 (his head is y ~600-800);
cleared before he walks up to the phone at the end. Soft Mixkit tick (2568) per line, pop (3005) per chapter. No music. −14 LUFS.

## v2 background (owner: "tukar background video tu … janji tak nampak, ataupun bagi cantik sikit … nampak macam premium")
- Tried a full studio replacement first: Robust Video Matting (ResNet50, ONNX, `tools/matte.py`) mattes him well but drops thin things (the club shaft at
  the top of the backswing vanished). Adding back what differs from a clean plate of the empty room (`tools/composite.py`: the camera is locked off,
  plate = per-pixel median of room-only samples) kept the club, but swaying curtains left shards around him: not premium.
- Delivered look, "spotlight studio" (`tools/dimroom.py`): the room is kept but sunk into the dark (desaturated, ~18% brightness, cool tint,
  vignette) with a soft spotlight following him; he stays at full brightness (RVM alpha), and so do thin pieces attached to him that differ from the
  plate (club shaft, hanger). Nothing is cut out, so the club can never disappear and there are no cut-out shards.
- The overlays now sit on `assets/aroll_studio.mp4`.
