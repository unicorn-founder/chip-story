"""Cut the generated stickers out of their flat magenta background: flood the magenta in
from the image border, despill the edge, crop to content. Writes RGBA PNGs."""
import sys, os
import numpy as np, cv2
src, out = sys.argv[1], sys.argv[2]
for f in sorted(os.listdir(src)):
    if not f.endswith(".png"): continue
    im = cv2.imread(os.path.join(src, f)); h, w = im.shape[:2]
    b, g, r = [im[..., i].astype(int) for i in range(3)]
    mag = (r > 150) & (b > 150) & (g < 110) & (np.abs(r - b) < 90)
    # only the magenta connected to the border counts as background
    lab = mag.astype(np.uint8); n, cc = cv2.connectedComponents(lab)
    border = set(np.unique(np.concatenate([cc[0], cc[-1], cc[:, 0], cc[:, -1]]))) - {0}
    bg = np.isin(cc, list(border))
    alpha = (~bg).astype(np.float32)
    alpha = cv2.GaussianBlur(cv2.erode(alpha, np.ones((3, 3), np.uint8)), (0, 0), 1.0)
    # despill: pull magenta out of semi-transparent edge pixels
    edge = (alpha > 0.02) & (alpha < 0.98)
    imf = im.astype(np.float32)
    spill = np.minimum(imf[..., 0], imf[..., 2]) - imf[..., 1]
    fix = np.clip(spill, 0, None)[..., None] * edge[..., None]
    imf[..., 0] -= fix[..., 0] * 0.8; imf[..., 2] -= fix[..., 0] * 0.8
    rgba = np.dstack([np.clip(imf, 0, 255).astype(np.uint8), (alpha * 255).astype(np.uint8)])
    ys, xs = np.nonzero(alpha > 0.05)
    rgba = rgba[max(0, ys.min() - 8):ys.max() + 8, max(0, xs.min() - 8):xs.max() + 8]
    cv2.imwrite(os.path.join(out, f), rgba)
    print(f, rgba.shape)
