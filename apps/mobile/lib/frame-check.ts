// frame-check.ts
//
// Post-capture framing gate (option 2). Mirrors the blur check: it runs once on the
// captured photo and returns whether the shot is a usable row of side-on stacks.
// No worklets, no vision-camera — just expo-image-manipulator to shrink the image
// and a pure-JS JPEG decode to read pixels.
//
// This is a PRESENCE/SPREAD gate, not a strict arrangement classifier. Thresholds
// sit below the weakest real valid capture (flat single-chip row), so genuine shots
// pass; it catches felt, a hand, the floor, or a receding clump. Arrangement itself
// is steered by the wide-short viewfinder slot + the angle gate on the screen.
//
// Dependency: jpeg-js (pure JS, no native code). If your blur-detection already
// decodes JPEGs (it most likely uses jpeg-js too), import that decoder here instead
// and you add nothing new.
//   npx expo install expo-image-manipulator
//   npm i jpeg-js

import * as ImageManipulator from 'expo-image-manipulator';
import {decode as decodeJpeg} from 'jpeg-js';

// Analysis grid — matches the calibration that produced the thresholds below.
const GRID_W = 60;
const GRID_H = 14;

// A column counts as "vertically coherent" when its mean Lab std is below this.
const COL_UNIFORM_MAX = 9;
// Gate thresholds (calibrated against real valid captures; weakest was 0.28 / 15.8).
const FRAMING_MIN_UNIFORM = 0.20; // fraction of columns that are vertically coherent
const FRAMING_MIN_HVAR = 10;      // horizontal colour spread across the row

export interface FramingResult {
    ok: boolean;
    vUniformFrac: number;
    hVar: number;
}

function srgbToLinear(v: number): number {
    const c = v / 255;
    return c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92;
}

function rgbToLab(r: number, g: number, b: number): [number, number, number] {
    const rl = srgbToLinear(r), gl = srgbToLinear(g), bl = srgbToLinear(b);
    const X = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
    const Y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
    const Z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(X), fy = f(Y), fz = f(Z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function std(xs: number[]): number {
    let m = 0;
    for (let i = 0; i < xs.length; i++) m += xs[i];
    m /= xs.length;
    let v = 0;
    for (let i = 0; i < xs.length; i++) v += (xs[i] - m) * (xs[i] - m);
    return Math.sqrt(v / xs.length);
}

// Minimal base64 -> bytes (no Buffer/atob dependency, Hermes-safe).
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64ToBytes(b64: string): Uint8Array {
    const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
    const len = clean.length;
    const bytes = new Uint8Array((len * 3) >> 2);
    let p = 0, buf = 0, bits = 0;
    for (let i = 0; i < len; i++) {
        buf = (buf << 6) | B64.indexOf(clean[i]);
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes[p++] = (buf >> bits) & 0xff;
        }
    }
    return bytes;
}

// jpeg-js decodes to RGBA (4 bytes/pixel).
function scoreFraming(data: Uint8Array, w: number, h: number): FramingResult {
    let uniformCols = 0;
    const colMeanA: number[] = [];
    const colMeanB: number[] = [];
    for (let c = 0; c < w; c++) {
        const Ls: number[] = [], As: number[] = [], Bs: number[] = [];
        for (let r = 0; r < h; r++) {
            const i = (r * w + c) * 4; // RGBA stride
            const lab = rgbToLab(data[i], data[i + 1], data[i + 2]);
            Ls.push(lab[0]); As.push(lab[1]); Bs.push(lab[2]);
        }
        if ((std(Ls) + std(As) + std(Bs)) / 3 < COL_UNIFORM_MAX) uniformCols++;
        let ma = 0, mb = 0;
        for (let r = 0; r < h; r++) { ma += As[r]; mb += Bs[r]; }
        colMeanA.push(ma / h); colMeanB.push(mb / h);
    }
    const vUniformFrac = uniformCols / w;
    const hVar = std(colMeanA) + std(colMeanB);
    return {
        ok: vUniformFrac >= FRAMING_MIN_UNIFORM && hVar >= FRAMING_MIN_HVAR,
        vUniformFrac,
        hVar,
    };
}

/**
 * Full framing result for a captured image. Resizes to the analysis grid, decodes,
 * and scores. Throws only if manipulation/decoding genuinely fails.
 */
export async function checkFraming(uri: string): Promise<FramingResult> {
    const out = await ImageManipulator.manipulateAsync(
        uri,
        [{resize: {width: GRID_W, height: GRID_H}}],
        {compress: 1, format: ImageManipulator.SaveFormat.JPEG, base64: true},
    );
    if (!out.base64) return {ok: true, vUniformFrac: 1, hVar: 999}; // fail-open
    const {data, width, height} = decodeJpeg(base64ToBytes(out.base64), {useTArray: true});
    return scoreFraming(data as Uint8Array, width, height);
}

/**
 * Convenience boolean for the shutter handler, shaped like isImageBlurry.
 * FAIL-OPEN: any decode/resize error returns false (not bad), so a real capture is
 * never blocked by an analysis failure — same philosophy as the live gate.
 */
export async function isFramingBad(uri: string): Promise<boolean> {
    try {
        return !(await checkFraming(uri)).ok;
    } catch {
        return false;
    }
}
