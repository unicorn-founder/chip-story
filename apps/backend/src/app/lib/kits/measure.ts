// app/lib/kits/measure.ts
//
// Where the app draws on each piece, found in the cut-out art: the board's five
// card slots, the plate's two card slots, name bar and equity bar, the plain
// middle of each bubble, the cutaway card's title, art window and text box.
// All as fractions of the piece.
//
// The pieces are drawn to make this findable (prompts.ts): slots flat dark
// navy, bars flat white and light grey. What went wrong in the test kits, and
// is guarded here: a board slot merging with the frame's outline (filled in
// from the even spacing of the others), a plate whose panel is the bars' own
// colour (bars must be clearly separate, elongated shapes), a card's white rim
// swallowing its title bar (white touching the edge is the rim, not a field).
// A piece that still can't be measured is a MeasureFailed: it's drawn again.

import { regions, type Region, type Rgba } from '@/app/lib/kits/cutout';
import type { Box } from '@/app/lib/kits/types';

export class MeasureFailed extends Error {
    constructor(piece: string, why: string) {
        super(`${piece}: ${why}`);
        this.name = 'MeasureFailed';
    }
}

const navy = (d: Buffer, i: number) => d[i * 4 + 3] > 200 && d[i * 4] < 70 && d[i * 4 + 1] < 75 && d[i * 4 + 2] > 40 && d[i * 4 + 2] < 140 && d[i * 4 + 2] > d[i * 4] + 12;
const neutral = (d: Buffer, i: number) => Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < 22;
const white = (d: Buffer, i: number) => d[i * 4 + 3] > 200 && d[i * 4] > 232 && d[i * 4 + 1] > 232 && d[i * 4 + 2] > 232;
const grey = (d: Buffer, i: number) => d[i * 4 + 3] > 200 && d[i * 4] > 160 && d[i * 4] <= 236 && neutral(d, i);
/** White or cream: a card's fields. */
const light = (d: Buffer, i: number) => d[i * 4 + 3] > 200 && d[i * 4] > 205 && d[i * 4 + 1] > 200 && d[i * 4 + 2] > 190 && Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < 50;

const frac = (r: { x: number; y: number; w: number; h: number }, img: Rgba): Box => ({
    x: round(r.x / img.w), y: round(r.y / img.h), w: round(r.w / img.w), h: round(r.h / img.h),
});
const round = (v: number) => Math.round(v * 10000) / 10000;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/**
 * Card-shaped boxes about the size of the others (a slot, not the frame or a
 * speck): portrait, or for a plate's slots nearly square (the app fits a card
 * of the right shape inside), and filling their box the way a rounded
 * rectangle does — a round badge in shadow fills only ~79% of its box.
 */
function slotLike(found: Region[], img: Rgba, maxW: number, minRatio = 1.05): Region[] {
    const portrait = found.filter((r) => r.w < img.w * maxW && r.h / r.w > minRatio && r.h / r.w < 2.2 && r.n / (r.w * r.h) > 0.86);
    if (!portrait.length) return [];
    const m = median(portrait.map((r) => r.n));
    return portrait.filter((r) => r.n > m * 0.7 && r.n < m * 1.4);
}

export function measureBoard(img: Rgba): Box[] {
    const found = slotLike(regions(img, navy, Math.round(img.w * img.h * 0.004)), img, 0.3).sort((a, b) => a.x - b.x);
    if (found.length >= 5) return pickRow(found, 5, img).map((r) => frac(r, img));
    if (found.length < 3) throw new MeasureFailed('board', `found ${found.length} of 5 card slots`);
    // Some slots merged with the frame: the others are evenly spaced, so the gaps are where they were.
    const step = Math.min(...found.slice(1).map((r, i) => r.x - found[i].x));
    const missing = 5 - found.length;
    const fits: Region[][] = [];
    for (let back = 0; back <= missing; back++) {
        const x0 = found[0].x - back * step;
        const grid = Array.from({ length: 5 }, (_, k) => ({ ...found[0], x: Math.round(x0 + k * step) }));
        const covers = found.every((f) => grid.some((g) => Math.abs(g.x - f.x) < step * 0.25));
        if (covers && grid[0].x >= 0 && grid[4].x + grid[4].w <= img.w) fits.push(grid);
    }
    if (!fits.length) throw new MeasureFailed('board', 'card slots aren’t evenly spaced');
    // The row that sits most centrally in the frame.
    const centre = (g: Region[]) => Math.abs(g[0].x + (g[4].x + g[4].w - g[0].x) / 2 - img.w / 2);
    return fits.sort((a, b) => centre(a) - centre(b))[0].map((r) => frac(r, img));
}

/** `n` boxes in one row: the ones closest in height to each other. */
function pickRow(found: Region[], n: number, img: Rgba): Region[] {
    const ys = median(found.map((r) => r.y));
    const row = found.filter((r) => Math.abs(r.y - ys) < img.h * 0.12).sort((a, b) => b.n - a.n).slice(0, n);
    if (row.length < n) throw new MeasureFailed('board', 'card slots aren’t in one row');
    return row.sort((a, b) => a.x - b.x);
}

export function measureNameplate(img: Rgba): { slots: Box[]; name: Box; bar: Box } {
    const slots = slotLike(regions(img, navy, Math.round(img.w * img.h * 0.008)), img, 0.35, 0.85).sort((a, b) => a.x - b.x);
    if (slots.length < 2) throw new MeasureFailed('nameplate', `found ${slots.length} of 2 card slots`);
    const two = slots.slice(0, 2);
    // A plate, not a scene with a small plate in it: the cards fill most of its height, on its left.
    if (two.some((r) => r.h < img.h * 0.45) || two[1].x + two[1].w > img.w * 0.75) throw new MeasureFailed('nameplate', 'card slots are too small for the plate');
    const right = two[1].x + two[1].w;
    // Bars: long, flat shapes right of the cards, clearly apart from the panel (not the panel itself).
    const bar = (r: Region) => r.x >= right - 2 && r.w > img.w * 0.18 && r.w > r.h * 1.6 && r.h < img.h * 0.4;
    const names = regions(img, white, Math.round(img.w * img.h * 0.004)).filter(bar).sort((a, b) => b.n - a.n);
    const tracks = regions(img, grey, Math.round(img.w * img.h * 0.004)).filter(bar).sort((a, b) => b.n - a.n);
    const name = names[0];
    const track = tracks.find((t) => !name || t.y > name.y + name.h * 0.5);
    if (!name) throw new MeasureFailed('nameplate', 'no name bar');
    if (!track) throw new MeasureFailed('nameplate', 'no equity bar');
    return { slots: two.map((r) => frac(r, img)), name: frac(name, img), bar: frac(track, img) };
}

/**
 * A bubble's plain middle, where its words go: the area around the centre of
 * one colour, a little inside its edge. Falls back to the middle half.
 */
export function measureBubble(img: Rgba): Box {
    const c = ((img.h >> 1) * img.w + (img.w >> 1)) * 4;
    const [r0, g0, b0] = [img.data[c], img.data[c + 1], img.data[c + 2]];
    const same = (d: Buffer, i: number) => d[i * 4 + 3] > 200 && Math.abs(d[i * 4] - r0) + Math.abs(d[i * 4 + 1] - g0) + Math.abs(d[i * 4 + 2] - b0) < 70;
    const middle = regions(img, same, Math.round(img.w * img.h * 0.02))
        .find((r) => r.x <= img.w / 2 && r.x + r.w >= img.w / 2 && r.y <= img.h / 2 && r.y + r.h >= img.h / 2);
    if (!middle || middle.w < img.w * 0.2 || middle.h < img.h * 0.2 || middle.w > img.w * 0.95) return { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    const inset = { x: middle.x + middle.w * 0.08, y: middle.y + middle.h * 0.1, w: middle.w * 0.84, h: middle.h * 0.8 };
    return frac(inset, img);
}

export function measureCutaway(img: Rgba): { title: Box; art: Box; body: Box } {
    // Light fields (white, cream) inside the card; light touching the image's edge is its rim.
    const fields = regions(img, light, Math.round(img.w * img.h * 0.003))
        .filter((r) => r.x > 2 && r.y > 2 && r.x + r.w < img.w - 2 && r.y + r.h < img.h - 2 && r.w < img.w * 0.97);
    const title = fields.filter((r) => r.y < img.h * 0.25 && r.h < img.h * 0.15 && r.w > img.w * 0.3).sort((a, b) => a.y - b.y)[0];
    const body = fields.filter((r) => r.y > img.h * 0.5 && r.w > img.w * 0.4 && r.h < img.h * 0.4).sort((a, b) => b.n - a.n)[0];
    // The art window: plain, as asked; or, drawn in (the app covers it with the clip anyway),
    // the space between the title bar and the text box.
    let art: Region | { x: number; y: number; w: number; h: number } | undefined = [...fields]
        .filter((r) => r.w > img.w * 0.4 && r.h > img.h * 0.2 && (!body || r !== body))
        .sort((a, b) => b.n - a.n)[0];
    if (!art && title && body) {
        const top = title.y + title.h + img.h * 0.02, bottom = body.y - img.h * 0.02;
        art = { x: Math.min(title.x, body.x), y: top, w: Math.max(title.x + title.w, body.x + body.w) - Math.min(title.x, body.x), h: bottom - top };
    }
    if (!art || art.h < img.h * 0.2) throw new MeasureFailed('cutaway', 'no art window');
    return {
        title: title ? frac(title, img) : { x: 0.1, y: 0.03, w: 0.8, h: 0.06 },
        art: frac(art, img),
        body: body ? frac(body, img) : { x: 0.1, y: round((art.y + art.h) / img.h + 0.02), w: 0.8, h: 0.2 },
    };
}
