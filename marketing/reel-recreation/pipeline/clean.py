"""Remove the original edit's graphics from every table segment and lock the camera.

  1. warp each frame into the global table reference (frames.json) — this alone undoes
     the editor's snap zooms, because the reference never moves;
  2. replace the board / hole-card / shown-cards graphics with the same felt from a clean
     plate (the win shot, which has no board graphic), colour-matched per segment and
     feathered;
  3. find text callouts by colour inside known regions and time windows, and inpaint them;
  4. crop to the segment's locked framing and write a lossless-ish clip.
"""
import sys, os, json, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import *

src, work = sys.argv[1], sys.argv[2]
only = sys.argv[3:]  # optional segment names
F = json.load(open(f"{work}/frames.json"))
cap = cv2.VideoCapture(src)

def frames_of(name):
    a, b = next((a, b) for n, a, b in SEGMENTS if n == name)
    i0 = round(a * FPS); cap.set(cv2.CAP_PROP_POS_FRAMES, i0)
    for i, G in enumerate(F[name]):
        ok, f = cap.read()
        if not ok: return
        yield (i0 + i) / FPS, cv2.warpPerspective(f, np.array(G), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

def label_mask(g, t, name):
    m = np.zeros((H, W), np.uint8)
    for seg, (x0, y0, x1, y1), t0, t1 in LABELS:
        if seg != name or not (t0 <= t <= t1): continue
        roi = g[y0:y1, x0:x1].astype(int)
        b, gr, r = roi[..., 0], roi[..., 1], roi[..., 2]
        mx, mn = roi.max(2), roi.min(2)
        white = (mn > 185) & (mx - mn < 45)
        green = (gr > 140) & (gr - r > 50) & (gr - b > 50)
        dark = mx < 70
        core = (white | green).astype(np.uint8)
        # a callout is light fill wrapped in a heavy dark outline: keep light pixels near dark ones
        near_dark = cv2.dilate(dark.astype(np.uint8), np.ones((9, 9), np.uint8))
        core &= near_dark
        blobs = cv2.morphologyEx(core, cv2.MORPH_CLOSE, np.ones((15, 25), np.uint8))
        n, lab, st, _ = cv2.connectedComponentsWithStats(blobs)
        keep = np.zeros_like(core)
        for k in range(1, n):
            x, y, w, h, area = st[k]
            if w >= 36 and 14 <= h <= 160 and core[lab == k].sum() >= 90:
                keep[lab == k] = 1
        # Evidence came from the outline; the mask is every light or dark pixel of each callout box.
        lum = roi.mean(2)
        full = (white | green | (mx < 95) | (lum < 0.82 * np.median(lum))).astype(np.uint8)
        for k in range(1, n):
            if not keep[lab == k].any(): continue
            x, y, w, h = st[k][:4]
            # the drop shadow sits below and to the side of the text: give the box more room there
            bx0, by0, bx1, by1 = max(0, x - 20), max(0, y - 14), min(full.shape[1], x + w + 26), min(full.shape[0], y + h + 26)
            m[y0 + by0:y0 + by1, x0 + bx0:x0 + bx1] |= full[by0:by1, bx0:bx1]
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
    return m

def static_mask(t):
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.array(BOARD_POLY, np.int32)], 1)
    return m

def inpaint(g, m, radius=6):
    ys, xs = np.nonzero(m)
    if not len(ys): return g
    pad = 24
    y0, y1, x0, x1 = max(0, ys.min() - pad), min(H, ys.max() + pad), max(0, xs.min() - pad), min(W, xs.max() + pad)
    g = g.copy()
    g[y0:y1, x0:x1] = cv2.inpaint(g[y0:y1, x0:x1], m[y0:y1, x0:x1] * 255, radius, cv2.INPAINT_TELEA)
    return g

# ── Clean plate: the win shot, with its own WIN callout excluded per frame ──
plate_path = f"{work}/cleanplate.png"
if not os.path.exists(plate_path):
    stack, masks = [], []
    for t, g in frames_of("win"):
        mk = label_mask(g, t, "win")
        if t >= 62.7: cv2.rectangle(mk, (150, 850), (940, 1010), 1, -1)
        stack.append(g); masks.append(mk)
    S = np.stack(stack).astype(np.float32); M = np.stack(masks).astype(bool)
    S[M] = np.nan
    plate = np.nanmedian(S, 0)
    holes = np.isnan(plate[..., 0]).astype(np.uint8)
    plate = np.nan_to_num(plate).astype(np.uint8)
    plate = inpaint(plate, holes, 9)
    cv2.imwrite(plate_path, plate)
plate = cv2.imread(plate_path).astype(np.float32)

def felt_mask(img):
    b, g, r = [img[..., i].astype(np.float32) for i in range(3)]
    return (b > g + 12) & (g > r - 12) & (img.mean(2) < 160)

def scrub_plate(pl):
    """Inside the board area, paint out blobs that aren't felt (the win shot's mucked cards and
    the dealer's sleeve). Thin things — the printed betting line — survive the opening."""
    pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.array(BOARD_POLY, np.int32)], 1)
    pm[:790] = 0
    blobs = (~felt_mask(pl)).astype(np.uint8) & pm
    blobs = cv2.morphologyEx(blobs, cv2.MORPH_OPEN, np.ones((11, 11), np.uint8))
    blobs = cv2.dilate(blobs, np.ones((9, 9), np.uint8))
    return inpaint(pl, blobs, 15)

plate = scrub_plate(plate.astype(np.uint8)).astype(np.float32)
GL = json.load(open(f"{work}/global.json"))

def segment_median(name):
    fr = [np.clip(g * SHADOW_GAIN, 0, 255).astype(np.uint8) for i, (t, g) in enumerate(frames_of(name)) if i % 3 == 0]
    return np.median(np.stack(fr), 0).astype(np.uint8)

def segment_patch(name):
    """Nano Banana's repaint of this segment (ai/plate_<name>.png, already in global coords),
    Poisson-blended into the segment's own median so it takes that segment's exact light
    at every point of the border."""
    med = segment_median(name)
    ai = cv2.imread(f"{work}/ai/plate_{name}.png")
    pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.array(BOARD_POLY, np.int32)], 255)
    x0, y0, x1, y1 = HOLE_BOX
    cv2.rectangle(pm, (x0 - HOLE_MARGIN, y0 - HOLE_MARGIN), (x1 + HOLE_MARGIN, y1), 255, -1)
    if name == "call": cv2.rectangle(pm, SHOWN_BOX[:2], SHOWN_BOX[2:], 255, -1)
    pm = cv2.dilate(pm, np.ones((21, 21), np.uint8))
    pm[:4], pm[-4:], pm[:, :4], pm[:, -4:] = 0, 0, 0, 0
    x, y, w, h = cv2.boundingRect(pm)
    out = cv2.seamlessClone(ai, med, pm, (x + w // 2, y + h // 2), cv2.NORMAL_CLONE)
    # The model sometimes keeps the hole-card shadow's darker tone. Correct the patch's low
    # frequencies to what the felt around it predicts; detail inside (chips) is kept.
    hz = np.zeros((H, W), np.uint8)
    cv2.rectangle(hz, (x0 - HOLE_MARGIN, y0 - HOLE_MARGIN), (x1 + HOLE_MARGIN, y1), 1, -1)
    lo = cv2.GaussianBlur(out.astype(np.float32), (0, 0), 18)
    target = cv2.inpaint(cv2.GaussianBlur(out, (0, 0), 6), hz * 255, 40, cv2.INPAINT_TELEA).astype(np.float32)
    target = cv2.GaussianBlur(target, (0, 0), 18)
    gain = np.clip(target / np.maximum(lo, 1), 0.7, 1.5)
    wgt = cv2.GaussianBlur(hz.astype(np.float32), (0, 0), 8)[..., None]
    out = np.clip(out * (1 + (gain - 1) * wgt), 0, 255).astype(np.uint8)
    return out.astype(np.float32)

shp = json.load(open(f"{work}/shadow.json"))["board"]
_m = np.zeros((H, W), np.float32); cv2.fillPoly(_m, [np.array(BOARD_POLY, np.int32)], 1)
_sh = cv2.GaussianBlur(cv2.warpAffine(_m, np.float32([[1, 0, shp["dx"]], [0, 1, shp["dy"]]]), (W, H)), (0, 0), shp["sigma"])
SHADOW_GAIN = (1 / (1 - shp["s"] * _sh))[..., None].astype(np.float32)

def hole_fill(g):
    """Inpaint the hole-card graphic without dragging the real card's colour up into it:
    the rows just under the box are swapped for felt while Telea runs."""
    x0, y0, x1, y1 = HOLE_BOX
    tmp = g.copy()
    side = np.concatenate([g[y1:y1 + 30, x0 - 60:x0 - 10].reshape(-1, 3), g[y1:y1 + 30, x1 + 10:x1 + 60].reshape(-1, 3)])
    tmp[y1:y1 + 30, x0:x1] = np.median(side, 0)
    hm = np.zeros((H, W), np.uint8); cv2.rectangle(hm, (x0, y0), (x1, y1), 1, -1)
    out = inpaint(tmp, hm, 9)
    out[y1:y1 + 30, x0:x1] = g[y1:y1 + 30, x0:x1]
    return out

for name in [n for n, a, b in SEGMENTS if n in F and n != "win" and (not only or n in only)] + (["win"] if not only or "win" in only else []):
    C = crop_matrix(FRAMING[name])
    # built before the frame loop: it reads the segment itself
    seg_plate = segment_patch(name) if name != "win" else None
    hm = np.zeros((H, W), np.uint8)
    cv2.rectangle(hm, (HOLE_BOX[0] - HOLE_MARGIN, HOLE_BOX[1] - HOLE_MARGIN), (HOLE_BOX[2] + HOLE_MARGIN, HOLE_BOX[3]), 1, -1)
    pre_reveal, before = None, []
    out = f"{work}/clean_{name}.mp4"
    ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-c:v", "libx264", "-crf", "10", "-preset", "fast", "-pix_fmt", "yuv420p", out], stdin=subprocess.PIPE)
    sc = np.array([np.hypot(G[0][0], G[1][0]) for G in F[name]])
    jump = np.abs(np.diff(sc)) > 0.004
    bad = np.zeros(len(sc), bool); bad[1:] |= jump; bad[:-1] |= jump
    bad = np.convolve(bad, [1, 1, 1], "same") > 0
    # Callouts fade in and out, and per-frame detection misses the faint frames. They hold
    # still in the locked frame, so take each window's union of detections and paint that
    # out for the whole window.
    wins = [(t0, t1) for seg, _, t0, t1 in LABELS if seg == name]
    union = [np.zeros((H, W), np.uint8) for _ in wins]
    if wins:
        for t, g in frames_of(name):
            for k, (t0, t1) in enumerate(wins):
                if t0 <= t <= t1: union[k] |= label_mask(g, t, name)
        union = [cv2.dilate(u, np.ones((5, 5), np.uint8)) for u in union]
    def labels_at(t):
        m = np.zeros((H, W), np.uint8)
        for (t0, t1), u in zip(wins, union):
            if t0 <= t <= t1: m |= u
        for seg, (x0, y0, x1, y1), t0, t1 in GHOSTS:
            if seg == name and t0 <= t <= t1: cv2.rectangle(m, (x0, y0), (x1, y1), 1, -1)
        return m
    # Something moving through the hole-card spot (hero's arm, chips) must stay in front:
    # measure the live frame against the segment's clean plate in a ring around the patch.
    hb = HOLE_BOX
    outer = np.zeros((H, W), np.uint8)
    cv2.rectangle(outer, (hb[0] - HOLE_MARGIN - 50, hb[1] - HOLE_MARGIN - 50), (hb[2] + HOLE_MARGIN + 50, hb[3]), 1, -1)
    ring_sel = (outer & (1 - cv2.dilate(hm, np.ones((9, 9), np.uint8)))).astype(bool)
    tight = np.zeros((H, W), np.uint8); cv2.rectangle(tight, hb[:2], hb[2:], 1, -1)
    busy_prev = False
    kept = []
    for i, (t, g) in enumerate(frames_of(name)):
        if bad[i]: continue
        kept.append(round(t, 4))
        sm = static_mask(t)
        if name != "win":
            g = np.clip(g * SHADOW_GAIN, 0, 255)  # undo the board's drop shadow before matching colour
            diff = np.abs(g[ring_sel] - seg_plate[ring_sel]).mean()
            busy = diff > (14 if busy_prev else 20)   # hysteresis, so it doesn't flicker
            busy_prev = busy
            alpha = cv2.GaussianBlur(cv2.dilate(sm | (0 if busy else hm), np.ones((9, 9), np.uint8)).astype(np.float32), (0, 0), 4)[..., None]
            g = (g * (1 - alpha) + seg_plate * alpha).astype(np.uint8)
            if busy:
                # only the graphic's own footprint, filled from the live pixels around it
                g = inpaint(g, tight, 9)
        if name == "call" and t >= SHOWN_FROM:
            pre_reveal = seg_plate
            sb = np.zeros((H, W), np.float32); cv2.rectangle(sb, SHOWN_BOX[:2], SHOWN_BOX[2:], 1, -1)
            a2 = cv2.GaussianBlur(sb, (0, 0), 6)[..., None]
            g = (g * (1 - a2) + pre_reveal * a2).astype(np.uint8)
        elif name == "call" and i % 3 == 0:
            before.append(g)
        g = inpaint(g, labels_at(t), 9)
        o = cv2.warpPerspective(g, C, (W, H), flags=cv2.INTER_CUBIC)
        ff.stdin.write(o.tobytes())
    ff.stdin.close(); ff.wait()
    json.dump(kept, open(f"{work}/kept_{name}.json", "w"))
    print("wrote", out, len(kept), "frames, dropped", int(bad.sum()))
