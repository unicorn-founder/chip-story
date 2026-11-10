"""Register every frame of every table segment directly to the global plate (SIFT +
RANSAC similarity), so the editor's snap-zoom ramps can't make a chained estimate drift.
Writes G[t] (frame -> global) per segment."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import SEGMENTS, FPS, W, H
src, work = sys.argv[1], sys.argv[2]
gl = json.load(open(f"{work}/global.json"))
sift = cv2.SIFT_create(3000)
bf = cv2.BFMatcher()
h = 0.5
def prep(img):
    g = cv2.cvtColor(cv2.resize(img, None, fx=h, fy=h), cv2.COLOR_BGR2GRAY)
    return sift.detectAndCompute(g, None)
kg, dg = prep(cv2.imread(f"{work}/plate_shove.png"))
cap = cv2.VideoCapture(src)
out = {}
for name, a, b in SEGMENTS:
    if name == "intro": continue
    seq = json.load(open(f"{work}/stab.json"))[name]["M"]
    A = np.array(gl[name]["A"])
    i0, i1 = round(a * FPS), round(b * FPS)
    cap.set(cv2.CAP_PROP_POS_FRAMES, i0)
    Gs, ninl = [], []
    for i in range(i1 - i0):
        ok, f = cap.read()
        if not ok: break
        k, d = prep(f)
        m = [x for x, y in bf.knnMatch(d, dg, k=2) if x.distance < 0.7 * y.distance]
        G = None
        if len(m) > 30:
            p0 = np.float32([k[x.queryIdx].pt for x in m]) / h; p1 = np.float32([kg[x.trainIdx].pt for x in m]) / h
            G2, inl = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=3.0)
            if G2 is not None and inl.sum() > 25: G = np.vstack([G2, [0, 0, 1]]); ninl.append(int(inl.sum()))
        if G is None:  # fall back on the chained estimate
            G = A @ np.array(seq[i]); ninl.append(0)
        Gs.append(G)
    out[name] = [g.tolist() for g in Gs]
    print(name, len(Gs), "frames, min inliers", min(ninl), "fallbacks", sum(1 for n in ninl if n == 0))
json.dump(out, open(f"{work}/frames.json", "w"))
