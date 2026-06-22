// app/lib/color.ts
// Decode an image to raw pixels once, sample average / dominant color inside
// each segmentation polygon, plus color-space helpers for matching.

import sharp from "sharp";

export interface Point { x: number; y: number; }
export interface RGB { r: number; g: number; b: number; }
export interface Lab { L: number; a: number; b: number; }

export interface ColorResult {
  rgb: RGB;                          // mean color across the mask
  hex: string;                       // mean color as hex
  lab: Lab;                          // mean color in CIE Lab (D65)
  dominant: { rgb: RGB; hex: string }; // hue-binned dominant (robust for striped chips)
  pixelCount: number;                // how many pixels fell inside the polygon
}

export interface DecodedImage {
  data: Buffer;     // RGBA, row-major
  width: number;
  height: number;
  channels: number; // 4 (we force alpha)
}

/**
 * Decode an image buffer into a flat RGBA pixel buffer.
 * `.rotate()` bakes in EXIF orientation so pixel coordinates always match
 * what the model saw.
 */
export async function decodeImage(buffer: Buffer): Promise<DecodedImage> {
  const { data, info } = await sharp(buffer)
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

  return { data, width: info.width, height: info.height, channels: info.channels };
}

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

// --- Robust dominant color via area-weighted hue binning --------------------
// A chip's body is ONE hue spread across many shades (lit/mid/shadow); a small
// accent (edge insert, fleck) is one tight, saturated cluster. An RGB histogram
// mode lets the accent win because the body fragments across buckets. Binning by
// HUE and weighting by pixel COUNT collapses every shade of the body into one
// bin so the largest *area* wins. A mostly-achromatic region falls back to a
// neutral mean (white/gray/black chips). Shared by the stack sampler below and
// the reference samplers in referenceColor.ts so both sides reduce identically.
export const GLARE_MIN_CHANNEL = 230; // min(r,g,b) above this = specular highlight
export const SHADOW_MAX_CHANNEL = 30; // max(r,g,b) below this = deep shadow
export const HIGHLIGHT_L = 90;        // L above this = blown highlight / white inlay
const HUE_BINS = 36;                  // 10° per bin
const DOM_MIN_CHROMA = 12;            // below this a pixel has no reliable hue
const DOM_NEUTRAL_FRACTION = 0.15;    // < this share chromatic => neutral region

export interface DominantAccumulator {
  hue: Float64Array;     // HUE_BINS * 4 -> [n, sumR, sumG, sumB] per bin
  neutral: Float64Array; // [n, sumR, sumG, sumB]
}

export function createDominantAccumulator(): DominantAccumulator {
  return { hue: new Float64Array(HUE_BINS * 4), neutral: new Float64Array(4) };
}

// Feed pixels that already passed glare/shadow/highlight rejection.
export function addDominantSample(acc: DominantAccumulator, r: number, g: number, b: number): void {
  const { a, b: bb } = rgbToLab({ r, g, b });
  const chroma = Math.hypot(a, bb);
  if (chroma < DOM_MIN_CHROMA) {
    acc.neutral[0]++; acc.neutral[1] += r; acc.neutral[2] += g; acc.neutral[3] += b;
    return;
  }
  let hue = (Math.atan2(bb, a) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  const o = Math.min(HUE_BINS - 1, Math.floor(hue / (360 / HUE_BINS))) * 4;
  acc.hue[o]++; acc.hue[o + 1] += r; acc.hue[o + 2] += g; acc.hue[o + 3] += b;
}

export function resolveDominant(acc: DominantAccumulator): RGB | null {
  let chrom = 0;
  for (let i = 0; i < HUE_BINS; i++) chrom += acc.hue[i * 4];
  const total = chrom + acc.neutral[0];
  if (total === 0) return null;

  // Mostly achromatic => neutral chip; return the neutral mean.
  if (chrom < DOM_NEUTRAL_FRACTION * total) {
    const n = acc.neutral[0];
    if (n === 0) return null;
    return {
      r: Math.round(acc.neutral[1] / n),
      g: Math.round(acc.neutral[2] / n),
      b: Math.round(acc.neutral[3] / n),
    };
  }

  // Heaviest hue bin, merged with its two neighbours so a body straddling a bin
  // edge isn't split in two.
  let bestBin = 0, bestN = -1;
  for (let i = 0; i < HUE_BINS; i++) if (acc.hue[i * 4] > bestN) { bestN = acc.hue[i * 4]; bestBin = i; }
  let n = 0, R = 0, G = 0, B = 0;
  for (let d = -1; d <= 1; d++) {
    const o = ((((bestBin + d) % HUE_BINS) + HUE_BINS) % HUE_BINS) * 4;
    n += acc.hue[o]; R += acc.hue[o + 1]; G += acc.hue[o + 2]; B += acc.hue[o + 3];
  }
  if (n === 0) return null;
  return { r: Math.round(R / n), g: Math.round(G / n), b: Math.round(B / n) };
}

/**
 * Mean + hue-binned dominant color of all pixels inside `polygon`.
 * `rgb`/`lab` are the plain mean (kept for compatibility); `dominant` is the
 * robust hue-binned color the matcher should prefer. Returns null if no pixels
 * fall inside.
 */
export function sampleColorInPolygon(img: DecodedImage, polygon: Point[]): ColorResult | null {
  if (polygon.length < 3) return null;
  const { data, width, height, channels } = img;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
  }
  minX = Math.max(0, Math.floor(minX)); minY = Math.max(0, Math.floor(minY));
  maxX = Math.min(width - 1, Math.ceil(maxX)); maxY = Math.min(height - 1, Math.ceil(maxY));

  let rSum = 0, gSum = 0, bSum = 0, count = 0;
  const dom = createDominantAccumulator();

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!pointInPolygon(x + 0.5, y + 0.5, polygon)) continue;
      const idx = (y * width + x) * channels;
      if (channels === 4 && data[idx + 3] < 128) continue;

      const r = data[idx], g = data[idx + 1], b = data[idx + 2];
      rSum += r; gSum += g; bSum += b; count++;            // mean over ALL pixels

      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mn > GLARE_MIN_CHANNEL || mx < SHADOW_MAX_CHANNEL) continue; // glare / shadow
      if (rgbToLab({ r, g, b }).L > HIGHLIGHT_L) continue;            // highlight / white inlay
      addDominantSample(dom, r, g, b);                                 // dominant over body pixels
    }
  }

  if (count === 0) return null;

  const avg: RGB = { r: Math.round(rSum / count), g: Math.round(gSum / count), b: Math.round(bSum / count) };
  const domRgb = resolveDominant(dom) ?? avg; // fall back to mean if nothing survived the filters

  return {
    rgb: avg,
    hex: rgbToHex(avg),
    lab: rgbToLab(avg),
    dominant: { rgb: domRgb, hex: rgbToHex(domRgb) },
    pixelCount: count,
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Tolerant hex parser: accepts "#rgb", "#rrggbb", with or without the hash. */
export function hexToRgb(hex: string): RGB | null {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

/** sRGB -> CIE Lab (D65 reference white). */
export function rgbToLab({ r, g, b }: RGB): Lab {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92;
  });
  const [rl, gl, bl] = lin;

  let X = rl * 0.4124 + gl * 0.3576 + bl * 0.1805;
  let Y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
  let Z = rl * 0.0193 + gl * 0.1192 + bl * 0.9505;
  X /= 0.95047; Y /= 1.0; Z /= 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/**
 * CIEDE2000 color difference between two Lab colors.
 * Smaller = more similar. ~1.0 is the just-noticeable-difference threshold.
 */
export function deltaE2000(lab1: Lab, lab2: Lab): number {
  const { L: L1, a: a1, b: b1 } = lab1;
  const { L: L2, a: a2, b: b2 } = lab2;

  const kL = 1, kC = 1, kH = 1;
  const deg2rad = Math.PI / 180;
  const rad2deg = 180 / Math.PI;

  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);
  const Cbar = (C1 + C2) / 2;

  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;

  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);

  const h1p = hpf(b1, a1p);
  const h2p = hpf(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  const dhp = dhpf(C1p, C2p, h1p, h2p);
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * deg2rad) / 2);

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  const hbarp = ahpf(C1p, C2p, h1p, h2p);

  const T =
      1 -
      0.17 * Math.cos((hbarp - 30) * deg2rad) +
      0.24 * Math.cos(2 * hbarp * deg2rad) +
      0.32 * Math.cos((3 * hbarp + 6) * deg2rad) -
      0.2 * Math.cos((4 * hbarp - 63) * deg2rad);

  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(2 * dTheta * deg2rad) * RC;

  return Math.sqrt(
      Math.pow(dLp / (kL * SL), 2) +
      Math.pow(dCp / (kC * SC), 2) +
      Math.pow(dHp / (kH * SH), 2) +
      RT * (dCp / (kC * SC)) * (dHp / (kH * SH))
  );

  function hpf(bb: number, ap: number): number {
    if (bb === 0 && ap === 0) return 0;
    const angle = Math.atan2(bb, ap) * rad2deg;
    return angle >= 0 ? angle : angle + 360;
  }
  function dhpf(c1p: number, c2p: number, hh1p: number, hh2p: number): number {
    if (c1p * c2p === 0) return 0;
    const diff = hh2p - hh1p;
    if (Math.abs(diff) <= 180) return diff;
    return diff > 180 ? diff - 360 : diff + 360;
  }
  function ahpf(c1p: number, c2p: number, hh1p: number, hh2p: number): number {
    if (c1p * c2p === 0) return hh1p + hh2p;
    const diff = Math.abs(hh1p - hh2p);
    const sum = hh1p + hh2p;
    if (diff <= 180) return sum / 2;
    return sum < 360 ? (sum + 360) / 2 : (sum - 360) / 2;
  }
}