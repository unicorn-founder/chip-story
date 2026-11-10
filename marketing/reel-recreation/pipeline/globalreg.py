"""Register every segment's reference plate onto one global reference (the shove plate),
then find the 9:16 output window that every frame of every table segment covers."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import SEGMENTS, W, H
work = sys.argv[1]
d = json.load(open(f"{work}/stab.json"))
GLOBAL = "shove"
sift = cv2.SIFT_create(4000)
def feats(name):
    g = cv2.cvtColor(cv2.imread(f"{work}/plate_{name}.png"), cv2.COLOR_BGR2GRAY)
    return sift.detectAndCompute(g, None)
kg, dg = feats(GLOBAL)
bf = cv2.BFMatcher()
out = {}
for name, a, b in SEGMENTS:
    if name == 'intro': continue  # a separate handheld close-up
    if name == GLOBAL: A = np.eye(3); n = -1
    else:
        k, dsc = feats(name)
        m = [x for x, y in bf.knnMatch(dsc, dg, k=2) if x.distance < 0.7 * y.distance]
        p0 = np.float32([k[x.queryIdx].pt for x in m]); p1 = np.float32([kg[x.trainIdx].pt for x in m])
        A2, inl = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=3.0)
        A = np.vstack([A2, [0, 0, 1]]); n = int(inl.sum())
    s = np.hypot(A[0, 0], A[1, 0])
    # coverage: intersection of every frame's footprint in global coords (axis-aligned bound)
    xs0, ys0, xs1, ys1 = -1e9, -1e9, 1e9, 1e9
    for m in d[name]["M"]:
        G = A @ np.array(m)
        c = G @ np.array([[0, 0, 1], [W, 0, 1], [W, H, 1], [0, H, 1]], float).T; c = c[:2] / c[2]
        xs0 = max(xs0, max(c[0, 0], c[0, 3])); xs1 = min(xs1, min(c[0, 1], c[0, 2]))
        ys0 = max(ys0, max(c[1, 0], c[1, 1])); ys1 = min(ys1, min(c[1, 2], c[1, 3]))
    out[name] = {"A": A.tolist(), "box": [xs0, ys0, xs1, ys1]}
    print(f"{name:8s} inliers {n:5d} scale {s:.3f} shift {A[0,2]:7.1f},{A[1,2]:7.1f}  covered box x {xs0:6.0f}..{xs1:6.0f} y {ys0:6.0f}..{ys1:6.0f}")
json.dump(out, open(f"{work}/global.json", "w"))
