// app/lib/referenceColor.ts
// Derive an event_chip's reference color from its registration photo, in the
// same color domain as stack sampling. The dominant-color reducer (hue-binned,
// area-weighted) is SHARED with sampleColorInPolygon in color.ts so references
// and stack chips are reduced identically — a chip's blue body wins over its
// saturated edge accents on both sides.

import sharp from "sharp";
import {
  RGB, Lab, rgbToHex, rgbToLab, DecodedImage, Point,
  createDominantAccumulator, addDominantSample, resolveDominant,
} from "@/app/lib/color";

const MAX_DIM = 512;
const BORDER_FRACTION = 0.08; // width of the border frame used for background
const BG_DELTA = 28;          // Lab distance beyond which a pixel is "not background"
const GLARE_MIN_CHANNEL = 230;
const HIGHLIGHT_L = 90;
const SHADOW_MAX_CHANNEL = 30;
const WHITE_L = 78;           // L above this with low chroma = label/white
const WHITE_CHROMA = 14;
const BLACK_L = 18;           // L below this = text/black
const BODY_MIN_FRACTION = 0.05; // if colored body < this of chip, treat as neutral

export interface ReferenceColor {
  rgb: RGB;
  hex: string;
  lab: Lab;
  pixelCount: number;
  debug: {
    backgroundHex: string;
    foregroundFraction: number;
    bodyFraction: number;
    usedFallback: boolean;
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

function finalize(rgb: RGB, bgHex: string, fgCount: number, bodyCount: number, total: number, usedFallback: boolean): ReferenceColor {
  const lab = rgbToLab(rgb);
  const chroma = Math.hypot(lab.a, lab.b);
  const hue = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
  return {
    rgb,
    hex: rgbToHex(rgb),
    lab,
    pixelCount: usedFallback ? fgCount : bodyCount,
    debug: {
      backgroundHex: bgHex,
      foregroundFraction: Number((fgCount / Math.max(1, total)).toFixed(3)),
      bodyFraction: Number((bodyCount / Math.max(1, fgCount)).toFixed(3)),
      usedFallback,
      hue: Math.round(hue),
      chroma: Number(chroma.toFixed(1)),
    },
  };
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

  // --- 2/3. Foreground mask + colored-body subset, into hue accumulators -----
  const bodyAcc = createDominantAccumulator();
  const fgAcc = createDominantAccumulator();
  let fgCount = 0, bodyCount = 0;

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
      addDominantSample(fgAcc, r, g, b);

      const chroma = Math.hypot(A, B);
      const nearWhite = L > WHITE_L && chroma < WHITE_CHROMA;
      const nearBlack = L < BLACK_L;
      if (nearWhite || nearBlack || L > HIGHLIGHT_L) continue;
      bodyCount++;
      addDominantSample(bodyAcc, r, g, b);
    }
  }

  if (fgCount === 0) return null;
  const usedFallback = bodyCount < BODY_MIN_FRACTION * fgCount;
  const rgb = resolveDominant(usedFallback ? fgAcc : bodyAcc);
  if (!rgb) return null;
  return finalize(rgb, rgbToHex(bgRgb), fgCount, bodyCount, W * H, usedFallback);
}

// ---------------------------------------------------------------------------
// Guide-based sampler — samples the chip's RIM annulus (the molded side color),
// which is what shows on a chip's edge in a stack.

const RIM_INNER = 0.7;
const RIM_OUTER = 0.92;
const POLY_RING_INNER = 0.55; // inside this fraction of chip radius = central inlay, skipped

export interface GuideOptions {
  centerX?: number;
  centerY?: number;
  radiusFraction?: number;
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

  const acc = createDominantAccumulator();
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
      if (L > HIGHLIGHT_L) continue; // tinted specular highlight
      addDominantSample(acc, r, g, b);
      n++;
    }
  }
  if (n === 0) return null;
  const rgb = resolveDominant(acc);
  if (!rgb) return null;

  const lab = rgbToLab(rgb);
  const chroma = Math.hypot(lab.a, lab.b);
  const hue = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
  return {
    rgb, hex: rgbToHex(rgb), lab, pixelCount: n,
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
// Polygon sampler — detector located the chip and returned a mask polygon.
// Samples the outer ring (skipping the central inlay) and reduces with the
// shared hue-binned dominant.

function pointInPolygon(x: number, y: number, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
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
    if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
  }
  minX = Math.max(0, Math.floor(minX)); minY = Math.max(0, Math.floor(minY));
  maxX = Math.min(W - 1, Math.ceil(maxX)); maxY = Math.min(H - 1, Math.ceil(maxY));

  // Chip centre + radius from the polygon, to sample the outer ring only.
  let cx = 0, cy = 0;
  for (const p of polygon) { cx += p.x; cy += p.y; }
  cx /= polygon.length; cy /= polygon.length;
  let rSum = 0;
  for (const p of polygon) rSum += Math.hypot(p.x - cx, p.y - cy);
  const rChip = rSum / polygon.length;
  const rInnerSq = (POLY_RING_INNER * rChip) ** 2;

  const bodyAcc = createDominantAccumulator();
  const fgAcc = createDominantAccumulator();
  let fgCount = 0, bodyCount = 0;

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
      addDominantSample(fgAcc, r, g, b);
      const [L, A, B] = labOf(r, g, b);
      const chroma = Math.hypot(A, B);
      if ((L > WHITE_L && chroma < WHITE_CHROMA) || L < BLACK_L) continue;
      if (L > HIGHLIGHT_L) continue;
      bodyCount++;
      addDominantSample(bodyAcc, r, g, b);
    }
  }

  if (fgCount === 0) return null;
  const usedFallback = bodyCount < BODY_MIN_FRACTION * fgCount;
  const rgb = resolveDominant(usedFallback ? fgAcc : bodyAcc);
  if (!rgb) return null;
  return finalize(rgb, "(polygon: not estimated)", fgCount, bodyCount, W * H, usedFallback);
}