#!/usr/bin/env python3
"""10 s intro for IG / TikTok stories (owner: "buat versi intro je untuk story ig & tiktok 10s"), cut from the online-class demo's spotlight-studio
A-roll (../assets/aroll_studio.mp4, film times) and its voice (../assets/voice.wav). No student name is seen or heard. Same "Class Notes" card.
  0.0-2.9  hanger drill: address -> takeaway -> top ("bagi dia bersentuh … and then backswing pun") film 98.70-101.60
  2.9-4.9  chair drill: hip turn ("pusingkan buntut kita ni")                                   film 22.24-24.24
  4.9-8.0  training aid: takeaway -> top ("so dia help us to get in position")                 film 172.28-175.38
  8.0-10.0 freeze on the top with the aid + end card (on from 7.75 s)
Run from this folder: python3 tools/build.py
"""
import json, os, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.dirname(ROOT)
AR, VO = os.path.join(P, "assets", "aroll_studio.mp4"), os.path.join(P, "assets", "voice.wav")
SH = [("hanger", 98.70, 2.9), ("kerusi", 22.24, 2.0), ("aid", 172.28, 3.1)]
HOLD = 2.0
os.makedirs(os.path.join(ROOT, "edit", "segs"), exist_ok=True)
segs, t, tl = [], 0.0, {}
for name, a, d in SH:
    out = os.path.join(ROOT, "edit", "segs", f"{name}.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.3f}", "-i", AR, "-frames:v", str(round(d * 30)), "-an", "-c:v", "libx264", "-crf", "15", "-pix_fmt", "yuv420p", out], check=True)
    segs.append(out); tl[name] = [round(t, 3), round(t + d, 3)]; t += d
last = SH[-1][1] + SH[-1][2] - 1 / 30
out = os.path.join(ROOT, "edit", "segs", "hold.mp4")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{last:.3f}", "-i", AR, "-vf", f"trim=end_frame=1,setpts=PTS-STARTPTS,fps=30,tpad=stop_mode=clone:stop_duration={HOLD + 1}",
                "-frames:v", str(round(HOLD * 30)), "-an", "-c:v", "libx264", "-crf", "15", "-pix_fmt", "yuv420p", out], check=True)
segs.append(out); tl["hold"] = [round(t, 3), round(t + HOLD, 3)]; t += HOLD
open(os.path.join(ROOT, "edit", "segs", "list.txt"), "w").write("".join(f"file '{s}'\n" for s in segs))
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(ROOT, "edit", "segs", "list.txt"), "-c", "copy", os.path.join(ROOT, "assets", "intro.mp4")], check=True)
# voice: each shot's own sound with short fades, silence under the hold
fc, ins = [], []
for i, (name, a, d) in enumerate(SH):
    ins += ["-ss", f"{a:.3f}", "-t", f"{d:.3f}", "-i", VO]
    fc.append(f"[{i}:a]afade=t=in:d=0.03,afade=t=out:st={d - 0.08:.3f}:d=0.08[a{i}]")
fc.append("".join(f"[a{i}]" for i in range(len(SH))) + f"concat=n={len(SH)}:v=0:a=1,apad=whole_dur={t:.3f}[o]")
subprocess.run(["ffmpeg", "-v", "error", "-y"] + ins + ["-filter_complex", ";".join(fc), "-map", "[o]", "-t", f"{t:.3f}", "-ar", "48000", "-ac", "2", os.path.join(ROOT, "assets", "voice.wav")], check=True)
tl["_total"] = round(t, 3)
json.dump(tl, open(os.path.join(ROOT, "edit", "timeline.json"), "w"), indent=1)
print(tl)

# index.html
items = [  # (id, html, class, top, t0, t1)
    ("c0", '<div class="n">ONLINE CLASS · DEMO</div><div class="t">Takeaway terlalu panjang?</div>', "chap", 190, 0.0, tl["hold"][0] - 0.25),
    ("s0", "<span class='k'>1</span>Drill hanger: rasa pressure", "step", 322, 0.35, tl["hold"][0] - 0.25),
    ("s1", "<span class='k'>2</span>Drill kerusi: pusing hip", "step", 392, tl["kerusi"][0] + 0.1, tl["hold"][0] - 0.25),
    ("s2", "<span class='k'>3</span>Training aid: in position", "step last", 462, tl["aid"][0] + 0.1, tl["hold"][0] - 0.25),
    ("e0", '<div class="n">ONLINE CLASS</div><div class="t">3 drill takeaway, buat kat rumah</div>', "chap endc", 190, tl["hold"][0] - 0.25, t),
]
html_items, data = [], []
for iid, h, cls, top, t0, t1 in items:
    vis = " opacity:1;" if t0 < 0.2 else ""
    html_items.append(f'<div id="{iid}" class="ov {cls}" style="top:{top}px;{vis}">{h}</div>')
    data.append({"id": iid, "t0": round(t0, 3), "t1": round(t1, 3)})
tpl = open(os.path.join(P, "tools", "index.template.html")).read()
tpl = tpl.replace('src="assets/aroll_studio.mp4"', 'src="assets/intro.mp4"').replace(".step.last { border-radius: 0 0 10px 10px; }",
      ".step.last { border-radius: 0 0 10px 10px; }\n      .chap.endc { border-radius: 10px; }")
tpl = tpl.replace("/* \"Class Notes\" (online-class demo, kept quiet on purpose):", "/* \"Class Notes\" (10 s story intro of the online-class demo):")
sfx = [(0.04, "3005.mp3", 0.3), (0.38, "2568.mp3", 0.25), (tl["kerusi"][0] + 0.12, "2568.mp3", 0.25), (tl["aid"][0] + 0.12, "2568.mp3", 0.25), (tl["hold"][0] - 0.23, "3005.mp3", 0.3)]
peak = {"3005.mp3": 0.03, "2568.mp3": 0.0}; ln = {"3005.mp3": 0.17, "2568.mp3": 0.12}
audio = [f'      <audio data-hf-id="hf-voice" id="voice" class="clip" src="assets/voice.wav" data-start="0" data-duration="{t}" data-track-index="10" data-volume="1" data-audio-group="voiceover"></audio>']
for k, (b, f, v) in enumerate(sfx):
    audio.append(f'      <audio data-hf-id="hf-s{k:02d}" id="sfx-{k:02d}" class="clip" src="assets/sfx/{f}" data-start="{max(0, b - peak[f]):.3f}" data-duration="{ln[f]}" data-track-index="{12 + k % 3}" data-volume="{v}" data-audio-group="sfx"></audio>')
out = (tpl.replace("{{TOTAL}}", str(t)).replace("{{ITEMS}}", "\n      ".join(html_items)).replace("{{AUDIO}}", "\n".join(audio))
          .replace("{{CONSTS}}", json.dumps({"ITEMS": data, "TOTAL": t})))
open(os.path.join(ROOT, "index.html"), "w").write(out)
print("index.html written")
