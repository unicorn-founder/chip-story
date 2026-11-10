"""Handheld clip → 1080×1920 at 30 fps with the shake smoothed out.
LK-tracked similarity chain; the path is split wherever tracking breaks (a camera switch or a
whip), each piece Gaussian-smoothed; the correction is clamped to what a fixed zoom hides, so
no border ever shows. Writes stab.mp4 and stab_meta.json (source time per output frame)."""
import sys, json, subprocess
import numpy as np, cv2
src, out = sys.argv[1], sys.argv[2]
ZOOM, SIGMA, W, H = 1.10, 7.0, 1080, 1920
cap = cv2.VideoCapture(src); fps = cap.get(cv2.CAP_PROP_FPS); step = max(1, round(fps / 30))
frames, times = [], []
i = 0
while True:
    ok, f = cap.read()
    if not ok: break
    if i % step == 0: frames.append(f); times.append(i / fps)
    i += 1
h0, w0 = frames[0].shape[:2]
g = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]
steps, breaks = [], [0]
for k in range(len(g) - 1):
    p0 = cv2.goodFeaturesToTrack(g[k], 400, 0.01, 8)
    M = None
    if p0 is not None and len(p0) > 20:
        p1, st, _ = cv2.calcOpticalFlowPyrLK(g[k], g[k + 1], p0, None, winSize=(21, 21), maxLevel=4)
        okk = st.ravel() == 1
        if okk.sum() > 20:
            M, inl = cv2.estimateAffinePartial2D(p0[okk], p1[okk], method=cv2.RANSAC, ransacReprojThreshold=2.0)
            if M is not None and inl.sum() < 12: M = None
    if M is None: breaks.append(k + 1); steps.append(np.eye(3))
    else: steps.append(np.vstack([M, [0, 0, 1]]))
breaks.append(len(g))
def par(T): return np.array([T[0, 2], T[1, 2], np.arctan2(T[1, 0], T[0, 0]), np.log(np.hypot(T[0, 0], T[1, 0]))])
def mat(p):
    s = np.exp(p[3]); c, si = s * np.cos(p[2]), s * np.sin(p[2]); return np.array([[c, -si, p[0]], [si, c, p[1]], [0, 0, 1]])
corr = [None] * len(g)
margin = (ZOOM - 1) / 2 * np.array([w0, h0])
for a, b in zip(breaks[:-1], breaks[1:]):
    C = [np.eye(3)]
    for k in range(a, b - 1): C.append(steps[k] @ C[-1])
    tr = np.array([par(c) for c in C]); r = int(3 * SIGMA)
    ker = np.exp(-0.5 * (np.arange(-r, r + 1) / SIGMA) ** 2); ker /= ker.sum()
    sm = np.stack([np.convolve(np.pad(tr[:, j], r, mode="edge"), ker, "valid") for j in range(4)], 1)
    d = sm - tr
    d[:, 0] = np.clip(d[:, 0], -margin[0] * 0.9, margin[0] * 0.9); d[:, 1] = np.clip(d[:, 1], -margin[1] * 0.9, margin[1] * 0.9)
    d[:, 2] = np.clip(d[:, 2], -0.03, 0.03); d[:, 3] = np.clip(d[:, 3], -0.03, 0.03)
    for k in range(b - a):
        T = mat(tr[k] + d[k]) @ np.linalg.inv(C[k]) if False else mat(tr[k] + d[k]) @ np.linalg.inv(mat(tr[k]))
        corr[a + k] = T
s = max(W / w0, H / h0) * ZOOM
Z = np.array([[s, 0, W / 2 - s * w0 / 2], [0, s, H / 2 - s * h0 / 2], [0, 0, 1]])
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "30", "-i", "-",
                       "-c:v", "libx264", "-crf", "14", "-preset", "fast", "-pix_fmt", "yuv420p", out], stdin=subprocess.PIPE)
for f, T in zip(frames, corr):
    # the correction is defined about the frame centre
    Cn = np.array([[1, 0, -w0 / 2], [0, 1, -h0 / 2], [0, 0, 1]]); Cb = np.linalg.inv(Cn)
    ff.stdin.write(cv2.warpPerspective(f, Z @ Cb @ T @ Cn, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT).tobytes())
ff.stdin.close(); ff.wait()
json.dump(times, open(out.replace(".mp4", "_meta.json"), "w"))
print(f"{len(frames)} frames at 30 fps, tracking breaks at", [round(times[b], 2) for b in breaks[1:-1]])
