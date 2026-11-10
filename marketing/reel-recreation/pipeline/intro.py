"""Stabilize the handheld intro (hero peeking his cards): LK-tracked similarity chain,
Gaussian-smoothed path (the deliberate move is kept, the shake goes), fixed zoom so no
border shows. Writes clean_intro.mp4 and kept_intro.json."""
import sys, os, json, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from segments import FPS, W, H
src, work = sys.argv[1], sys.argv[2]
A, B = 0.77, 3.90
cap = cv2.VideoCapture(src); i0 = round(A * FPS); cap.set(cv2.CAP_PROP_POS_FRAMES, i0)
frames = [cap.read()[1] for _ in range(round(B * FPS) - i0)]
g = [cv2.cvtColor(cv2.resize(f, (W // 2, H // 2)), cv2.COLOR_BGR2GRAY) for f in frames]
def step(a, b):
    p0 = cv2.goodFeaturesToTrack(a, 600, 0.01, 10)
    p1, st, _ = cv2.calcOpticalFlowPyrLK(a, b, p0, None, winSize=(25, 25), maxLevel=4)
    ok = st.ravel() == 1
    M, _ = cv2.estimateAffinePartial2D(p0[ok], p1[ok], method=cv2.RANSAC, ransacReprojThreshold=2.0)
    M = np.vstack([M, [0, 0, 1]]); S = np.diag([2, 2, 1.0])
    return S @ M @ np.linalg.inv(S)
C = [np.eye(3)]
for i in range(len(g) - 1): C.append(step(g[i], g[i + 1]) @ C[-1])   # frame 0 -> frame t
def par(T): return np.array([T[0, 2], T[1, 2], np.arctan2(T[1, 0], T[0, 0]), np.log(np.hypot(T[0, 0], T[1, 0]))])
def mat(p):
    s = np.exp(p[3]); c, si = s * np.cos(p[2]), s * np.sin(p[2])
    return np.array([[c, -si, p[0]], [si, c, p[1]], [0, 0, 1]])
traj = np.array([par(c) for c in C])
r = 10; k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2); k /= k.sum()
pad = np.pad(traj, ((3 * r, 3 * r), (0, 0)), mode="edge")
smooth = np.stack([np.convolve(pad[:, j], k, "valid") for j in range(4)], 1)
corr = [mat(s) @ np.linalg.inv(c) for s, c in zip(smooth, C)]   # frame t -> smoothed
corners = np.array([[0, 0, 1], [W, 0, 1], [W, H, 1], [0, H, 1]], float).T
need = 1.0
for K in corr:
    Ki = np.linalg.inv(K)
    for z in np.arange(1.0, 1.4, 0.005):
        Z = np.array([[z, 0, W / 2 * (1 - z)], [0, z, H / 2 * (1 - z)], [0, 0, 1]])
        q = Ki @ np.linalg.inv(Z) @ corners; q = q[:2] / q[2]
        if q[0].min() >= 0 and q[0].max() <= W and q[1].min() >= 0 and q[1].max() <= H: need = max(need, z); break
Z = np.array([[need, 0, W / 2 * (1 - need)], [0, need, H / 2 * (1 - need)], [0, 0, 1]])
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-c:v", "libx264", "-crf", "10", "-preset", "fast", "-pix_fmt", "yuv420p", f"{work}/clean_intro.mp4"], stdin=subprocess.PIPE)
for f, K in zip(frames, corr):
    ff.stdin.write(cv2.warpPerspective(f, Z @ K, (W, H), flags=cv2.INTER_CUBIC).tobytes())
ff.stdin.close(); ff.wait()
json.dump([round((i0 + i) / FPS, 4) for i in range(len(frames))], open(f"{work}/kept_intro.json", "w"))
print(f"intro: {len(frames)} frames, zoom {need:.3f}, shake removed px {np.abs(traj - smooth)[:, :2].max():.1f}")
