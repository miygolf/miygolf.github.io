#!/usr/bin/env python3
"""Background replacement for the online-class demo (owner: "tukar background video tu ... bagi cantik sikit, nampak macam premium").
Robust Video Matting (ResNet50, ONNX, recurrent) mattes the coach out of the room frame by frame; he is composited over a studio backdrop
(assets/backdrop.png). Usage: python3 tools/matte.py <in.mp4> <out.mp4 | -> [--alpha-out alpha.mp4] [--start S --dur D] [--dsr 0.25]
(v2 uses it for the alpha only; tools/composite.py adds back the club/hanger RVM drops and builds the final frames)
Model: https://github.com/PeterL1n/RobustVideoMatting (GPL-3.0 code, weights released with it); run locally, not distributed with the video.
"""
import argparse, os, subprocess, sys, time
import numpy as np, onnxruntime as ort

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser(); ap.add_argument("inp"); ap.add_argument("out"); ap.add_argument("--start", type=float, default=0); ap.add_argument("--dur", type=float, default=0)
ap.add_argument("--dsr", type=float, default=0.25); ap.add_argument("--model", default=os.environ.get("RVM_MODEL")); ap.add_argument("--alpha-out")
a = ap.parse_args()
W, H = 1080, 1920
sess = ort.InferenceSession(a.model, providers=["CPUExecutionProvider"])
bg = np.asarray(__import__("PIL.Image", fromlist=["Image"]).open(os.path.join(ROOT, "assets", "backdrop.png")).convert("RGB"), dtype=np.float32) / 255.0
rd = ["-ss", str(a.start)] + (["-t", str(a.dur)] if a.dur else [])
dec = subprocess.Popen(["ffmpeg", "-v", "error"] + rd + ["-i", a.inp, "-vf", "fps=30", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
enc = None if a.out == "-" else subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", "30", "-i", "-",
                        "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709",
                        "-colorspace", "bt709", a.out], stdin=subprocess.PIPE)
aenc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", "30", "-i", "-",
                         "-c:v", "libx264", "-crf", "12", "-preset", "fast", "-pix_fmt", "yuv420p", a.alpha_out], stdin=subprocess.PIPE) if a.alpha_out else None
rec = [np.zeros([1, 1, 1, 1], np.float32)] * 4
dsr = np.array([a.dsr], np.float32)
n, t0 = 0, time.time()
while True:
    buf = dec.stdout.read(W * H * 3)
    if len(buf) < W * H * 3: break
    fr = np.frombuffer(buf, np.uint8).reshape(H, W, 3).astype(np.float32) / 255.0
    src = fr.transpose(2, 0, 1)[None]
    fgr, pha, *rec = sess.run(None, {"src": src, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3], "downsample_ratio": dsr})
    al = pha[0, 0][..., None]
    fg = fgr[0].transpose(1, 2, 0)
    if enc:
        out = fg * al + bg * (1 - al)
        enc.stdin.write((np.clip(out, 0, 1) * 255).astype(np.uint8).tobytes())
    if aenc: aenc.stdin.write((np.clip(al[..., 0], 0, 1) * 255).astype(np.uint8).tobytes())
    n += 1
    if n % 150 == 0: print(f"  {n} frames, {(time.time() - t0) / n:.2f} s/frame", flush=True)
if enc: enc.stdin.close(); enc.wait()
if aenc: aenc.stdin.close(); aenc.wait()
print(f"done {n} frames in {time.time() - t0:.0f} s")
