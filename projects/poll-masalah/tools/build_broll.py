#!/usr/bin/env python3
"""MIY GOLF poll "Masalah golf kau yang mana satu?" rebuilt with B-roll (owner: "kau guna semua detail ni jadikan video poll utk tiktok / ig").
Builds assets/broll.mp4 (one continuous 1080x1920 30 fps background) + assets/strikes.wav (the real strike sounds) + edit/timeline.json.

Each problem gets the owner's own footage that shows exactly that problem (no licence question at all); two aerials come from Coverr
(Coverr License: free, commercial use OK, no attribution required):
  hook   Coverr "Friends playing golf" (aerial: green + bunkers)            .src/stock/coverr-friends-playing-golf-8856.mp4
  1 Slice    early-extension IMG_0448 first swing (impact 15.783)          + a drawn slice tracer in the edit
  2 Fat/Thin coach-duff clip2 (the duff: a chunk of turf flies, impact 22.15)
  3 Chip     chipup-checklist clip1 (chip, impact 19.22)
  4 Bunker   bunker-skrip demo_top_n_skull (ball stays in the bunker, impact 8.43)
  5 3-putt   bunker-nyaris clip1 (ball rolls past the cup, 22.83-22.90)
  6 Driver   Coverr "Muriwai Golf Course in New Zealand" (fairway aerial)  .src/stock/coverr-muriwai-golf-course-in-new-zealand-9942.mp4
  CTA        Coverr "Friends playing golf" again (slow)
Run from the project folder: python3 tools/build_broll.py
"""
import json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.dirname(ROOT)
FPS, SR = 30, 48000
SEG = os.path.join(ROOT, "edit", "segs")
CV_AERIAL = os.path.join(ROOT, ".src", "stock", "coverr-friends-playing-golf-8856.mp4")
CV_FAIRWAY = os.path.join(ROOT, ".src", "stock", "coverr-muriwai-golf-course-in-new-zealand-9942.mp4")
T0, STEP, HOLD_LIST = 3.6, 1.75, 1.2          # list: item i appears at T0 + i*STEP; full list held HOLD_LIST s; then the CTA
CTA = 5.6

# (name, src, src start, duration, impact offset in the segment or None, own-sound window around the impact)
ITEMS = [
    ("slice", os.path.join(P, "early-extension", ".src", "IMG_0448.MOV"), 15.783 - 0.65, STEP, 0.65),
    ("fat", os.path.join(P, "coach-duff", ".src", "clip2.mov"), 22.15 - 0.65, STEP, 0.65),
    ("chip", os.path.join(P, "chipup-checklist", ".src", "clip1.mov"), 19.22 - 0.65, STEP, 0.65),
    ("bunker", os.path.join(P, "bunker-skrip", ".src", "demo_top_n_skull.MOV"), 8.43 - 0.65, STEP, 0.65),
    ("putt", os.path.join(P, "bunker-nyaris", ".src", "clip1.mov"), 21.70, STEP, None),
    ("driver", CV_FAIRWAY, 1.5, STEP + HOLD_LIST, None),
]
SND = {"slice": 15.80, "fat": 22.166, "chip": 19.24, "bunker": 8.43}      # strike sound peaks in the sources


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: print(" ".join(cmd)); print(r.stderr[-2500:]); sys.exit(1)


def seg(name, src, a, d, landscape=False, slow=1.0):
    out = os.path.join(SEG, f"{name}.mp4"); n = round(d * FPS)
    if landscape:   # 16:9 aerial -> centre 9:16 crop with a slow push-in
        vf = (f"setpts=PTS/{slow},fps={FPS},crop=ih*9/16:ih:(iw-ih*9/16)/2:0,scale=1188:2112:flags=lanczos,"
              f"zoompan=z='1+0.06*on/{n}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=1080x1920:fps={FPS},setsar=1")
    else:
        vf = f"fps={FPS},scale=1080:1920:flags=lanczos,setsar=1"
    run(["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.3f}", "-t", f"{d / slow + 0.4:.3f}", "-i", src, "-vf", vf, "-frames:v", str(n), "-an",
         "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", out])
    return out


def main():
    os.makedirs(SEG, exist_ok=True)
    parts, tl, t = [], {}, 0.0
    parts.append(seg("hook", CV_AERIAL, 0.5, T0, landscape=True)); tl["hook"] = [0.0, T0]; t = T0
    for name, src, a, d, imp in ITEMS:
        parts.append(seg(name, src, a, d, landscape=(src == CV_FAIRWAY)))
        tl[name] = [round(t, 3), round(t + d, 3)]
        if imp is not None: tl[name].append(round(t + imp, 3))
        t += d
    parts.append(seg("cta", CV_AERIAL, 6.0, CTA, landscape=True, slow=0.6)); tl["cta"] = [round(t, 3), round(t + CTA, 3)]; t += CTA
    open(os.path.join(SEG, "list.txt"), "w").write("".join(f"file '{p}'\n" for p in parts))
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(SEG, "list.txt"), "-c", "copy", os.path.join(ROOT, "assets", "broll.mp4")])
    # real strike sounds (impact -0.05 .. +0.55), the putt's roll past the cup kept low
    buf = np.zeros(int((t + 0.5) * SR), np.float32)
    def load(src, a, b):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", src, "-map", "0:a:0", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                             capture_output=True).stdout
        x = np.frombuffer(raw, np.float32).copy(); f = int(0.006 * SR)
        if len(x) > 2 * f: x[:f] *= np.linspace(0, 1, f); x[-int(0.12 * SR):] *= np.linspace(1, 0, int(0.12 * SR))
        return x
    for name, src, a, d, imp in ITEMS:
        if name in SND:
            x = load(src, SND[name] - 0.05, SND[name] + 0.55)
            at = tl[name][0] + (SND[name] - a) + 1 / FPS - 0.05     # sound one frame after the picture
            i = int(at * SR); buf[i:i + len(x)] += x[:len(buf) - i]
    import wave
    rawp = os.path.join(ROOT, "edit", "strikes_raw.wav")
    with wave.open(rawp, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(buf, -1, 1) * 32767).astype(np.int16).tobytes())
    run(["ffmpeg", "-v", "error", "-y", "-i", rawp, "-af", "highpass=f=70,acompressor=threshold=-26dB:ratio=3:attack=2:release=120:makeup=4,loudnorm=I=-15:TP=-2:LRA=11", "-ar", str(SR), "-ac", "2", os.path.join(ROOT, "assets", "strikes.wav")])
    tl["_total"] = round(t, 3); tl["_T0"] = T0; tl["_STEP"] = STEP
    json.dump(tl, open(os.path.join(ROOT, "edit", "timeline.json"), "w"), indent=1)
    print(tl)


if __name__ == "__main__":
    main()
