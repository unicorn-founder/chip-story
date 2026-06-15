// app/lib/referenceColor.ts
// Derive an event_chip's reference color from its registration photo, in the
// same color domain as stack sampling. Robust to an off-center chip and a
// non-uniform / colored background (e.g. a single chip on blue felt).
//
// Pipeline (validated against real registration photos):
//   1. Normalize (EXIF-rotate, downscale, raw RGBA).
//   2. Estimate the background color as the MEDIAN of a border frame. Median
//      resists a partial chip in a corner or a shadow along one edge.
//   3. Foreground = pixels far from the background in Lab (deltaE), minus
//      specular glare and deep shadow. This isolates the chip wherever it sits.
//   4. Drop the near-white label and near-black text/edges, then take the
//      DOMINANT color of the remaining chip body via a coarse histogram. The
//      histogram mode locks onto the rim/body color and ignores thin accents
//      (flame patterns, edge spots) that would drag a plain mean off-hue.
//   5. White/neutral-chip fallback: if almost nothing survives the white/black
//      drop, the chip itself is neutral, so sample the whole foreground.
//
// Store `hex` into event_chips.color (and `lab` if you add a column) so the
// matcher compares references and stacks like-for-like.

import sharp from "sharp";
import { RGB, Lab, rgbToHex, rgbToLab, DecodedImage, Point } from "@/app/lib/color";

const MAX_DIM = 512;
const BORDER_FRACTION = 0.08; // width of the border frame used for background
const BG_DELTA = 28; // Lab distance beyond which a pixel is "not background"
const GLARE_MIN_CHANNEL = 230; // min(r,g,b) above this = specular highlight
// A specular highlight can be TINTED by the chip/light (e.g. pale yellow on a
// rounded rim): min-channel below 230 and chroma above WHITE_CHROMA, so it slips
// past both the glare and white filters, yet sits at L~95 and dominates the
// histogram. Anything brighter than this is a highlight, not chip body — drop it.
const HIGHLIGHT_L = 90;
const SHADOW_MAX_CHANNEL = 30; // max(r,g,b) below this = deep shadow
const WHITE_L = 78; // L above this with low chroma = label/white
const WHITE_CHROMA = 14;
const BLACK_L = 18; // L below this = text/black
const BODY_MIN_FRACTION = 0.05; // if colored body < this of chip, treat as neutral
const HIST_BITS = 4; // 16^3 = 4096 histogram buckets

export interface ReferenceColor {
  rgb: RGB;
  hex: string;
  lab: Lab;
  pixelCount: number; // pixels backing the chosen color
  debug: {
    backgroundHex: string;
    foregroundFraction: number; // share of frame identified as chip
    bodyFraction: number; // share of chip that was colored (non white/black)
    usedFallback: boolean; // true => chip treated as neutral/white
    hue: number;
    chroma: number;
  };
}

// Fast inline sRGB(0-255) -> CIELab (D65). Returns [L, a, b].
function labOf(r: number, g: number, b: number): [number, number, number] {
  const f = (v: number) => {
    v /= 255;
    return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
  };
  const rl = f(r), gl = f(g), bl = f(b);
  let X = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
  const Y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
  let Z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;
  const g2 = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = g2(X), fy = g2(Y), fz = g2(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  const m = values.length >> 1;
  return values.length % 2 ? values[m] : (values[m - 1] + values[m]) / 2;
}

export async function deriveReferenceColor(buffer: Buffer): Promise<ReferenceColor | null> {
  const { data, info } = await sharp(buffer)
    .rotate()
    .resize({ width: MAX_DIM, height: MAX_DIM, fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width: W, height: H, channels } = info;
  const at = (x: number, y: number) => (y * W + x) * channels;

  // --- 1. Background = median of a border frame -----------------------------
  const m = Math.max(1, Math.floor(Math.min(W, H) * BORDER_FRACTION));
  const br: number[] = [], bg_: number[] = [], bb: number[] = [];
  const pushBorder = (x: number, y: number) => {
    const i = at(x, y);
    if (channels === 4 && data[i + 3] < 128) return;
    br.push(data[i]); bg_.push(data[i + 1]); bb.push(data[i + 2]);
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (x < m || x >= W - m || y < m || y >= H - m) pushBorder(x, y);
  const bgRgb: RGB = { r: medianOf(br), g: medianOf(bg_), b: medianOf(bb) };
  const bgLab = labOf(bgRgb.r, bgRgb.g, bgRgb.b);

  // --- 2/3. Foreground mask, and colored-body subset ------------------------
  // Histograms: one for the colored body, one for the full foreground (fallback).
  const bodyHist = new Map<number, [number, number, number, number]>(); // key -> [n,R,G,B]
  const fgHist = new Map<number, [number, number, number, number]>();
  const SHIFT = 8 - HIST_BITS;
  let fgCount = 0, bodyCount = 0;

  const add = (h: Map<number, [number, number, number, number]>, r: number, g: number, b: number) => {
    const key = ((r >> SHIFT) << (2 * HIST_BITS)) | ((g >> SHIFT) << HIST_BITS) | (b >> SHIFT);
    const e = h.get(key);
    if (e) { e[0]++; e[1] += r; e[2] += g; e[3] += b; }
    else h.set(key, [1, r, g, b]);
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = at(x, y);
      if (channels === 4 && data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mn > GLARE_MIN_CHANNEL || mx < SHADOW_MAX_CHANNEL) continue; // glare/shadow

      const [L, A, B] = labOf(r, g, b);
      const dBg = Math.hypot(L - bgLab[0], A - bgLab[1], B - bgLab[2]);
      if (dBg <= BG_DELTA) continue; // background felt
      fgCount++;
      add(fgHist, r, g, b);

      const chroma = Math.hypot(A, B);
      const nearWhite = L > WHITE_L && chroma < WHITE_CHROMA;
      const nearBlack = L < BLACK_L;
      if (nearWhite || nearBlack || L > HIGHLIGHT_L) continue;
      bodyCount++;
      add(bodyHist, r, g, b);
    }
  }

  if (fgCount === 0) return null;

  // --- 4/5. Dominant bucket of body (or whole foreground if chip is neutral) -
  const usedFallback = bodyCount < BODY_MIN_FRACTION * fgCount;
  const hist = usedFallback ? fgHist : bodyHist;
  let best: [number, number, number, number] | null = null;
  for (const e of hist.values()) if (!best || e[0] > best[0]) best = e;
  if (!best) return null;

  const rgb: RGB = {
    r: Math.round(best[1] / best[0]),
    g: Math.round(best[2] / best[0]),
    b: Math.round(best[3] / best[0]),
  };
  const lab = rgbToLab(rgb);
  const chroma = Math.hypot(lab.a, lab.b);
  const hue = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;

  return {
    rgb,
    hex: rgbToHex(rgb),
    lab,
    pixelCount: best[0],
    debug: {
      backgroundHex: rgbToHex(bgRgb),
      foregroundFraction: Number((fgCount / (W * H)).toFixed(3)),
      bodyFraction: Number((bodyCount / fgCount).toFixed(3)),
      usedFallback,
      hue: Math.round(hue),
      chroma: Number(chroma.toFixed(1)),
    },
  };
}

// ---------------------------------------------------------------------------
// Guide-based sampler — use when the registration UI constrains the chip to a
// known circular guide (centered, filling the frame). This sidesteps chip
// LOCATION entirely, which is where background-subtraction fails on real photos
// (it locks onto a second chip in frame, or a busy background). Validated to
// recover sensible rim colors where deriveReferenceColor() returns the felt.
//
// It samples the chip's RIM annulus (the molded side color), which is exactly
// what shows on a chip's edge in a stack — so it matches the stack domain. The
// white center label and glare are excluded.

const RIM_INNER = 0.7; // fraction of guide radius: inside this is the label
const RIM_OUTER = 0.92; // outside this is the chip edge / background seam
// Same idea for the detector-polygon path: a poker chip's identifying colour is
// the rim / outer ring of the face, while the CENTRE is the printed inlay
// (often cream/white/artwork). Sampling the whole face lets the inlay dominate
// the histogram (silver -> cream, light-blue -> beige). Sampling only the outer
// ring matches what the stack edge shows. Fraction of chip radius; inside this
// is treated as inlay and skipped.
const POLY_RING_INNER = 0.55;

export interface GuideOptions {
  centerX?: number; // relative [0..1], default 0.5
  centerY?: number; // relative [0..1], default 0.5
  radiusFraction?: number; // guide radius / min(W,H), default 0.42 (~84% diameter)
}

export async function deriveReferenceColorFromGuide(
  buffer: Buffer,
  opts: GuideOptions = {}
): Promise<ReferenceColor | null> {
  const cx = opts.centerX ?? 0.5;
  const cy = opts.centerY ?? 0.5;
  const rf = opts.radiusFraction ?? 0.42;

  const { data, info } = await sharp(buffer)
    .rotate()
    .resize({ width: MAX_DIM, height: MAX_DIM, fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: W, height: H, channels } = info;

  const CX = cx * W, CY = cy * H, R = rf * Math.min(W, H);
  const rin = RIM_INNER * R, rout = RIM_OUTER * R;

  const hist = new Map<number, [number, number, number, number]>();
  const SHIFT = 8 - HIST_BITS;
  let n = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - CX, dy = y - CY;
      const dist = Math.hypot(dx, dy);
      if (dist < rin || dist > rout) continue; // rim annulus only
      const i = (y * W + x) * channels;
      if (channels === 4 && data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mn > GLARE_MIN_CHANNEL || mx < SHADOW_MAX_CHANNEL) continue;
      const [L, A, B] = labOf(r, g, b);
      const chroma = Math.hypot(A, B);
      if ((L > WHITE_L && chroma < WHITE_CHROMA) || L < BLACK_L) continue; // label/text
      if (L > HIGHLIGHT_L) continue; // tinted specular highlight, not body
      const key = ((r >> SHIFT) << (2 * HIST_BITS)) | ((g >> SHIFT) << HIST_BITS) | (b >> SHIFT);
      const e = hist.get(key);
      if (e) { e[0]++; e[1] += r; e[2] += g; e[3] += b; }
      else hist.set(key, [1, r, g, b]);
      n++;
    }
  }
  if (n === 0) return null;

  let best: [number, number, number, number] | null = null;
  for (const e of hist.values()) if (!best || e[0] > best[0]) best = e;
  if (!best) return null;

  const rgb: RGB = {
    r: Math.round(best[1] / best[0]),
    g: Math.round(best[2] / best[0]),
    b: Math.round(best[3] / best[0]),
  };
  const lab = rgbToLab(rgb);
  const chroma = Math.hypot(lab.a, lab.b);
  const hue = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
  return {
    rgb, hex: rgbToHex(rgb), lab, pixelCount: best[0],
    debug: {
      backgroundHex: "(guide: not estimated)",
      foregroundFraction: Number((n / (W * H)).toFixed(3)),
      bodyFraction: 1,
      usedFallback: false,
      hue: Math.round(hue),
      chroma: Number(chroma.toFixed(1)),
    },
  };
}

// ---------------------------------------------------------------------------
// Polygon sampler — use when a detector (your Roboflow reference model) has
// located the chip and returned a mask polygon. Samples the chip's colored body
// inside the polygon, dropping the white label, dark text, and glare, then
// takes the dominant remaining color (the rim). The polygon already excludes
// the background, so this is robust to busy scenes and other chips in frame.
//
// `img` must be the SAME pixels the detector saw (decode the normalized buffer
// you submitted to Roboflow). `polygon` must be in that image's coordinate
// space — scale the detector's points by image.width / response.image.width
// first, exactly as the stack route does.

function pointInPolygon(x: number, y: number, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function deriveReferenceColorFromPolygon(
  img: DecodedImage,
  polygon: Point[]
): ReferenceColor | null {
  if (polygon.length < 3) return null;
  const { data, width: W, height: H, channels } = img;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  minX = Math.max(0, Math.floor(minX));
  minY = Math.max(0, Math.floor(minY));
  maxX = Math.min(W - 1, Math.ceil(maxX));
  maxY = Math.min(H - 1, Math.ceil(maxY));

  // Chip centre + radius from the polygon, so we can sample the outer ring only
  // and skip the central inlay. For a roughly-circular chip outline the vertex
  // average is a good centre and the mean vertex distance a good radius.
  let cx = 0, cy = 0;
  for (const p of polygon) { cx += p.x; cy += p.y; }
  cx /= polygon.length; cy /= polygon.length;
  let rSum = 0;
  for (const p of polygon) rSum += Math.hypot(p.x - cx, p.y - cy);
  const rChip = rSum / polygon.length;
  const rInnerSq = (POLY_RING_INNER * rChip) ** 2;

  const SHIFT = 8 - HIST_BITS;
  const bodyHist = new Map<number, [number, number, number, number]>();
  const fgHist = new Map<number, [number, number, number, number]>();
  let fgCount = 0, bodyCount = 0;
  const add = (h: Map<number, [number, number, number, number]>, r: number, g: number, b: number) => {
    const key = ((r >> SHIFT) << (2 * HIST_BITS)) | ((g >> SHIFT) << HIST_BITS) | (b >> SHIFT);
    const e = h.get(key);
    if (e) { e[0]++; e[1] += r; e[2] += g; e[3] += b; }
    else h.set(key, [1, r, g, b]);
  };

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!pointInPolygon(x + 0.5, y + 0.5, polygon)) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy < rInnerSq) continue; // central inlay — skip, sample the rim
      const i = (y * W + x) * channels;
      if (channels === 4 && data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mn > GLARE_MIN_CHANNEL || mx < SHADOW_MAX_CHANNEL) continue;
      fgCount++;
      add(fgHist, r, g, b);
      const [L, A, B] = labOf(r, g, b);
      const chroma = Math.hypot(A, B);
      if ((L > WHITE_L && chroma < WHITE_CHROMA) || L < BLACK_L) continue;
      if (L > HIGHLIGHT_L) continue; // tinted specular highlight, not body
      bodyCount++;
      add(bodyHist, r, g, b);
    }
  }

  if (fgCount === 0) return null;
  const usedFallback = bodyCount < BODY_MIN_FRACTION * fgCount;
  const hist = usedFallback ? fgHist : bodyHist;
  let best: [number, number, number, number] | null = null;
  for (const e of hist.values()) if (!best || e[0] > best[0]) best = e;
  if (!best) return null;

  const rgb: RGB = {
    r: Math.round(best[1] / best[0]),
    g: Math.round(best[2] / best[0]),
    b: Math.round(best[3] / best[0]),
  };
  const lab = rgbToLab(rgb);
  const chroma = Math.hypot(lab.a, lab.b);
  const hue = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
  return {
    rgb,
    hex: rgbToHex(rgb),
    lab,
    pixelCount: best[0],
    debug: {
      backgroundHex: "(polygon: not estimated)",
      foregroundFraction: Number((fgCount / (W * H)).toFixed(3)),
      bodyFraction: Number((bodyCount / Math.max(1, fgCount)).toFixed(3)),
      usedFallback,
      hue: Math.round(hue),
      chroma: Number(chroma.toFixed(1)),
    },
  };
}
