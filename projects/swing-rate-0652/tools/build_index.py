#!/usr/bin/env python3
"""Writes index.html for "Rate this swing" (IMG_0652) in the Card Grade look. Film times: edit/timeline.json (tools/build_aroll.py).
Grades and measurements are the ones given to the owner in chat (2026-12-09); the hip lines use the measured trouser edge.
Run from the project folder: python3 tools/build_index.py
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TL = json.load(open(os.path.join(ROOT, "edit", "timeline.json")))
TOTAL = TL["_total"]
# back of the hips, leftmost trouser pixel at rows 1050/1100/1150 (upright 1080x1920): address 273/297/285, top 251/265/263, impact 306/306/300
HIP_ADDR, HIP_TOP, HIP_IMP = 285, 260, 304
STATS = [("SETUP", "posture", 8.0), ("TAKEAWAY", "one piece", 7.5), ("TOP", "¾ backswing", 6.5),
         ("TEMPO", "1.9 : 1", 6.0), ("IMPACT", "hip maju", 6.5), ("FINISH", "seimbang", 8.0)]
GRADE = round(sum(s[2] for s in STATS) / len(STATS), 1)
# push-in on the hips at the impact freeze: (300, 1100) -> (380, 960) on screen, x1.7
Z = {"s": 1.7, "x": 380 - 1.7 * 300, "y": 960 - 1.7 * 1100}
SFX = {"2925.mp3": (0.0, 0.3), "2002.mp3": (0.02, 0.35), "1994.mp3": (0.02, 0.4), "772.mp3": (0.05, 0.5), "1133.mp3": (0.02, 0.3),
       "1489.mp3": (0.71, 0.9), "2357.mp3": (0.24, 0.32), "2364.mp3": (0.01, 0.14), "3115.mp3": (0.25, 0.6), "166.mp3": (0.30, 0.5)}


def main():
    S = lambda n: TL[n][0]; E = lambda n: TL[n][1]
    stats = "".join(f'<div class="srow{" low" if v < 7 else ""}"><div class="sn"><b>{n}</b><small>{d}</small></div><div class="sv">{v:.1f}</div><div class="sbar"><i></i></div></div>'
                    for n, d, v in STATS)
    c = [(0.04, "2925.mp3", 0.4, "title on frame 0"), (S("hookfz"), "772.mp3", 0.5, "impact freeze"), (S("hookfz") + 0.02, "1133.mp3", 0.35, "card edge"),
         (S("hookfz") + 0.2, "2357.mp3", 0.35, "question"),
         (S("full") - 0.05, "3115.mp3", 0.35, "foil sweep"), (S("full") + 0.05, "2002.mp3", 0.4, "plate 01"),
         (S("topfz") - 0.05, "3115.mp3", 0.35, "foil sweep"), (S("topfz") + 0.05, "2002.mp3", 0.4, "plate 02"), (S("topfz") + 0.02, "1133.mp3", 0.35, "top freeze"),
         (S("topfz") + 0.35, "1994.mp3", 0.4, "top callout"), (S("down"), "166.mp3", 0.3, "into 0.5x"),
         (S("impfz") + 0.02, "1133.mp3", 0.35, "impact freeze"), (S("impfz") + 0.15, "1489.mp3", 0.25, "push-in"),
         (S("impfz") + 0.8, "2364.mp3", 0.4, "address hip line"), (S("impfz") + 1.15, "2364.mp3", 0.45, "impact hip line"),
         (S("impfz") + 1.6, "1994.mp3", 0.45, "hip callout"), (S("impfz") + 2.3, "2357.mp3", 0.3, "head note"),
         (S("tempo") - 0.05, "1994.mp3", 0.35, "tempo card"), (S("finfz") + 0.02, "1133.mp3", 0.35, "finish freeze"), (S("finfz") + 0.2, "1994.mp3", 0.4, "finish callout"),
         (S("slab") - 0.05, "3115.mp3", 0.35, "foil sweep"), (S("slab") + 0.05, "166.mp3", 0.35, "frame into the slab")]
    c += [(S("slab") + 0.7 + i * 0.22, "2364.mp3", 0.32, f"stat row {i + 1}") for i in range(len(STATS))]
    c += [(S("slab") + 2.9, "772.mp3", 0.55, "grade slams"), (S("end") + 0.1, "2002.mp3", 0.4, "fix plate"), (S("end") + 0.45, "2364.mp3", 0.35, "fix 1"),
          (S("end") + 0.75, "2364.mp3", 0.35, "fix 2"), (S("end") + 1.1, "2925.mp3", 0.4, "CTA")]
    audio = [f'      <audio data-hf-id="hf-voice" id="voice" class="clip" src="assets/voice.wav" data-start="0" data-duration="{TOTAL}" data-track-index="10" data-volume="1" data-audio-group="voiceover"></audio>',
             f'      <audio data-hf-id="hf-golf" id="golf" class="clip" src="assets/sfx/2126.mp3" data-start="{max(0, TL["_imp_full"] - 0.05):.3f}" data-duration="0.64" data-track-index="11" data-volume="0.18" data-audio-group="sfx"></audio> <!-- quiet layer under the 1x strike -->']
    busy = {}
    for k, (b, f, v, note) in enumerate(sorted(c)):
        peak, ln = SFX[f]; st = max(0.0, b - peak)
        trk = next(t for t in range(12, 60) if busy.get(t, -1) <= st); busy[trk] = st + ln
        audio.append(f'      <audio data-hf-id="hf-s{k:02d}" id="sfx-{k:02d}" class="clip" src="assets/sfx/{f}" data-start="{st:.3f}" data-duration="{ln}" '
                     f'data-track-index="{trk}" data-volume="{v}" data-audio-group="sfx"></audio> <!-- {note} -->')
    consts = {"TL": TL, "Z": Z, "STATS": [s[2] for s in STATS], "GRADE": GRADE, "TEMPO": TL["_tempo"]}
    tpl = open(os.path.join(ROOT, "tools", "index.template.html")).read()
    out = (tpl.replace("{{TOTAL}}", str(TOTAL)).replace("{{STATS}}", stats).replace("{{GRADE}}", f"{GRADE:.1f}").replace("{{HA}}", str(HIP_ADDR))
              .replace("{{HI}}", str(HIP_IMP)).replace("{{HIPPX}}", f"+{HIP_IMP - HIP_ADDR}").replace("{{HIPTOP}}", str(HIP_IMP - HIP_TOP)).replace("{{AUDIO}}", "\n".join(audio))
              .replace("{{CONSTS}}", json.dumps(consts)))
    open(os.path.join(ROOT, "index.html"), "w").write(out)
    print("index.html written, total", TOTAL, "grade", GRADE)


if __name__ == "__main__":
    main()
