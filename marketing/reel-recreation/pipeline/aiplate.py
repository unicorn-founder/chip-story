"""Bring Nano Banana's clean stills back into the pipeline.

The model returns a repainted frame that is close to, but not exactly, the input (different
size, slight drift). Register it to the input still with SIFT matched only *outside* the
areas it repainted, warp it onto the input, then map it from the segment's output framing
back into global table coordinates. clean.py uses it only inside the masks."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import *
work, dl = sys.argv[1], sys.argv[2]
sift = cv2.SIFT_create(6000); bf = cv2.BFMatcher()
for name in sys.argv[3:]:
    inp = cv2.imread(f"{work}/ai/in_{name}.jpg")
    ai = cv2.resize(cv2.imread(f"{dl}/{name}/out.png"), (W, H), interpolation=cv2.INTER_AREA)
    C = crop_matrix(FRAMING[name])
    # don't match inside the repainted areas
    keep = np.full((H, W), 255, np.uint8)
    pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.array(BOARD_POLY, np.int32)], 1)
    cv2.rectangle(pm, HOLE_BOX[:2], HOLE_BOX[2:], 1, -1); cv2.rectangle(pm, SHOWN_BOX[:2], SHOWN_BOX[2:], 1, -1)
    pm = cv2.dilate(cv2.warpPerspective(pm, C, (W, H)), np.ones((61, 61), np.uint8))
    keep[pm > 0] = 0
    ka, da = sift.detectAndCompute(cv2.cvtColor(ai, cv2.COLOR_BGR2GRAY), keep)
    ki, di = sift.detectAndCompute(cv2.cvtColor(inp, cv2.COLOR_BGR2GRAY), keep)
    m = [x for x, y in bf.knnMatch(da, di, k=2) if x.distance < 0.7 * y.distance]
    pa = np.float32([ka[x.queryIdx].pt for x in m]); pi = np.float32([ki[x.trainIdx].pt for x in m])
    Hm, inl = cv2.findHomography(pa, pi, cv2.RANSAC, 2.5)
    reg = cv2.warpPerspective(ai, Hm, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    err = np.median(np.linalg.norm(cv2.perspectiveTransform(pa[inl.ravel() == 1][None], Hm)[0] - pi[inl.ravel() == 1], axis=1))
    glob = cv2.warpPerspective(reg, np.linalg.inv(C), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    cv2.imwrite(f"{work}/ai/plate_{name}.png", glob)
    print(f"{name}: {int(inl.sum())} inliers, median residual {err:.2f}px")
