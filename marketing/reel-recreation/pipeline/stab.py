"""Track each segment's camera motion and solve a smoothed path.

For every frame t: M[t] maps frame t into the segment's reference frame (its middle
frame), a similarity transform estimated from LK-tracked corners with RANSAC.
The smoothed path P[t] (ref -> output) is the inverse trajectory low-passed, so the
output = warp(frame, P[t] @ M[t]): jitter removed, slow intentional drift kept.
Anything drawn in reference coordinates and warped by P[t] stays pinned to the table.
"""
import sys, json, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import SEGMENTS, FPS, W, H

src, out = sys.argv[1], sys.argv[2]
SIGMA = float(sys.argv[3]) if len(sys.argv) > 3 else 40.0

def read_segment(cap, a, b):
    i0, i1 = round(a * FPS), round(b * FPS)
    cap.set(cv2.CAP_PROP_POS_FRAMES, i0)
    frames = []
    for _ in range(i1 - i0):
        ok, f = cap.read()
        if not ok: break
        frames.append(f)
    return frames

def pair(g0, g1):
    p0 = cv2.goodFeaturesToTrack(g0, 600, 0.01, 12, blockSize=7)
    p1, st, _ = cv2.calcOpticalFlowPyrLK(g0, g1, p0, None, winSize=(25, 25), maxLevel=4)
    ok = st.ravel() == 1
    A, inl = cv2.estimateAffinePartial2D(p0[ok], p1[ok], method=cv2.RANSAC, ransacReprojThreshold=2.0, maxIters=4000)
    return np.vstack([A, [0, 0, 1]])  # frame t -> frame t+1

def params(T):  # similarity -> (tx, ty, angle, log scale)
    a, b = T[0, 0], T[1, 0]
    return np.array([T[0, 2], T[1, 2], np.arctan2(b, a), np.log(np.hypot(a, b))])

def build(p):
    s = np.exp(p[3]); c, si = s * np.cos(p[2]), s * np.sin(p[2])
    return np.array([[c, -si, p[0]], [si, c, p[1]], [0, 0, 1]])

def gauss(x, sigma):
    n = len(x); r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    pad = np.pad(x, ((r, r), (0, 0)), mode="edge")
    return np.stack([np.convolve(pad[:, j], k, mode="valid") for j in range(x.shape[1])], 1)

cap = cv2.VideoCapture(src)
result = {}
for name, a, b in SEGMENTS:
    frames = read_segment(cap, a, b)
    small = [cv2.cvtColor(cv2.resize(f, (W // 2, H // 2)), cv2.COLOR_BGR2GRAY) for f in frames]
    S = np.diag([0.5, 0.5, 1]); Si = np.linalg.inv(S)
    steps = [Si @ pair(small[i], small[i + 1]) @ S for i in range(len(small) - 1)]
    # C[t]: frame 0 -> frame t; then re-base on the middle frame.
    C = [np.eye(3)]
    for T in steps: C.append(T @ C[-1])
    r = len(C) // 2
    M = [C[r] @ np.linalg.inv(c) for c in C]          # frame t -> ref
    traj = np.array([params(np.linalg.inv(m)) for m in M])  # ref -> frame t (camera path)
    smooth = gauss(traj, SIGMA)
    P = [build(s) for s in smooth]                     # ref -> output: follow the smoothed camera
    # Zoom just enough that no warped frame shows a border.
    corners = np.array([[0, 0, 1], [W, 0, 1], [W, H, 1], [0, H, 1]], float).T
    need = 1.0
    for p, m in zip(P, M):
        K = p @ m  # frame -> output, before zoom
        Ki = np.linalg.inv(K)
        # output corners must land inside the source frame, for a zoom z about centre
        for z in np.arange(1.0, 1.5, 0.005):
            Z = np.array([[z, 0, W / 2 * (1 - z)], [0, z, H / 2 * (1 - z)], [0, 0, 1]])
            q = Ki @ np.linalg.inv(Z) @ corners; q = q[:2] / q[2]
            if (q[0] >= 0).all() and (q[0] <= W).all() and (q[1] >= 0).all() and (q[1] <= H).all():
                need = max(need, z); break
    shake = np.abs(traj - smooth).max(0)
    print(f"{name}: {len(frames)} frames, zoom {need:.3f}, residual shake px {shake[0]:.1f},{shake[1]:.1f} rot {np.degrees(shake[2]):.2f}deg")
    result[name] = {"M": [m.tolist() for m in M], "P": [p.tolist() for p in P], "zoom": need, "ref": r,
                    "raw_path": traj.tolist(), "smooth_path": smooth.tolist()}
    # Reference plate: median of all frames warped into ref space.
    warped = [cv2.warpPerspective(f, m, (W, H)) for f, m in zip(frames[::3], M[::3])]
    plate = np.median(np.stack(warped), 0).astype(np.uint8)
    cv2.imwrite(f"{out}/plate_{name}.png", plate)
json.dump(result, open(f"{out}/stab.json", "w"))
