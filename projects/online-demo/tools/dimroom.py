#!/usr/bin/env python3
"""v2 background, "spotlight studio": the room is kept but sunk into the dark (desaturated, ~25% brightness, cool tint, vignette) with a soft
spotlight on the coach; the coach (RVM alpha, tools/matte.py) stays at full brightness, and so do thin pieces attached to him that differ from the empty-room plate
(edit/plate.png from tools/composite.py --plate-only): the club shaft and the hanger. Nothing is cut out of the picture, so the club, the hanger
and the training aid can never disappear (outside the matte they are only dimmed, never removed) and there are no cut-out artefacts.
Usage: python3 tools/dimroom.py <aroll.mp4> <alpha.mp4> <out.mp4> [--start S --dur D]
"""
import argparse, os, subprocess, time
import numpy as np, cv2

W, H = 1080, 1920
ap = argparse.ArgumentParser(); ap.add_argument("aroll"); ap.add_argument("alpha"); ap.add_argument("out")
ap.add_argument("--start", type=float, default=0); ap.add_argument("--dur", type=float, default=0); ap.add_argument("--level", type=float, default=0.18); ap.add_argument("--plate", default="edit/plate.png")
a = ap.parse_args()


def reader(path, gray=False):
    rd = ["-ss", str(a.start)] + (["-t", str(a.dur)] if a.dur else [])
    pf, ch = ("gray", 1) if gray else ("bgr24", 3)
    p = subprocess.Popen(["ffmpeg", "-v", "error"] + rd + ["-i", path, "-f", "rawvideo", "-pix_fmt", pf, "-"], stdout=subprocess.PIPE)
    n = W * H * ch
    while True:
        b = p.stdout.read(n)
        if len(b) < n: break
        yield np.frombuffer(b, np.uint8).reshape(H, W, ch) if ch == 3 else np.frombuffer(b, np.uint8).reshape(H, W)


yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
vign = np.clip(1.15 - np.sqrt(((xx - 540) / 700) ** 2 + ((yy - 900) / 1100) ** 2), 0.35, 1.0)
tint = np.array([1.10, 1.0, 0.88], np.float32)            # BGR: a touch of cool blue in the dark
enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "30", "-i", "-",
                        "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709",
                        "-colorspace", "bt709", a.out], stdin=subprocess.PIPE)
plate = cv2.imread(a.plate).astype(np.float32)
FLOOR_Y = 1360
OPEN = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
cx, cy, t0, n = 540.0, 1000.0, time.time(), 0
for f, al in zip(reader(a.aroll), reader(a.alpha, True)):
    F = f.astype(np.float32); A0 = cv2.GaussianBlur(al, (0, 0), 3).astype(np.float32) / 255.0
    # thin things attached to him that differ from the empty-room plate (the club shaft at the top, the hanger): kept at full brightness
    bgsafe = ~cv2.dilate((al > 8).astype(np.uint8), np.ones((61, 61), np.uint8)).astype(bool)
    sel = bgsafe & (yy < FLOOR_Y)
    g = np.median(F[sel] / np.maximum(plate[sel], 4.0), axis=0) if sel.sum() > 5000 else np.ones(3, np.float32)
    D = np.abs(F - np.clip(plate * g, 0, 255)).max(axis=2)
    m = np.clip((D - 30) / 30, 0, 1)
    m = m - cv2.morphologyEx(m, cv2.MORPH_OPEN, OPEN)                      # thin only (shaft ~4-8 px), not curtain slabs or his shadow
    mb = (m > 0.3).astype(np.uint8)
    cnt, lab, st, _ = cv2.connectedComponentsWithStats(mb, 8)
    touch = cv2.dilate((al > 40).astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
    att = np.bincount(lab[touch & (mb > 0)], minlength=cnt) > 0
    keep = np.zeros(cnt, bool); keep[1:] = (st[1:, cv2.CC_STAT_AREA] >= 60) & att[1:]
    m = cv2.GaussianBlur(m * keep[lab], (3, 3), 0)
    A = np.maximum(A0, 0.9 * m)[..., None]
    ys, xs = np.nonzero(al[::8, ::8] > 128)
    if len(xs):                                            # spotlight follows him smoothly
        cx = 0.9 * cx + 0.1 * float(xs.mean() * 8); cy = 0.9 * cy + 0.1 * float(ys.mean() * 8)
    spot = np.exp(-(((xx - cx) / 420) ** 2 + ((yy - cy) / 760) ** 2))
    gray = F.mean(axis=2, keepdims=True)
    room = (0.25 * F + 0.75 * gray) * tint * (a.level * vign + 0.22 * spot)[..., None]
    out = F * A + room * (1 - A)
    enc.stdin.write(np.clip(out, 0, 255).astype(np.uint8).tobytes())
    n += 1
    if n % 300 == 0: print(f"  {n} frames, {(time.time() - t0) / n:.2f} s/frame", flush=True)
enc.stdin.close(); enc.wait()
print(f"done {n} frames in {time.time() - t0:.0f} s")
