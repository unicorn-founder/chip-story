"""Continuous version: register every frame of the table footage (5.0s to the full-screen
cutaway, and the win shot) straight to the global plate. Frames that can't be registered
(motion blur, cutaway covering most of the frame) are interpolated from their neighbours."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import FPS, W, H
src, work = sys.argv[1], sys.argv[2]
RANGES = [(5.0, 56.0), (62.0, 66.23)]
sift = cv2.SIFT_create(3000); bf = cv2.BFMatcher(); h = 0.5
def prep(img):
    return sift.detectAndCompute(cv2.cvtColor(cv2.resize(img, None, fx=h, fy=h), cv2.COLOR_BGR2GRAY), None)
kg, dg = prep(cv2.imread(f"{work}/plate_shove.png"))
cap = cv2.VideoCapture(src)
out = {}
for a, b in RANGES:
    i0, i1 = round(a * FPS), min(round(b * FPS), int(cap.get(cv2.CAP_PROP_FRAME_COUNT)))
    cap.set(cv2.CAP_PROP_POS_FRAMES, i0)
    P, ok_ = [], []
    for i in range(i0, i1):
        ok, f = cap.read()
        if not ok: break
        k, d = prep(f); par = None
        if d is not None and len(k) > 50:
            m = [x for x, y in bf.knnMatch(d, dg, k=2) if x.distance < 0.7 * y.distance]
            if len(m) > 30:
                p0 = np.float32([k[x.queryIdx].pt for x in m]) / h; p1 = np.float32([kg[x.trainIdx].pt for x in m]) / h
                G, inl = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=3.0)
                if G is not None and inl.sum() >= 40:
                    par = [G[0, 0], G[1, 0], G[0, 2], G[1, 2]]
        P.append(par); ok_.append(par is not None)
    P2 = np.array([p if p is not None else [np.nan] * 4 for p in P], float)
    idx = np.arange(len(P2)); good = ~np.isnan(P2[:, 0])
    for j in range(4): P2[:, j] = np.interp(idx, idx[good], P2[good, j])
    out[f"{a}"] = {"i0": i0, "params": P2.tolist(), "registered": ok_}
    print(f"{a}-{b}: {len(P2)} frames, {int((~good).sum())} interpolated")
json.dump(out, open(f"{work}/reg_all.json", "w"))
