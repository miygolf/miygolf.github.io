#!/usr/bin/env python3
"""Writes index.html for the poll (the owner's design + B-roll). Film times from edit/timeline.json (tools/build_broll.py).
Sound: the real strikes (assets/strikes.wav) + Mixkit SFX; no music. Run from the project folder: python3 tools/build_index.py
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TL = json.load(open(os.path.join(ROOT, "edit", "timeline.json")))
TOTAL = TL["_total"]
ITEMS = [("slice", "Slice", "Bola asyik belok ke kanan"), ("fat", "Fat / Thin", "Kena tanah dulu, atau kepala bola"),
         ("chip", "Chip tak menjadi", "Tak sampai, atau terlebih jauh"), ("bunker", "Bunker", "Bola tak keluar"),
         ("putt", "3-putt", "Jarak putt tak konsisten"), ("driver", "Driver", "Tee shot tak lurus")]
TOP, H, GAP = 340, 138, 18
CTA = TL["cta"][0]


def main():
    cards, items = [], []
    for i, (k, t, d) in enumerate(ITEMS):
        cards.append(f'<div id="c{i}" class="ov card" style="top:{TOP + i * (H + GAP)}px"><div class="n">{i + 1}</div><div><div class="t">{t}</div><div class="d">{d}</div></div></div>')
        seg = TL[k]
        items.append({"t0": seg[0], "t1": seg[1] if i < len(ITEMS) - 1 else CTA - 0.3, "imp": seg[2] if len(seg) > 2 else None})
    cues = [(0.05, "3005.mp3", 0.45, "title on frame 0")]
    cues += [(it["t0"] + 0.04, "2364.mp3", 0.55, f"card {i + 1}") for i, it in enumerate(items)]
    cues += [(CTA - 0.25, "1489.mp3", 0.45, "list out, CTA in"), (CTA + 0.3, "3005.mp3", 0.5, "1-6 pill")]
    SFX = {"3005.mp3": (0.03, 0.17), "2364.mp3": (0.01, 0.14), "1489.mp3": (0.71, 0.90)}
    audio = [f'      <audio data-hf-id="hf-strikes" id="strikes" class="clip" src="assets/strikes.wav" data-start="0" data-duration="{TOTAL}" data-track-index="10" data-volume="1" data-audio-group="voiceover"></audio>']
    busy = {}
    for k, (b, f, v, note) in enumerate(sorted(cues)):
        peak, ln = SFX[f]; st = max(0.0, b - peak)
        trk = next(t for t in range(12, 40) if busy.get(t, -1) <= st); busy[trk] = st + ln
        audio.append(f'      <audio data-hf-id="hf-s{k:02d}" id="sfx-{k:02d}" class="clip" src="assets/sfx/{f}" data-start="{st:.3f}" data-duration="{ln}" '
                     f'data-track-index="{trk}" data-volume="{v}" data-audio-group="sfx"></audio> <!-- {note} -->')
    consts = {"T0": TL["_T0"], "ITEMS": items, "SLICE_IMP": TL["slice"][2], "CTA": CTA, "TOTAL": TOTAL}
    tpl = open(os.path.join(ROOT, "tools", "index.template.html")).read()
    out = (tpl.replace("{{TOTAL}}", str(TOTAL)).replace("{{CARDS}}", "\n      ".join(cards)).replace("{{AUDIO}}", "\n".join(audio))
              .replace("{{CONSTS}}", json.dumps(consts, separators=(",", ":"))))
    open(os.path.join(ROOT, "index.html"), "w").write(out)
    print("index.html written, total", TOTAL)


if __name__ == "__main__":
    main()
