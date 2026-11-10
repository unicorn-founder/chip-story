"""Put the original's cartoon cut-ins back.

For each partial cut-in, the matte is where the original frame differs from the table as it
looked just before/after the cut-in (a raw median, original graphics included, so the old
board and hole cards never leak through). The cut-in layer is the original frame through the
same transform as the footage, so anything else the matte catches (a moving hand) lines up
exactly. Text callouts the original drew over the cartoons are painted out of the layer.
The full-screen cutaway is the original frame as is.

Writes cutin_rgb.mp4 + cutin_alpha.mp4, one frame per frames_meta.json entry."""
import sys, os, json, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from timeline import *
from segments import BOARD_POLY, HOLE_BOX, SHOWN_BOX, SHOWN_FROM, HOLE_MARGIN
src, work = sys.argv[1], sys.argv[2]
W, H, FPS = 1080, 1920, 30
meta = json.load(open(f"{work}/frames_meta.json"))
R = json.load(open(f"{work}/reg_all.json"))
cap = cv2.VideoCapture(src)

def G_of(i):
    for r in R.values():
        if r["i0"] <= i < r["i0"] + len(r["params"]):
            a, b, tx, ty = r["params"][i - r["i0"]]
            return np.array([[a, -b, tx], [b, a, ty], [0, 0, 1.0]])
def frame(i): cap.set(cv2.CAP_PROP_POS_FRAMES, i); return cap.read()[1]
def glob(i): return cv2.warpPerspective(frame(i), G_of(i), (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
def in_cartoon(t): return any(a <= t < b for a, b, _ in CARTOONS)

def callout_mask(g, rect):
    x0, y0, x1, y1 = rect
    roi = g[y0:y1, x0:x1].astype(int)
    b, gr, r = roi[..., 0], roi[..., 1], roi[..., 2]; mx, mn = roi.max(2), roi.min(2)
    white = (mn > 185) & (mx - mn < 45); green = (gr > 140) & (gr - r > 50) & (gr - b > 50)
    core = (white | green).astype(np.uint8) & cv2.dilate((mx < 70).astype(np.uint8), np.ones((9, 9), np.uint8))
    blobs = cv2.morphologyEx(core, cv2.MORPH_CLOSE, np.ones((15, 25), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(blobs)
    full = (white | green | (mx < 95)).astype(np.uint8)
    m = np.zeros((H, W), np.uint8)
    for k in range(1, n):
        x, y, w, h, _ = st[k]
        if w >= 36 and 14 <= h <= 160 and core[lab == k].sum() >= 90:
            bx0, by0, bx1, by1 = max(0, x - 8), max(0, y - 8), min(full.shape[1], x + w + 12), min(full.shape[0], y + h + 12)
            m[y0 + by0:y0 + by1, x0 + bx0:x0 + bx1] |= full[by0:by1, bx0:bx1]
    return cv2.dilate(m, np.ones((5, 5), np.uint8))

# Callout footprints from the frames around each cut-in where the cartoon isn't in the way.
win_masks = []
for rect, a, b in CALLOUT_WINDOWS:
    if not any(a < c1 and b > c0 for c0, c1, _ in CARTOONS): continue
    u = np.zeros((H, W), np.uint8); n = 0
    for i in range(round(a * FPS), round(b * FPS)):
        if in_cartoon(i / FPS): continue
        u |= callout_mask(glob(i), rect); n += 1
    if n == 0:  # entirely under a cartoon: detect on every frame instead
        for i in range(round(a * FPS), round(b * FPS), 2): u |= callout_mask(glob(i), rect)
    win_masks.append((a, b, u))
print("callout footprints:", len(win_masks))

# Reference "table without cartoon" per cut-in, raw (original graphics included).
refs = []
for c0, c1, rect in CARTOONS:
    idx = [i for i in list(range(round((c0 - 1.4) * FPS), round(c0 * FPS))) + list(range(round(c1 * FPS), round((c1 + 1.4) * FPS)))
           if 5.0 <= i / FPS < TABLE[1] and not in_cartoon(i / FPS)]
    if c0 >= 48.0:  # the slow-roll cut-ins run into the full-screen one: use the moments before
        idx = [i for i in range(round(47.3 * FPS), round(48.8 * FPS))]
    if not idx: idx = [round(TABLE[0] * FPS + 50)]
    ref = np.median(np.stack([glob(i) for i in idx[::2]]), 0).astype(np.float32)
    refs.append(cv2.GaussianBlur(ref, (0, 0), 2.5))
print("references ready")

_board = np.zeros((H, W), np.uint8); cv2.fillPoly(_board, [np.array(BOARD_POLY, np.int32)], 1)
BOARD_SOFT = cv2.GaussianBlur(cv2.dilate(_board, np.ones((15, 15), np.uint8)).astype(np.float32), (0, 0), 5)
def graphic_spots(t):
    m = np.zeros((H, W), np.uint8)
    x0, y0, x1, y1 = HOLE_BOX; cv2.rectangle(m, (x0 - HOLE_MARGIN, y0 - HOLE_MARGIN), (x1 + HOLE_MARGIN, y1), 1, -1)
    if t >= SHOWN_FROM: cv2.rectangle(m, SHOWN_BOX[:2], SHOWN_BOX[2:], 1, -1)
    return m

def matte(g, ref, rect, t, first):
    x0, y0, x1, y1 = rect
    d = np.abs(cv2.GaussianBlur(g.astype(np.float32), (0, 0), 2.5) - ref).mean(2)
    rm = np.zeros((H, W), np.uint8); rm[y0:y1, x0:x1] = 1
    hard = ((d > 30) & (rm > 0)).astype(np.uint8)
    hard = cv2.morphologyEx(hard, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))
    # fill enclosed holes (cartoon interiors that happen to match the felt)
    inv = (1 - hard).astype(np.uint8); ff = inv.copy(); msk = np.zeros((H + 2, W + 2), np.uint8)
    cv2.floodFill(ff, msk, (0, 0), 2)
    hard = np.where(ff == 1, 1, hard).astype(np.uint8)
    hard = cv2.morphologyEx(hard, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    n, lab, st, _ = cv2.connectedComponentsWithStats(hard)
    keep = np.zeros_like(hard)
    for k in range(1, n):
        if st[k][4] >= 1500: keep[lab == k] = 1
    soft = np.clip((d - 14) / 26, 0, 1) * rm
    a = np.maximum(cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 1.5), soft)
    # fade the matte out over the last 24 px inside the rect edge, so the rect never shows
    edge = cv2.GaussianBlur(cv2.erode(rm, np.ones((25, 25), np.uint8)).astype(np.float32), (0, 0), 8)
    a = a * np.maximum(edge, keep.astype(np.float32) * (rm > 0))
    # Never take the old board: ours sits there.
    a *= 1 - BOARD_SOFT
    if first: a[graphic_spots(t).astype(bool)] = 0   # the opening cut-in: graphics still animating in
    return a

enc = ["-c:v", "libx264", "-crf", "12", "-preset", "fast", "-pix_fmt", "yuv420p"]
rgb = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", *enc, f"{work}/cutin_rgb.mp4"], stdin=subprocess.PIPE)
alp = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", *enc, f"{work}/cutin_alpha.mp4"], stdin=subprocess.PIPE)
zero3, zero1 = np.zeros((H, W, 3), np.uint8).tobytes(), np.zeros((H, W), np.uint8).tobytes()
full1 = np.full((H, W), 255, np.uint8).tobytes()
n_cut = 0
for m in meta:
    t = m["t"]; i = round(t * FPS)
    if m["kind"] == "held":                      # full-screen cutaway: the original frame as is
        rgb.stdin.write(frame(i).tobytes()); alp.stdin.write(full1); continue
    hits = [(k, c) for k, c in enumerate(CARTOONS) if c[0] <= t < c[1]]
    if m["kind"] != "table" or not hits:
        rgb.stdin.write(zero3); alp.stdin.write(zero1); continue
    g = glob(i)
    a = np.zeros((H, W), np.float32)
    for k, (c0, c1, rect) in hits: a = np.maximum(a, matte(g, refs[k], rect, t, k == 0))
    lm = np.zeros((H, W), np.uint8)
    for a0, a1, u in win_masks:
        if a0 <= t <= a1: lm |= u
    if 51.3 <= t < 55.9:   # the thin subtitle: white text inside its box
        x0, y0, x1, y1 = (250, 655, 830, 745); roi = g[y0:y1, x0:x1].astype(int)
        wt = ((roi.min(2) > 190) & (roi.max(2) - roi.min(2) < 40)).astype(np.uint8)
        lm[y0:y1, x0:x1] |= cv2.dilate(wt, np.ones((5, 5), np.uint8))
    if CARDS_OVER_CUTIN[0] <= t < CARDS_OVER_CUTIN[1]:
        # the original's K/J sat on top of this cartoon: paint it out; ours goes on top
        x0, y0, x1, y1 = HOLE_BOX
        lm[y0 - HOLE_MARGIN:y1 + 6, x0 - HOLE_MARGIN:x1 + HOLE_MARGIN] = 1
    lm &= (a > 0.05).astype(np.uint8)
    if lm.any():
        ys, xs = np.nonzero(lm); y0, y1, x0, x1 = max(0, ys.min() - 20), ys.max() + 20, max(0, xs.min() - 20), xs.max() + 20
        g[y0:y1, x0:x1] = cv2.inpaint(g[y0:y1, x0:x1], lm[y0:y1, x0:x1] * 255, 7, cv2.INPAINT_TELEA)
    C = np.array(m["C"])
    lay = cv2.warpPerspective(g, C, (W, H), flags=cv2.INTER_CUBIC)
    al = cv2.warpPerspective(a, C, (W, H), flags=cv2.INTER_LINEAR)
    rgb.stdin.write(lay.tobytes()); alp.stdin.write((np.clip(al, 0, 1) * 255).astype(np.uint8).tobytes()); n_cut += 1
rgb.stdin.close(); alp.stdin.close(); rgb.wait(); alp.wait()
print("cut-in frames:", n_cut, "of", len(meta))
