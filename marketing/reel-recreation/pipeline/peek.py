"""Dump given source times as global-space frames with a labelled grid: peek.py src work t1 t2 ..."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import SEGMENTS, FPS, W, H
src, work = sys.argv[1], sys.argv[2]
F = json.load(open(f"{work}/frames.json"))
cap = cv2.VideoCapture(src)
ims = []
for t in map(float, sys.argv[3:]):
    name, a = next((n, a) for n, a, b in SEGMENTS if a <= t < b and n in F)
    i = round(t * FPS) - round(a * FPS)
    cap.set(cv2.CAP_PROP_POS_FRAMES, round(t * FPS)); ok, f = cap.read()
    g = cv2.warpPerspective(f, np.array(F[name][i]), (W, H))
    for y in range(0, H, 50): cv2.line(g, (0, y), (W, y), (0, 255, 255) if y % 100 == 0 else (0, 110, 110), 1)
    for x in range(0, W, 50): cv2.line(g, (x, 0), (x, H), (0, 255, 255) if x % 100 == 0 else (0, 110, 110), 1)
    for y in range(0, H, 100): cv2.putText(g, str(y), (3, y - 3), 0, 0.8, (0, 255, 0), 2)
    for x in range(100, W, 100): cv2.putText(g, str(x), (x + 3, 30), 0, 0.8, (0, 255, 0), 2)
    cv2.putText(g, f"t={t}", (400, 1880), 0, 1.5, (0, 0, 255), 3)
    ims.append(g)
cv2.imwrite(f"{work}/peek.jpg", cv2.resize(np.hstack(ims), None, fx=0.5, fy=0.5))
