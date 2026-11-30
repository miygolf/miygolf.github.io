#!/usr/bin/env python3
"""Studio background for the online-class demo, keeping the club. RVM (tools/matte.py) mattes the coach well but drops thin things (the club shaft at
the top, parts of the hanger and the training aid). The camera is locked off, so a clean plate of the empty room is built from the frames themselves
(per-pixel median of samples where the matte says "room"), and anything that differs from that plate near the coach (club, hanger, aid) is kept too:
  keep = max(RVM alpha, diff-from-plate mask)   (diff only within 420 px of the coach and only pieces attached to him; on the rug only where brighter than the plate, so his shadow
  on the floor is not kept), per-frame exposure matched to the plate (the backlit window makes the phone's exposure drift).
Then: out = frame * keep + backdrop * (1 - keep), plus a soft contact shadow under the feet.
Usage: python3 tools/composite.py <aroll.mp4> <alpha.mp4> <out.mp4> [--plate edit/plate.png] [--start S --dur D]
"""
import argparse, os, subprocess, sys, time
import numpy as np, cv2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1080, 1920
FLOOR_Y = 1360            # top edge of the rug in the upright frame


def reader(path, gray=False, start=0, dur=0):
    rd = ["-ss", str(start)] + (["-t", str(dur)] if dur else [])
    pf, ch = ("gray", 1) if gray else ("bgr24", 3)
    p = subprocess.Popen(["ffmpeg", "-v", "error"] + rd + ["-i", path, "-f", "rawvideo", "-pix_fmt", pf, "-"], stdout=subprocess.PIPE)
    n = W * H * ch
    while True:
        b = p.stdout.read(n)
        if len(b) < n: break
        yield np.frombuffer(b, np.uint8).reshape(H, W, ch) if ch == 3 else np.frombuffer(b, np.uint8).reshape(H, W)


def build_plate(aroll, alpha, out, step=10):
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (81, 81))
    fr, ms = [], []
    for i, (f, a) in enumerate(zip(reader(aroll), reader(alpha, True))):
        if i % step: continue
        person = cv2.dilate((a > 8).astype(np.uint8), k)
        fr.append(f); ms.append(person)
    fr = np.stack(fr); ms = np.stack(ms).astype(bool)
    plate = np.zeros((H, W, 3), np.uint8); hole = np.zeros((H, W), np.uint8)
    for y0 in range(0, H, 64):
        sl = slice(y0, y0 + 64)
        v = fr[:, sl].astype(np.float32); v[ms[:, sl]] = np.nan
        med = np.nanmedian(v, axis=0)
        hole[sl] = np.isnan(med[..., 0]).astype(np.uint8)
        plate[sl] = np.nan_to_num(med, nan=0).astype(np.uint8)
    if hole.any(): plate = cv2.inpaint(plate, hole * 255, 7, cv2.INPAINT_TELEA)
    cv2.imwrite(out, plate)
    print(f"plate from {len(fr)} frames, {hole.mean() * 100:.2f}% never uncovered (inpainted)")


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("aroll"); ap.add_argument("alpha"); ap.add_argument("out")
    ap.add_argument("--plate", default=os.path.join(ROOT, "edit", "plate.png")); ap.add_argument("--start", type=float, default=0); ap.add_argument("--dur", type=float, default=0)
    ap.add_argument("--plate-only", action="store_true")
    a = ap.parse_args()
    if not os.path.exists(a.plate) or a.plate_only:
        build_plate(a.aroll, a.alpha, a.plate)
        if a.plate_only: return
    plate = cv2.imread(a.plate).astype(np.float32)
    bg = cv2.cvtColor(cv2.imread(os.path.join(ROOT, "assets", "backdrop.png")), cv2.COLOR_RGB2BGR) if False else cv2.imread(os.path.join(ROOT, "assets", "backdrop.png")).astype(np.float32)
    yy = np.arange(H)[:, None]
    wall = (yy < FLOOR_Y).astype(np.float32) * np.ones((1, W), np.float32)
    k_near = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (841, 841))
    k_bgsafe = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (61, 61))
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "30", "-i", "-",
                            "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709",
                            "-colorspace", "bt709", a.out], stdin=subprocess.PIPE)
    t0, n = time.time(), 0
    for f, al in zip(reader(a.aroll, False, a.start, a.dur), reader(a.alpha, True, a.start, a.dur)):
        F = f.astype(np.float32); A = al.astype(np.float32) / 255.0
        small = cv2.resize((al > 8).astype(np.uint8), (W // 4, H // 4), interpolation=cv2.INTER_NEAREST)
        near = cv2.resize(cv2.dilate(small, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (211, 211))), (W, H), interpolation=cv2.INTER_NEAREST).astype(bool)
        bgsafe = ~cv2.dilate((al > 8).astype(np.uint8), k_bgsafe).astype(bool)
        # exposure match: per-channel gain of frame vs plate on confirmed room pixels (wall area)
        sel = bgsafe & (yy < FLOOR_Y).repeat(W, 1)
        g = np.median(F[sel] / np.maximum(plate[sel], 4.0), axis=0) if sel.sum() > 5000 else np.ones(3, np.float32)
        P = np.clip(plate * g, 0, 255)
        d = F - P
        D = np.abs(d).max(axis=2)
        bright = d.mean(axis=2)
        m_wall = np.clip((D - 44) / 30, 0, 1)                                        # curtains sway: a higher bar on the wall
        m_floor = np.clip((D - 26) / 30, 0, 1)
        thin = m_floor - cv2.morphologyEx(m_floor, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)))
        m_floor = np.maximum(thin, m_floor * np.clip((bright - 20) / 25, 0, 1))      # rug: thin things (shaft) or brighter (club head), not his broad shadow
        m = np.where(yy < FLOOR_Y, m_wall, m_floor)
        m *= near
        mb = (m > 0.35).astype(np.uint8)
        cnt, lab, stats, _ = cv2.connectedComponentsWithStats(mb, 8)
        # keep only pieces attached to the coach (club in his hands, hanger on his arm, the aid): the curtains sway and the window light
        # flickers, and those patches float free of him
        touch = cv2.dilate((al > 40).astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
        att = np.bincount(lab[touch & (mb > 0)], minlength=cnt) > 0
        keepc = np.zeros(cnt, bool); keepc[1:] = (stats[1:, cv2.CC_STAT_AREA] >= 80) & att[1:]
        m = m * keepc[lab]
        m = cv2.GaussianBlur(cv2.dilate(m, np.ones((3, 3), np.uint8)), (5, 5), 0)
        K = np.maximum(A, m)[..., None]
        # contact shadow under the feet
        ys, xs = np.nonzero(al[FLOOR_Y - 200:] > 128)
        out = bg.copy()
        if len(ys):
            fy = FLOOR_Y - 200 + ys.max(); fx0, fx1 = np.percentile(xs, [3, 97])
            sh = np.zeros((H, W), np.float32)
            cv2.ellipse(sh, (int((fx0 + fx1) / 2), int(fy - 6)), (int((fx1 - fx0) / 2 + 60), 26), 0, 0, 360, 1.0, -1)
            sh = cv2.GaussianBlur(sh, (0, 0), 18) * 0.55
            out *= (1 - sh[..., None])
        out = F * K + out * (1 - K)
        enc.stdin.write(np.clip(out, 0, 255).astype(np.uint8).tobytes())
        n += 1
        if n % 300 == 0: print(f"  {n} frames, {(time.time() - t0) / n:.2f} s/frame", flush=True)
    enc.stdin.close(); enc.wait()
    print(f"done {n} frames in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
