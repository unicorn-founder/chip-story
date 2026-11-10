"""Continuous clean: the original's timeline frame for frame, with
  - the table locked to one reference and a smooth camera (zoom eases in before the
    original editor's punch-ins and back out after, never a jump);
  - the editor's snap-zoom frames crossfaded instead of dropped;
  - baked-in board / hole cards / shown cards + shadows replaced from the Nano Banana plates;
  - partial cartoons filled from the clean plate while the rest of the frame keeps playing;
  - text callouts painted out;
  - the full-screen cartoon replaced by a slow push-in on the clean plate.
Writes clean_continuous.mp4 and frames_meta.json (per output frame: source t, kind, and the
global->output matrix the overlay pins through)."""
import sys, os, json, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import FPS, W, H, BOARD_POLY, HOLE_BOX, SHOWN_BOX, SHOWN_FROM, HOLE_MARGIN
from timeline import *

src, work = sys.argv[1], sys.argv[2]
R = json.load(open(f"{work}/reg_all.json"))
cap = cv2.VideoCapture(src)
NF = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
CX, CY = 540.0, 958.0

def G_of(i):
    for r in R.values():
        if r["i0"] <= i < r["i0"] + len(r["params"]):
            a, b, tx, ty = r["params"][i - r["i0"]]
            return np.array([[a, -b, tx], [b, a, ty], [0, 0, 1.0]])
    return None

def inpaint(g, m, radius=6):
    ys, xs = np.nonzero(m)
    if not len(ys): return g
    pad = 24
    y0, y1, x0, x1 = max(0, ys.min() - pad), min(H, ys.max() + pad), max(0, xs.min() - pad), min(W, xs.max() + pad)
    g = g.copy(); g[y0:y1, x0:x1] = cv2.inpaint(g[y0:y1, x0:x1], (m[y0:y1, x0:x1] > 0).astype(np.uint8) * 255, radius, cv2.INPAINT_TELEA)
    return g

# ── camera path ──────────────────────────────────────────────────────
def w_required(G):
    """Widest 9:16 window centred on (CX, CY) in global px that this frame fully covers."""
    Gi = np.linalg.inv(G)
    lo, hi = 300.0, 1080.0
    for _ in range(30):
        w = (lo + hi) / 2; h = w * 16 / 9
        c = np.array([[CX - w / 2, CY - h / 2, 1], [CX + w / 2, CY - h / 2, 1], [CX + w / 2, CY + h / 2, 1], [CX - w / 2, CY + h / 2, 1]]).T
        q = Gi @ c; q = q[:2] / q[2]
        if q[0].min() >= 0 and q[0].max() <= W and q[1].min() >= 0 and q[1].max() <= H: lo = w
        else: hi = w
    return lo

def path_for(i0, i1):
    req = np.array([w_required(G_of(i)) for i in range(i0, i1)])
    win = int(0.8 * FPS)
    rmin = np.array([req[max(0, k - win):k + win + 1].min() for k in range(len(req))])
    s = 0.3 * FPS; r = int(3 * s); ker = np.exp(-0.5 * (np.arange(-r, r + 1) / s) ** 2); ker /= ker.sum()
    sm = np.convolve(np.pad(rmin, r, mode="edge"), ker, "valid")
    return np.minimum(sm, req) - 2

def crop(w):
    s = W / w; h = w * 16 / 9
    return np.array([[s, 0, -(CX - w / 2) * s], [0, s, -(CY - h / 2) * s], [0, 0, 1.0]])

ti0, ti1 = round(TABLE[0] * FPS), round(TABLE[1] * FPS)
wi0, wi1 = round(WIN[0] * FPS), NF
wpath = {}
for a, b in [(ti0, ti1), (wi0, wi1)]:
    for k, w in enumerate(path_for(a, b)): wpath[a + k] = w
print("camera width range", min(wpath.values()), max(wpath.values()))

# snap-zoom frames: scale jumps, plus a neighbour each side
def scale(i): G = G_of(i); return np.hypot(G[0, 0], G[1, 0])
bad = set()
for a, b in [(ti0, ti1), (wi0, wi1)]:
    sc = np.array([scale(i) for i in range(a, b)])
    j = np.nonzero(np.abs(np.diff(sc)) > 0.004)[0]
    for k in j:
        for d in (-1, 0, 1, 2): bad.add(a + k + d)
print("snap-zoom frames crossfaded:", len(bad))

# ── masks and plates ─────────────────────────────────────────────────
def frame(i):
    cap.set(cv2.CAP_PROP_POS_FRAMES, i); ok, f = cap.read(); return f
def to_global(f, i):
    return cv2.warpPerspective(f, G_of(i), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

board_m = np.zeros((H, W), np.uint8); cv2.fillPoly(board_m, [np.array(BOARD_POLY, np.int32)], 1)
x0, y0, x1, y1 = HOLE_BOX
hole_m = np.zeros((H, W), np.uint8); cv2.rectangle(hole_m, (x0 - HOLE_MARGIN, y0 - HOLE_MARGIN), (x1 + HOLE_MARGIN, y1), 1, -1)
tight_m = np.zeros((H, W), np.uint8); cv2.rectangle(tight_m, HOLE_BOX[:2], HOLE_BOX[2:], 1, -1)
shown_m = np.zeros((H, W), np.float32); cv2.rectangle(shown_m, SHOWN_BOX[:2], SHOWN_BOX[2:], 1, -1)
shown_a = cv2.GaussianBlur(shown_m, (0, 0), 6)[..., None]
outer = np.zeros((H, W), np.uint8); cv2.rectangle(outer, (x0 - HOLE_MARGIN - 50, y0 - HOLE_MARGIN - 50), (x1 + HOLE_MARGIN + 50, y1), 1, -1)
ring_sel = (outer & (1 - cv2.dilate(hole_m, np.ones((9, 9), np.uint8)))).astype(bool)

shp = json.load(open(f"{work}/shadow.json"))["board"]
_sh = cv2.GaussianBlur(cv2.warpAffine(board_m.astype(np.float32), np.float32([[1, 0, shp["dx"]], [0, 1, shp["dy"]]]), (W, H)), (0, 0), shp["sigma"])
GAIN = (1 / (1 - shp["s"] * _sh))[..., None].astype(np.float32)

def in_cartoon(t): return any(a <= t < b for a, b, _ in CARTOONS)

def plate_for(name, a, b):
    """Nano Banana repaint Poisson-blended into this stretch's own median (shadow undone)."""
    idx = [i for i in range(round(a * FPS), min(round(b * FPS), ti1), 4) if not in_cartoon(i / FPS) and i not in bad]
    med = np.median(np.stack([np.clip(to_global(frame(i), i) * GAIN, 0, 255).astype(np.uint8) for i in idx]), 0).astype(np.uint8)
    ai = cv2.imread(f"{work}/ai/plate_{name}.png")
    pm = (board_m | hole_m).astype(np.uint8) * 255
    if name == "call": cv2.rectangle(pm, SHOWN_BOX[:2], SHOWN_BOX[2:], 255, -1)
    pm = cv2.dilate(pm, np.ones((21, 21), np.uint8)); pm[:4], pm[-4:], pm[:, :4], pm[:, -4:] = 0, 0, 0, 0
    bx, by, bw, bh = cv2.boundingRect(pm)
    out = cv2.seamlessClone(ai, med, pm, (bx + bw // 2, by + bh // 2), cv2.NORMAL_CLONE)
    # tone of the hole-card patch: match what the felt around it predicts
    lo = cv2.GaussianBlur(out.astype(np.float32), (0, 0), 18)
    target = cv2.GaussianBlur(cv2.inpaint(cv2.GaussianBlur(out, (0, 0), 6), hole_m * 255, 40, cv2.INPAINT_TELEA).astype(np.float32), (0, 0), 18)
    gain = np.clip(target / np.maximum(lo, 1), 0.7, 1.5)
    wgt = cv2.GaussianBlur(hole_m.astype(np.float32), (0, 0), 8)[..., None]
    out = np.clip(out * (1 + (gain - 1) * wgt), 0, 255)
    # outside the graphics, the AI repaint is the cleanest background for cartoon fills
    ai_f = cv2.imread(f"{work}/ai/plate_{FULL_FROM.get(name, name)}.png").astype(np.float32)
    lowfix = cv2.GaussianBlur(med.astype(np.float32), (0, 0), 25) - cv2.GaussianBlur(ai_f, (0, 0), 25)
    full = np.clip(ai_f + lowfix, 0, 255)
    return out.astype(np.float32), full

plates = {}
for name, a, b in PLATES:
    plates[name] = plate_for(name, a, b)
    print("plate", name)

def plate_at(t, which):
    """Crossfade between neighbouring stretches' plates over 0.6 s at each seam."""
    k = next(n for n, (_, a, b) in enumerate(PLATES) if a <= t < b)
    name, a, b = PLATES[k]
    p = plates[name][which]
    if k + 1 < len(PLATES) and t > b - 0.3:
        u = (t - (b - 0.3)) / 0.6; p = p * (1 - u) + plates[PLATES[k + 1][0]][which] * u
    elif k > 0 and t < a + 0.3:
        u = 0.5 + (t - a) / 0.6; p = plates[PLATES[k - 1][0]][which] * (1 - u) + p * u
    return p

def callout_mask(g, rect):
    x0_, y0_, x1_, y1_ = rect
    roi = g[y0_:y1_, x0_:x1_].astype(int)
    b, gr, r = roi[..., 0], roi[..., 1], roi[..., 2]
    mx, mn = roi.max(2), roi.min(2)
    white = (mn > 185) & (mx - mn < 45); green = (gr > 140) & (gr - r > 50) & (gr - b > 50)
    dark = mx < 70
    core = (white | green).astype(np.uint8) & cv2.dilate(dark.astype(np.uint8), np.ones((9, 9), np.uint8))
    blobs = cv2.morphologyEx(core, cv2.MORPH_CLOSE, np.ones((15, 25), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(blobs)
    lum = roi.mean(2)
    full = (white | green | (mx < 95) | (lum < 0.82 * np.median(lum))).astype(np.uint8)
    m = np.zeros((H, W), np.uint8)
    for k in range(1, n):
        x, y, w, h, _ = st[k]
        if w >= 36 and 14 <= h <= 160 and core[lab == k].sum() >= 90:
            bx0, by0 = max(0, x - 20), max(0, y - 14)
            bx1, by1 = min(full.shape[1], x + w + 26), min(full.shape[0], y + h + 26)
            m[y0_ + by0:y0_ + by1, x0_ + bx0:x0_ + bx1] |= full[by0:by1, bx0:bx1]
    return cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))

# pre-pass: each callout window's union of detections
unions = [np.zeros((H, W), np.uint8) for _ in CALLOUT_WINDOWS]
for k, (rect, a, b) in enumerate(CALLOUT_WINDOWS):
    for i in range(round(a * FPS), min(round(b * FPS), NF)):
        if G_of(i) is None or in_cartoon(i / FPS) and k not in (0, 1, 2): continue
        unions[k] |= callout_mask(to_global(frame(i), i), rect)
    unions[k] = cv2.dilate(unions[k], np.ones((5, 5), np.uint8))
print("callout masks ready")

def callouts_at(t):
    m = np.zeros((H, W), np.uint8)
    for (rect, a, b), u in zip(CALLOUT_WINDOWS, unions):
        if a <= t <= b: m |= u
    for (gx0, gy0, gx1, gy1), a, b in GHOSTS:
        if a <= t <= b: cv2.rectangle(m, (gx0, gy0), (gx1, gy1), 1, -1)
    return m

# ── intro: handheld, smoothed (the original's cut at INTRO_CUT splits it) ──
def smooth_clip(i0, i1, sigma=10):
    fr = [frame(i) for i in range(i0, i1)]
    g = [cv2.cvtColor(cv2.resize(f, (W // 2, H // 2)), cv2.COLOR_BGR2GRAY) for f in fr]
    C = [np.eye(3)]; S2 = np.diag([2, 2, 1.0])
    for k in range(len(g) - 1):
        p0 = cv2.goodFeaturesToTrack(g[k], 600, 0.01, 10)
        p1, st, _ = cv2.calcOpticalFlowPyrLK(g[k], g[k + 1], p0, None, winSize=(25, 25), maxLevel=4)
        okk = st.ravel() == 1
        M, _ = cv2.estimateAffinePartial2D(p0[okk], p1[okk], method=cv2.RANSAC, ransacReprojThreshold=2.0)
        C.append(S2 @ np.vstack([M, [0, 0, 1]]) @ np.linalg.inv(S2) @ C[-1])
    par = lambda T: np.array([T[0, 2], T[1, 2], np.arctan2(T[1, 0], T[0, 0]), np.log(np.hypot(T[0, 0], T[1, 0]))])
    def mat(p):
        s = np.exp(p[3]); c, si = s * np.cos(p[2]), s * np.sin(p[2]); return np.array([[c, -si, p[0]], [si, c, p[1]], [0, 0, 1]])
    tr = np.array([par(c) for c in C]); r = int(3 * sigma)
    ker = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); ker /= ker.sum()
    sm = np.stack([np.convolve(np.pad(tr[:, j], r, mode="edge"), ker, "valid") for j in range(4)], 1)
    corr = [mat(s) @ np.linalg.inv(c) for s, c in zip(sm, C)]
    corners = np.array([[0, 0, 1], [W, 0, 1], [W, H, 1], [0, H, 1]], float).T; need = 1.0
    for K in corr:
        Ki = np.linalg.inv(K)
        for z in np.arange(1.0, 1.4, 0.005):
            Z = np.array([[z, 0, W / 2 * (1 - z)], [0, z, H / 2 * (1 - z)], [0, 0, 1]])
            q = Ki @ np.linalg.inv(Z) @ corners; q = q[:2] / q[2]
            if q[0].min() >= 0 and q[0].max() <= W and q[1].min() >= 0 and q[1].max() <= H: need = max(need, z); break
    Z = np.array([[need, 0, W / 2 * (1 - need)], [0, need, H / 2 * (1 - need)], [0, 0, 1]])
    return [cv2.warpPerspective(f, Z @ K, (W, H), flags=cv2.INTER_CUBIC) for f, K in zip(fr, corr)]

# ── main pass ───────────────────────────────────────────────────────
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-c:v", "libx264", "-crf", "12", "-preset", "fast", "-pix_fmt", "yuv420p", f"{work}/clean_continuous.mp4"], stdin=subprocess.PIPE)
meta = []
ic = round(INTRO_CUT * FPS); it1 = round(TRANSITION[0] * FPS)
for f in smooth_clip(0, ic) + smooth_clip(ic, it1):
    meta.append({"t": len(meta) / FPS, "kind": "intro"}); ff.stdin.write(f.tobytes())
for i in range(it1, ti0):
    meta.append({"t": i / FPS, "kind": "transition"}); ff.stdin.write(frame(i).tobytes())

def clean_table(i, busy_prev):
    t = i / FPS
    g = to_global(frame(i), i).astype(np.float32)
    plate, full = plate_at(t, 0), plate_at(t, 1)
    if t < TABLE[1]:
        g = np.clip(g * GAIN, 0, 255)
        diff = np.abs(g[ring_sel] - plate[ring_sel]).mean()
        busy = diff > (14 if busy_prev else 20) and not in_cartoon(t)
        m = board_m | (0 if busy else hole_m)
        a = cv2.GaussianBlur(cv2.dilate(m, np.ones((9, 9), np.uint8)).astype(np.float32), (0, 0), 4)[..., None]
        g = g * (1 - a) + plate * a
        if t >= SHOWN_FROM: g = g * (1 - shown_a) + plate * shown_a
        if busy: g = inpaint(g.astype(np.uint8), tight_m, 9).astype(np.float32)
    else:
        busy = False
    for a0, a1, (cx0, cy0, cx1, cy1) in CARTOONS:
        if a0 <= t < a1:
            cm = np.zeros((H, W), np.float32); cv2.rectangle(cm, (cx0, cy0), (cx1, cy1), 1, -1)
            ca = cv2.GaussianBlur(cm, (0, 0), 14)[..., None]
            src_fill = plate.copy(); bm = (board_m | hole_m)[..., None].astype(bool)
            src_fill = np.where(bm, plate, full)
            g = g * (1 - ca) + src_fill * ca
    g = inpaint(np.clip(g, 0, 255).astype(np.uint8), callouts_at(t), 9)
    return g, busy

def emit_range(a, b):
    busy = False; pending = []; last = None
    for i in range(a, b):
        Cm = crop(wpath[i])
        if i in bad:
            pending.append((i, Cm)); continue
        g, busy = clean_table(i, busy)
        o = cv2.warpPerspective(g, Cm, (W, H), flags=cv2.INTER_CUBIC)
        if pending:
            for k, (pi, pC) in enumerate(pending):
                u = (k + 1) / (len(pending) + 1)
                prev = last if last is not None else o
                ff.stdin.write(cv2.addWeighted(prev, 1 - u, o, u, 0).tobytes())
                meta.append({"t": pi / FPS, "kind": "table", "C": (pC).tolist()})
            pending = []
        ff.stdin.write(o.tobytes()); meta.append({"t": i / FPS, "kind": "table", "C": Cm.tolist()}); last = o
    for pi, pC in pending:
        ff.stdin.write(last.tobytes()); meta.append({"t": pi / FPS, "kind": "table", "C": pC.tolist()})
    return last

last = emit_range(ti0, ti1)
# full-screen cutaway: slow push-in on the clean plate, from the last table framing
Cl = crop(wpath[ti1 - 1]); held = np.clip(plate_at(TABLE[1] - 0.01, 1), 0, 255)
hp = plates["call"][0]; bm = (board_m | hole_m)[..., None].astype(bool)
held = np.where(bm, hp, held).astype(np.uint8)
n_full = round(FULLSCREEN[1] * FPS) - ti1
for k in range(n_full):
    z = 1 + 0.07 * (k / max(1, n_full - 1)) ** 1.2
    Z = np.array([[z, 0, W / 2 * (1 - z)], [0, z, H / 2 * (1 - z)], [0, 0, 1]])
    o = cv2.warpPerspective(held, Z @ Cl, (W, H), flags=cv2.INTER_CUBIC)
    ff.stdin.write(o.tobytes()); meta.append({"t": (ti1 + k) / FPS, "kind": "held", "C": (Z @ Cl).tolist()})
emit_range(wi0, wi1)
ff.stdin.close(); ff.wait()
json.dump(meta, open(f"{work}/frames_meta.json", "w"))
print("frames", len(meta), "of", NF)
