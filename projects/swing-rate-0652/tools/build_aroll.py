#!/usr/bin/env python3
"""Rate this swing (IMG_0652, owner: "rate fault of this swing" → "ya" to a Card Grade style video). iPhone 1920x1080 HEVC 60 fps, rotated -90
-> upright 1080x1920, rear-oblique angle on a tee, no speech. Builds assets/aroll.mp4 + assets/voice.wav (real sound) + edit/timeline.json.
Key frames (60 fps strips): address 0.85, takeaway ~1.05, top 1.62, impact 1.925 (sound peak 1.935), finish 2.30.
Run from the project folder: python3 tools/build_aroll.py
"""
import json, os, subprocess, sys, wave
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, ".src", "IMG_0652.MOV")
SEG = os.path.join(ROOT, "edit", "segs")
FPS, SR = 30, 48000
TOP, IMP, FIN, SND = 1.62, 1.925, 2.30, 1.935
EDL = [
    dict(name="hook", a=IMP - 0.45, b=IMP, speed=0.5, strike=True),
    dict(name="hookfz", a=IMP, kind="freeze", dur=1.6),
    dict(name="full", a=0.70, b=2.55, own=True),
    dict(name="topfz", a=TOP, kind="freeze", dur=2.6),
    dict(name="down", a=TOP, b=IMP, speed=0.5, strike=True),
    dict(name="impfz", a=IMP, kind="freeze", dur=3.8),
    dict(name="tempo", a=0.90, b=FIN, own=True),
    dict(name="finfz", a=FIN, kind="freeze", dur=2.2),
    dict(name="slab", a=TOP, kind="freeze", dur=5.4),
    dict(name="end", a=FIN, kind="freeze", dur=3.0),
]
SC = "scale=1080:1920:flags=lanczos,setsar=1"


def dur(s): return s["dur"] if s.get("kind") == "freeze" else (s["b"] - s["a"]) / s.get("speed", 1.0)
def frames(d): return int(round(d * FPS))


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: print(" ".join(cmd)); print(r.stderr[-2500:]); sys.exit(1)


def build(i, s):
    out = os.path.join(SEG, f"{i:02d}_{s['name']}.mp4"); n = frames(dur(s))
    if s.get("kind") == "freeze":
        vf = f"trim=end_frame=1,setpts=PTS-STARTPTS,fps={FPS},tpad=stop_mode=clone:stop_duration={s['dur'] + 1},{SC}"
        cmd = ["ffmpeg", "-v", "error", "-y", "-ss", f"{s['a']:.3f}", "-i", SRC, "-vf", vf]
    else:
        cmd = ["ffmpeg", "-v", "error", "-y", "-ss", f"{s['a']:.3f}", "-t", f"{s['b'] - s['a'] + 0.3:.3f}", "-i", SRC, "-vf", f"setpts=PTS/{s.get('speed', 1.0)},fps={FPS},{SC}"]
    run(cmd + ["-frames:v", str(n), "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "14", "-pix_fmt", "yuv420p",
                 "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-g", "15", out])  # iPhone HLG tagged SDR: HDR auto-promotion composites video over the overlays)
    return out


def main():
    os.makedirs(SEG, exist_ok=True); os.makedirs(os.path.join(ROOT, "assets"), exist_ok=True)
    t, tl = 0.0, {}
    for s in EDL:
        d = frames(dur(s)) / FPS; tl[s["name"]] = [round(t, 3), round(t + d, 3)]; t += d
    tl["_total"] = round(t, 3)
    tl["_imp_full"] = round(tl["full"][0] + (IMP - 0.70), 3); tl["_top_full"] = round(tl["full"][0] + (TOP - 0.70), 3)
    tl["_tempo"] = {"start": round(tl["tempo"][0] + (1.05 - 0.90), 3), "top": round(tl["tempo"][0] + (TOP - 0.90), 3), "imp": round(tl["tempo"][0] + (IMP - 0.90), 3)}
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(3) as ex: res = list(ex.map(lambda p: build(*p), list(enumerate(EDL))))
    open(os.path.join(SEG, "list.txt"), "w").write("".join(f"file '{p}'\n" for p in res))
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(SEG, "list.txt"), "-c", "copy", os.path.join(ROOT, "assets", "aroll.mp4")])
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", SRC, "-map", "0:a:0", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True).stdout
    X = np.frombuffer(raw, np.float32).copy()
    buf = np.zeros(int((t + 0.5) * SR), np.float32)
    def place(a, b, at, g=1.0, fade=0.02):
        x = X[int(a * SR):int(b * SR)].copy(); f = int(fade * SR)
        if len(x) > 2 * f: x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f)
        i = int(at * SR); x = x[:max(0, len(buf) - i)]; buf[i:i + len(x)] += x * g
    for s in EDL:
        T = tl[s["name"]][0]
        if s.get("own"): place(s["a"], s["b"], T)
        if s.get("strike"):
            imp_film = T + (IMP - s["a"]) / s["speed"]
            place(SND - 0.03, SND + 0.6, imp_film + 1 / FPS - 0.03, 0.95, 0.004)
    rawp = os.path.join(ROOT, "edit", "voice_raw.wav")
    with wave.open(rawp, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(buf, -1, 1) * 32767).astype(np.int16).tobytes())
    run(["ffmpeg", "-v", "error", "-y", "-i", rawp, "-af", "highpass=f=70,acompressor=threshold=-24dB:ratio=2.5:attack=4:release=150:makeup=2,loudnorm=I=-16:TP=-2:LRA=11",
         "-ar", str(SR), "-ac", "2", os.path.join(ROOT, "assets", "voice.wav")])
    json.dump(tl, open(os.path.join(ROOT, "edit", "timeline.json"), "w"), indent=1)
    print(tl)


if __name__ == "__main__":
    main()
