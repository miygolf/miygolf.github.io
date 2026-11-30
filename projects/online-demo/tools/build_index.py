#!/usr/bin/env python3
"""Writes index.html for the online-class demo ("Class Notes"): A-roll + chapter card + step lines in the coach's words. Source times (crop
transcripts, large-v3; full-pass word times ran ~0.5 s early) are mapped onto the film through edit/timeline.json. No music.
Run from the project folder:  python3 tools/build_index.py
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TL = json.load(open(os.path.join(ROOT, "edit", "timeline.json")))
TOTAL = TL["total"]; SEGS = TL["segs"]


def F(t):
    if t == "end": return TOTAL
    for s in SEGS:
        if s["a"] - 1e-3 <= t <= s["b"] + 1e-3: return round(s["start"] + t - s["a"], 3)
        if t < s["a"]: return s["start"]
    return TOTAL


CH = [  # (number, title, src from, src until)
    ("DRILL 1 · TAKEAWAY / BODY SWAY", "Kerusi: pusing hip, bukan slide", 2.36, 69.6),
    ("DRILL 2 · TAKEAWAY TERLALU PANJANG", "Hanger: takeaway & backswing", 70.6, 154.3),
    ("OPTION 2 · TRAINING AID", "Rasa backswing yang betul", 162.0, 204.9),   # he walks up to the phone for "try it out and let me know": card off his face
]
STEPS = [  # (text, src at, src until, row)
    ("<span class='k'>1</span>Setup normal, punggung ke kerusi", 17.0, 69.6, 0),
    ("<span class='k'>2</span>Pusing hip ke kiri, bukan slide", 22.0, 69.6, 1),
    ("<span class='k'>3</span>Hip kanan belakang · hip kiri depan", 60.3, 69.6, 2),
    ("<span class='k'>1</span>Hanger rapat lengan kiri", 89.2, 154.3, 0),
    ("<span class='k'>2</span>Takeaway: bagi dia bersentuh", 107.6, 154.3, 1),
    ("<span class='k'>3</span>Backswing: rasa pressure", 112.8, 154.3, 2),
    ("<span class='k'>✓</span>Pukul normal, pelan-pelan dulu", 148.0, 154.3, 3),
    ("<span class='k'>1</span>Tak overswing, tak cupping", 176.7, 204.9, 0),
    ("<span class='k'>2</span>Pitch shot · power 40–50%", 197.8, 204.9, 1),
]
CH_H, ROW_H = 132, 70


def main():
    items, data = [], []
    for i, (n, t, a, b) in enumerate(CH):
        t0 = F(a); vis = " opacity:1;" if t0 < 0.2 else ""
        items.append(f'<div id="c{i}" class="ov chap" style="{vis}"><div class="n">{n}</div><div class="t">{t}</div></div>')
        data.append({"id": f"c{i}", "t0": t0, "t1": F(b)})
    for i, (t, a, b, row) in enumerate(STEPS):
        same = [s for s in STEPS if s[2] == b]
        last = " last" if row == max(s[3] for s in same) else ""
        items.append(f'<div id="s{i}" class="ov step{last}" style="top:{190 + CH_H + row * ROW_H}px">{t}</div>')
        data.append({"id": f"s{i}", "t0": F(a), "t1": F(b)})
    c = [(max(d["t0"], 0.04) + 0.02, "2568.mp3" if d["id"].startswith("s") else "3005.mp3", 0.22 if d["id"].startswith("s") else 0.25, d["id"]) for d in data]
    L = [f'      <audio data-hf-id="hf-voice" id="voice" class="clip" src="assets/voice.wav" data-start="0" data-duration="{TOTAL}" data-track-index="10" data-volume="1" data-audio-group="voiceover"></audio>']
    SFX = {"2568.mp3": (0.00, 0.12), "3005.mp3": (0.03, 0.17)}
    for k, (beat, f, vol, note) in enumerate(sorted(c)):
        peak, length = SFX[f]; st = max(0.0, beat - peak)
        L.append(f'      <audio data-hf-id="hf-s{k:02d}" id="sfx-{k:02d}" class="clip" src="assets/sfx/{f}" data-start="{st:.3f}" data-duration="{length:.2f}" '
                 f'data-track-index="{12 + k % 4}" data-volume="{vol}" data-audio-group="sfx"></audio> <!-- {note} -->')
    tpl = open(os.path.join(ROOT, "tools", "index.template.html")).read()
    out = (tpl.replace("{{TOTAL}}", str(TOTAL)).replace("{{ITEMS}}", "\n      ".join(items)).replace("{{AUDIO}}", "\n".join(L))
              .replace("{{CONSTS}}", json.dumps({"ITEMS": data, "TOTAL": TOTAL}, ensure_ascii=False)))
    open(os.path.join(ROOT, "index.html"), "w").write(out)
    print("index.html written, total", TOTAL)


if __name__ == "__main__":
    main()
