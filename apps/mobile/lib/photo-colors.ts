// lib/photo-colors.ts
//
// Two brand colours from a photo, for onboarding's "Is this you?": the most
// common vivid hue and the next one well away from it. Quick rather than exact:
// the photo is shrunk to 32×32 and every pixel votes for one of 24 hue buckets,
// weighted by how saturated it is. Greys, near-blacks and near-whites don't
// vote, so a black-and-white photo gives null and the caller keeps the default
// look. The winners are nudged to a saturation and lightness that read as a
// brand colour on a reel.

import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { decode as decodeJpeg } from 'jpeg-js';
import { base64ToBytes } from '@/lib/frame-check';
import { t } from '@/lib/i18n';

export type PhotoColors = { primary: string; secondary: string | null };

const SIZE = 32;
const BUCKETS = 24;
/** The second colour has to sit at least this many buckets (15° each) from the first. */
const MIN_APART = 4;
/** Share of the pixels' total weight a bucket needs to count as a colour of the photo. */
const MIN_SHARE = 0.06;

export async function photoColors(uri: string): Promise<PhotoColors | null> {
    const out = await manipulateAsync(uri, [{ resize: { width: SIZE, height: SIZE } }], { compress: 0.9, format: SaveFormat.JPEG, base64: true });
    if (!out.base64) return null;
    const { data } = decodeJpeg(base64ToBytes(out.base64), { useTArray: true });

    const weight = new Array<number>(BUCKETS).fill(0);
    const sum = Array.from({ length: BUCKETS }, () => [0, 0, 0]);
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
        const [h, s, l] = toHsl(data[i], data[i + 1], data[i + 2]);
        if (s < 0.25 || l < 0.12 || l > 0.9) continue;
        const b = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
        weight[b] += s;
        sum[b][0] += data[i] * s;
        sum[b][1] += data[i + 1] * s;
        sum[b][2] += data[i + 2] * s;
        total += s;
    }
    if (total === 0) return null;

    // A bucket's score includes its neighbours, so a hue split across a border still wins.
    const score = weight.map((_, b) => weight[b] + 0.5 * (weight[(b + BUCKETS - 1) % BUCKETS] + weight[(b + 1) % BUCKETS]));
    const ranked = score.map((v, b) => [v, b]).sort((x, y) => y[0] - x[0]).map(([, b]) => b);
    const first = ranked[0];
    if (weight[first] < total * MIN_SHARE) return null;
    const apart = (a: number, b: number) => Math.min(Math.abs(a - b), BUCKETS - Math.abs(a - b));
    const second = ranked.find((b) => apart(b, first) >= MIN_APART && weight[b] >= total * MIN_SHARE * 0.5);

    const colourOf = (b: number) => brandify(sum[b][0] / weight[b], sum[b][1] / weight[b], sum[b][2] / weight[b]);
    return { primary: colourOf(first), secondary: second === undefined ? null : colourOf(second) };
}

/** "Teal and gold", "Teal", from the colours photoColors() returned, in the app's language. Display only. */
export function colorsName(c: PhotoColors): string {
    const a = hueName(c.primary);
    const b = c.secondary ? hueName(c.secondary) : null;
    const { hues, pair } = t.events.brandColors;
    const name = b && b !== a ? pair(hues[a], hues[b]) : hues[a];
    return name.charAt(0).toUpperCase() + name.slice(1);
}

type Hue = keyof typeof t.events.brandColors.hues;

const HUE_NAMES: [number, Hue][] = [
    [12, 'red'], [38, 'orange'], [58, 'gold'], [85, 'lime'], [150, 'green'], [185, 'teal'],
    [205, 'cyan'], [245, 'blue'], [265, 'indigo'], [295, 'violet'], [325, 'magenta'], [348, 'pink'], [360, 'red'],
];

function hueName(hex: string): Hue {
    const n = parseInt(hex.slice(1), 16);
    const [h] = toHsl((n >> 16) & 255, (n >> 8) & 255, n & 255);
    return HUE_NAMES.find(([max]) => h < max)?.[1] ?? 'red';
}

/** Keeps the hue, lifts dull colours and pulls extremes to a usable lightness. */
function brandify(r: number, g: number, b: number): string {
    const [h, s, l] = toHsl(r, g, b);
    return fromHsl(h, Math.max(s, 0.55), Math.min(0.6, Math.max(0.42, l)));
}

function toHsl(r: number, g: number, b: number): [number, number, number] {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
    const k = (n: number) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
