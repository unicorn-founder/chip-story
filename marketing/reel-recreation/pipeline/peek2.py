"""peek2.py src work out.jpg t1 t2 ...: frames at source times, in global coords, with a grid."""
import sys, os, json
import numpy as np, cv2
src, work, outp = sys.argv[1], sys.argv[2], sys.argv[3]
R = json.load(open(f"{work}/reg_all.json")); W, H, FPS = 1080, 1920, 30
def G_at(i):
    for r in R.values():
        if r["i0"] <= i < r["i0"] + len(r["params"]):
            a, b, tx, ty = r["params"][i - r["i0"]]
            return np.array([[a, -b, tx], [b, a, ty], [0, 0, 1]])
cap = cv2.VideoCapture(src); ims = []
for t in map(float, sys.argv[4:]):
    i = round(t * FPS); cap.set(cv2.CAP_PROP_POS_FRAMES, i); ok, f = cap.read()
    g = cv2.warpPerspective(f, G_at(i), (W, H))
    for y in range(0, H, 100): cv2.line(g, (0, y), (W, y), (0, 255, 255), 2); cv2.putText(g, str(y), (3, y - 4), 0, 1.2, (0, 255, 0), 3)
    for x in range(100, W, 100): cv2.line(g, (x, 0), (x, H), (0, 255, 255), 2); cv2.putText(g, str(x), (x + 3, 40), 0, 1.0, (0, 255, 0), 3)
    cv2.putText(g, f"t={t}", (300, 1880), 0, 2.5, (0, 0, 255), 6)
    ims.append(cv2.resize(g, (270, 480)))
rows = [np.hstack(ims[k:k + 8] + [np.zeros_like(ims[0])] * (8 - len(ims[k:k + 8]))) for k in range(0, len(ims), 8)]
cv2.imwrite(outp, np.vstack(rows))
