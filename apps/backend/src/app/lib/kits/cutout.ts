// app/lib/kits/cutout.ts
//
// Pieces are drawn on flat magenta; this takes it out. Each pixel's alpha comes
// from how magenta it is (min(r, b) − g), and an edge pixel's colour is
// un-mixed from the magenta it was blended with, so outlines keep no pink
// fringe. Then the piece is trimmed to its artwork, and the sticker sheet is
// split into its stickers. Pure sharp, no model.

import sharp from 'sharp';
import { KEY } from '@/app/lib/kits/prompts';

/** An RGBA image in memory. */
export interface Rgba { data: Buffer; w: number; h: number }

/** Magenta strength at or above which a pixel is fully background, and below which fully art. */
const KEY_FULL = 190;
const KEY_SPAN = 110;

export async function decode(png: Buffer): Promise<Rgba> {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, w: info.width, h: info.height };
}

export function keyOut(img: Rgba): Rgba {
    const out = Buffer.alloc(img.w * img.h * 4);
    const K = [KEY.r, KEY.g, KEY.b];
    for (let i = 0; i < img.w * img.h; i++) {
        const r = img.data[i * 4], g = img.data[i * 4 + 1], b = img.data[i * 4 + 2];
        const a = Math.max(0, Math.min(1, (KEY_FULL - (Math.min(r, b) - g)) / KEY_SPAN));
        // Fully transparent pixels keep no colour, so scaling can't bleed the key into edges.
        let c = a === 0 ? [0, 0, 0] : [r, g, b];
        if (a > 0 && a < 1) c = c.map((v, k) => Math.max(0, Math.min(255, (v - (1 - a) * K[k]) / a)));
        out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = Math.round(a * 255);
    }
    return { data: out, w: img.w, h: img.h };
}

export interface Region { x: number; y: number; w: number; h: number; n: number }

/** Connected areas of pixels passing `test` (4-neighbour), as bounding boxes, biggest first. */
export function regions(img: Rgba, test: (d: Buffer, i: number) => boolean, minArea: number): Region[] {
    const { w, h, data } = img;
    const seen = new Uint8Array(w * h);
    const out: Region[] = [];
    const stack: number[] = [];
    for (let s = 0; s < w * h; s++) {
        if (seen[s] || !test(data, s)) continue;
        let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
        seen[s] = 1; stack.push(s);
        while (stack.length) {
            const p = stack.pop()!;
            const x = p % w, y = (p / w) | 0;
            n++;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
            const near = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
            for (const q of near) {
                if (q < 0 || q >= w * h || seen[q] || !test(data, q)) continue;
                seen[q] = 1; stack.push(q);
            }
        }
        if (n >= minArea) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n });
    }
    return out.sort((a, b) => b.n - a.n);
}

const solid = (d: Buffer, i: number) => d[i * 4 + 3] > 40;

export function crop(img: Rgba, r: { x: number; y: number; w: number; h: number }): Rgba {
    const out = Buffer.alloc(r.w * r.h * 4);
    for (let y = 0; y < r.h; y++) img.data.copy(out, y * r.w * 4, ((r.y + y) * img.w + r.x) * 4, ((r.y + y) * img.w + r.x + r.w) * 4);
    return { data: out, w: r.w, h: r.h };
}

/** The piece cut to the box around its artwork (specks under ~0.2% of the image are ignored). */
export function trim(img: Rgba): Rgba {
    const parts = regions(img, solid, Math.max(200, Math.round(img.w * img.h * 0.002)));
    if (!parts.length) return img;
    const x0 = Math.min(...parts.map((p) => p.x)), y0 = Math.min(...parts.map((p) => p.y));
    const x1 = Math.max(...parts.map((p) => p.x + p.w)), y1 = Math.max(...parts.map((p) => p.y + p.h));
    return crop(img, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}

/** The four stickers of a sheet, in reading order: top left, top right, bottom left, bottom right. */
export function splitStickers(img: Rgba): Rgba[] {
    const parts = regions(img, solid, Math.round(img.w * img.h * 0.01)).slice(0, 4);
    const rows = [...parts].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    const ordered = rows.length === 4 ? [...rows.slice(0, 2).sort((a, b) => a.x - b.x), ...rows.slice(2).sort((a, b) => a.x - b.x)] : rows;
    return ordered.map((r) => crop(img, r));
}

export function toPng(img: Rgba): Promise<Buffer> {
    return sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
}
