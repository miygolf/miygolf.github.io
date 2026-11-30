#!/usr/bin/env python3
"""Online-class demo (IMG_0543, 3:30, indoors, iPhone 1920x1080 HEVC 59.94 fps rotated -90 -> upright 1080x1920) cleaned into one 30 fps A-roll
(assets/aroll.mp4) + sound (assets/voice.wav). Owner: "kau ejas bagi clean, jangan skip part penting macam starting takeaway, top of backswing".

Rules: real speed only (no speed-ups); (disabled, see TIGHTEN) a pause would be shortened only when it is both quiet (audio < floor + 8 dB) and still (frame-difference motion
under the clip's 35th percentile) for > 0.5 s, keeping 0.20 s after and 0.15 s before; any pause with the body moving (takeaway, backswing, top,
demo moves) stays whole. Pieces below remove only the slips and the camera trips (crop transcripts, large-v3):
  0-2.36       walking back from the phone
  80.62-86.14  "Dia ada, jap." + fetching the hanger (kept: "And then kita kena pakai…" / "Ambil hanger kat rumah ni")
  100.12-104.95 "lengan kanan, eh, lengan kiri, sorry" (the slip; the hanger on the left arm is labelled on screen instead)
  207.12-end   walking up to stop the recording
Run from the project folder:  python3 tools/build_aroll.py [--audio-only]
"""
import json, os, subprocess, sys, wave
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, ".src", "IMG_0543.MOV")
SEG = os.path.join(ROOT, "edit", "segs")
FPS, SR = 30, 48000
PIECES = [(2.36, 80.62), (86.14, 100.12), (104.95, 207.12)]

raw = subprocess.run(["ffmpeg", "-v", "error", "-i", SRC, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True).stdout
X = np.frombuffer(raw, np.float32).copy()
H = int(0.02 * SR)
DB = np.array([20 * np.log10(np.sqrt(np.mean(X[i * H:(i + 1) * H] ** 2)) + 1e-9) for i in range(len(X) // H)])
ATHR = np.percentile(DB, 10) + 8
MOT = np.array(json.load(open(os.path.join(ROOT, "edit", "motion10.json"))))          # 10 fps mean abs frame diff (54x96 gray)
MTHR = np.percentile(MOT, 35)


def quiet_still(t):
    i = int(t / 0.02); m = int(t * 10)
    return DB[i] < ATHR and m < len(MOT) and MOT[max(0, m - 1):m + 2].max() < MTHR


def subsegments(a, b):
    out, cur, t = [], a, a
    while t < b:
        if quiet_still(t):
            u = t
            while u < b and quiet_still(u): u += 0.02
            if u - t > 0.5 and t > a + 0.1 and u < b - 0.05:
                out.append((round(cur, 2), round(t + 0.20, 2))); cur = round(u - 0.15, 2)
            t = u
        else:
            t += 0.02
    out.append((round(cur, 2), b))
    return out


# v1 check: every quiet+still "pause" the rule found was a deliberately held position (setup holds, the top of the backswing with the hanger at
# 118.3 s, the back-view holds at 134-141 s), so nothing is shortened inside the pieces: only the slips/camera trips above are removed.
TIGHTEN = False
SEGS = [dict(name=f"p{k}_{j}", a=a, b=b) for k, (pa, pb) in enumerate(PIECES) for j, (a, b) in enumerate(subsegments(pa, pb) if TIGHTEN else [(pa, pb)])]
SC = "scale=1080:1920:flags=lanczos,setsar=1"


def frames(d): return int(round(d * FPS))


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: print(" ".join(cmd)); print(r.stderr[-3000:]); sys.exit(1)


def build_segment(i, s):
    out = os.path.join(SEG, f"{i:03d}.mp4")
    run(["ffmpeg", "-v", "error", "-y", "-ss", f"{s['a']:.3f}", "-t", f"{s['b'] - s['a'] + 0.3:.3f}", "-i", SRC, "-vf", f"fps={FPS},{SC}",
         "-frames:v", str(frames(s["b"] - s["a"])), "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p",
         "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-g", "15", out])
    return out


def main():
    os.makedirs(SEG, exist_ok=True); os.makedirs(os.path.join(ROOT, "assets"), exist_ok=True)
    t = 0.0; tl = {"segs": []}
    for s in SEGS:
        d = frames(s["b"] - s["a"]) / FPS; tl["segs"].append(dict(s, start=round(t, 4), end=round(t + d, 4))); t += d
    tl["total"] = round(t, 4)
    if "--audio-only" not in sys.argv:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(3) as ex: res = list(ex.map(lambda p: build_segment(*p), list(enumerate(SEGS))))
        open(os.path.join(SEG, "list.txt"), "w").write("".join(f"file '{p}'\n" for p in res))
        run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(SEG, "list.txt"), "-c", "copy", os.path.join(ROOT, "assets", "aroll.mp4")])
    buf = np.zeros(int((t + 0.5) * SR), np.float32)
    for s in tl["segs"]:
        x = X[int(s["a"] * SR):int(s["b"] * SR)].copy(); f = int(0.012 * SR)
        x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f)
        i = int(s["start"] * SR); buf[i:i + len(x)] += x[:len(buf) - i]
    rawp = os.path.join(ROOT, "edit", "voice_raw.wav")
    with wave.open(rawp, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(buf, -1, 1) * 32767).astype(np.int16).tobytes())
    run(["ffmpeg", "-v", "error", "-y", "-i", rawp, "-af", "highpass=f=80,afftdn=nf=-45:nr=6,acompressor=threshold=-24dB:ratio=2.5:attack=8:release=200:makeup=2,loudnorm=I=-16:TP=-2:LRA=11",
         "-ar", str(SR), "-ac", "2", os.path.join(ROOT, "assets", "voice.wav")])
    json.dump(tl, open(os.path.join(ROOT, "edit", "timeline.json"), "w"), indent=1)
    cut = sum(b - a for a, b in PIECES) - t
    print(f"{len(SEGS)} segments, total {t:.1f} s (pieces {sum(b - a for a, b in PIECES):.1f} s, pauses removed {cut:.1f} s)")
    for s in tl["segs"]: print(f"  {s['start']:7.2f}  src {s['a']:.2f}-{s['b']:.2f}")


if __name__ == "__main__":
    main()
