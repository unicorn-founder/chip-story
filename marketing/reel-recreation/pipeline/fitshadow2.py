"""Second, tight shadow component on top of the broad one (shadow.json), plus a report of
the remaining darkening by distance from the board's edge."""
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
m = np.zeros((H, W), np.float32); cv2.fillPoly(m, [np.array(BOARD_POLY, np.int32)], 1)
def comp(dx, dy, sig): return cv2.GaussianBlur(cv2.warpAffine(m, np.float32([[1, 0, dx], [0, 1, dy]]), (W, H)), (0, 0), sig)
p = json.load(open(f"{work}/shadow.json"))
s1 = p["board"]["s"] * comp(p["board"]["dx"], p["board"]["dy"], p["board"]["sigma"])
dist = cv2.distanceTransform((1 - m).astype(np.uint8), cv2.DIST_L2, 5)
zone = (dist > 3) & (dist < 160) & felt & (np.arange(H)[:, None] < 1230)
ratio = la / np.maximum(lb, 1)
best = None
for dx, dy, sig in itertools.product(range(-24, 13, 4), range(0, 41, 4), [3, 5, 8, 12, 16]):
    sh = comp(dx, dy, sig)
    # multiplicative: ratio ≈ (1 - s1) * (1 - s2*sh)
    t = ratio[zone] / (1 - s1[zone]); x = sh[zone]
    if (x > 0.05).sum() < 200: continue
    s2 = float(np.clip(np.sum((1 - t) * x) / np.sum(x * x), 0, 0.9))
    err = np.median(np.abs(t - (1 - s2 * x)))
    if best is None or err < best[0]: best = (err, dx, dy, s2, sig)
print("tight component: err %.4f dx %d dy %d strength %.2f sigma %d" % best)
p["board2"] = dict(dx=best[1], dy=best[2], s=best[3], sigma=best[4])
s2 = best[3] * comp(best[1], best[2], best[4])
fixed = ratio / ((1 - s1) * (1 - s2))
for d0, d1 in [(3, 15), (15, 30), (30, 60), (60, 100), (100, 160)]:
    z = zone & (dist >= d0) & (dist < d1)
    print(f"  {d0:3d}-{d1:3d}px from edge: darkening before {1 - np.median(ratio[z]):+.3f}  after {1 - np.median(fixed[z]):+.3f}")
json.dump(p, open(f"{work}/shadow.json", "w"))
