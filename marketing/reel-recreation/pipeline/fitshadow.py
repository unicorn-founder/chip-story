"""Fit the drop shadow the original graphics cast on the felt.

Model: the felt under a shadow is multiplied by (1 - s * blur(shape shifted by dx,dy, sigma)).
Fit (dx, dy, s, sigma) by comparing a plate that has the graphic (shove) with the clean
plate (win shot), on felt pixels only, outside the graphic itself, with a robust error.
Undoing it is a per-pixel gain, so whatever really sits in the shadow (chips, the
betting line) stays."""
import sys, os, json, itertools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import *
work = sys.argv[1]
a = cv2.imread(f"{work}/plate_shove.png").astype(np.float32)
b = cv2.imread(f"{work}/cleanplate.png").astype(np.float32)
la, lb = a.mean(2), b.mean(2)
B, G, R = [b[..., i] for i in range(3)]
felt = (B > G + 15) & (G > R - 10) & (lb < 150) & (np.abs(la - lb) < 40)

def shape(kind):
    m = np.zeros((H, W), np.float32)
    if kind == "board": cv2.fillPoly(m, [np.array(BOARD_POLY, np.int32)], 1)
    else: cv2.rectangle(m, HOLE_BOX[:2], HOLE_BOX[2:], 1, -1)
    return m

res = {}
for kind in ["board"]:
    m = shape(kind)
    zone = (cv2.dilate(m, np.ones((161, 161), np.uint8)) > 0) & (cv2.dilate(m, np.ones((9, 9), np.uint8)) == 0) & felt
    if kind == "board": zone &= np.arange(H)[:, None] < 1230   # keep the ALL IN callout out of the fit
    else: zone &= np.arange(H)[:, None] < 1405                 # and the real card below
    ratio = la[zone] / np.maximum(lb[zone], 1)
    best = (np.median(np.abs(ratio - 1)), 0, 0, 0, 1)
    for dx, dy, sig in itertools.product(range(-90, 1, 6), range(50, 141, 6), [30, 38, 44, 52, 64]):
        M = np.float32([[1, 0, dx], [0, 1, dy]])
        sh = cv2.GaussianBlur(cv2.warpAffine(m, M, (W, H)), (0, 0), sig)[zone]
        ok = sh > 0.05
        if ok.sum() < 200: continue
        # least squares for s in: ratio ≈ 1 - s*sh
        s = float(np.clip(np.sum((1 - ratio) * sh) / np.sum(sh * sh), 0, 0.8))
        err = np.median(np.abs(ratio - (1 - s * sh)))
        if err < best[0]: best = (err, dx, dy, s, sig)
    print(kind, "no-shadow err %.4f" % np.median(np.abs(ratio - 1)), "best err %.4f dx %d dy %d strength %.2f sigma %d" % best)
    res[kind] = dict(dx=best[1], dy=best[2], s=best[3], sigma=best[4])
json.dump(res, open(f"{work}/shadow.json", "w"))
