// lib/hand/platforms.ts
//
// Where Instagram and TikTok draw their own UI over a 9:16 video: the header,
// the caption and username, the button column, the story progress and reply
// bars. Each platform is a list of zones, as fractions of the 1080×1920 frame.
// The numbers are first approximations from the apps' layouts; tune them here,
// against real screenshots, and everything else follows:
//
//   SAFE         — what is left once every platform's zones are taken out (less
//                  a margin): auto edit lays a reel out inside it
//   coverage     — which zones a layer's box runs into, for the editor's
//                  warnings and the check before export
//   intoSafe     — the nearest placement that brings a box inside the safe area
//
// Pure geometry on boxes the app already measures: no network, instant.
// Which platforms a creator posts to is remembered on the phone.

import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { t } from '@/lib/i18n';
import type { ReelMessages } from '@/lib/i18n/reel/en';

export type PlatformId = 'ig-reels' | 'ig-stories' | 'tiktok';

/** A rectangle as fractions of the frame: x and w of its width, y and h of its height. */
export interface Rect { x: number; y: number; w: number; h: number }

type ZoneId = keyof ReelMessages['platforms']['zones'];

export interface Zone extends Rect {
    id: string;
    /** What the platform draws there, as the warning says it, in the app's language: "caption", "buttons". */
    label: string;
}

export interface Platform {
    id: PlatformId;
    name: string;
    /** Short, for the preview toggle. */
    short: string;
    zones: Zone[];
}

const W = 1080;
const H = 1920;
/** A zone in pixels of the 1080×1920 frame, labelled from its id. */
const px = (id: ZoneId, x: number, y: number, w: number, h: number): Zone => ({ id, label: t.reel.platforms.zones[id], x: x / W, y: y / H, w: w / W, h: h / H });

export const PLATFORMS: Platform[] = [
    {
        id: 'ig-reels', name: 'Instagram Reels', short: 'IG Reels',
        zones: [
            px('header', 0, 0, 1080, 220),
            px('caption', 0, 1500, 1080, 420),
            px('buttons', 940, 900, 140, 750),
        ],
    },
    {
        id: 'ig-stories', name: 'Instagram Stories', short: 'IG Stories',
        zones: [
            px('top', 0, 0, 1080, 250),
            px('reply', 0, 1670, 1080, 250),
        ],
    },
    {
        id: 'tiktok', name: 'TikTok', short: 'TikTok',
        zones: [
            px('tabs', 0, 0, 1080, 150),
            px('caption', 0, 1440, 1080, 480),
            px('buttons', 920, 700, 160, 800),
        ],
    },
];

export const ALL_PLATFORMS: PlatformId[] = PLATFORMS.map((p) => p.id);

export function platformOf(id: PlatformId): Platform {
    return PLATFORMS.find((p) => p.id === id)!;
}

/** Room kept between a layer and the platform UI, in frame pixels. */
const MARGIN_X = 36 / W;
const MARGIN_Y = 24 / H;

/** The safe area as edges: everything between them is clear of the platforms' UI. */
export interface Safe { left: number; top: number; right: number; bottom: number }

const EDGE = 0.001;

/**
 * The rectangle left clear by these platforms: below every full-width top bar,
 * above every full-width bottom bar, left of every button column (and right of
 * any on the left), less a margin. A button column only covers part of the
 * height, so the area beside it above or below is clear too; the rectangle
 * leaves that out to stay one simple box.
 */
export function safeFor(ids: PlatformId[]): Safe {
    const zones = PLATFORMS.filter((p) => ids.includes(p.id)).flatMap((p) => p.zones);
    let top = 0, bottom = 1, left = 0, right = 1;
    for (const z of zones) {
        const full = z.w >= 1 - EDGE;
        if (full && z.y <= EDGE) top = Math.max(top, z.y + z.h);
        else if (full && z.y + z.h >= 1 - EDGE) bottom = Math.min(bottom, z.y);
        else if (z.x + z.w >= 1 - EDGE) right = Math.min(right, z.x);
        else if (z.x <= EDGE) left = Math.max(left, z.x + z.w);
    }
    return { left: left + MARGIN_X, top: top + MARGIN_Y, right: right - MARGIN_X, bottom: bottom - MARGIN_Y };
}

/** Clear of every platform's UI: where auto edit lays a reel out. */
export const SAFE: Safe = safeFor(ALL_PLATFORMS);

/** A zone a layer runs into. */
export interface Hit { platform: PlatformId; zone: Zone }

/** Overlaps smaller than this (a sliver along an edge, fractions of the frame) don't count. */
const SLIVER = 4 / W;

function overlaps(a: Rect, b: Rect): boolean {
    const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return dx > SLIVER && dy > SLIVER * (W / H);
}

/** The zones of these platforms that `box` runs into. */
export function coverage(box: Rect, ids: PlatformId[]): Hit[] {
    return PLATFORMS.filter((p) => ids.includes(p.id)).flatMap((p) => p.zones.filter((z) => overlaps(box, z)).map((zone) => ({ platform: p.id, zone })));
}

/** "TikTok caption", "Instagram Reels buttons and TikTok buttons", in the app's language. */
export function hitText(hits: Hit[]): string {
    const w = t.reel.platforms;
    const parts = [...new Set(hits.map((h) => w.zone(platformOf(h.platform).name, h.zone.label)))];
    return parts.length <= 2 ? parts.join(` ${w.and} `) : `${parts.slice(0, -1).join(', ')} ${w.and} ${parts[parts.length - 1]}`;
}

/** A placement: its top-left corner (fractions of the frame) and a scale from that corner. */
export interface Place { x: number; y: number; scale: number }

/**
 * The nearest placement that brings `box` (where the layer at `place` shows
 * now) inside `safe`: shrunk first if it is wider or taller than the safe
 * area — about the placement's corner, which is how a scale applies — then
 * moved the least distance that puts it inside.
 */
export function intoSafe<P extends Place>(box: Rect, place: P, safe: Safe): P {
    const sw = safe.right - safe.left, sh = safe.bottom - safe.top;
    const f = Math.min(1, sw / box.w, sh / box.h);
    const b = { x: place.x + (box.x - place.x) * f, y: place.y + (box.y - place.y) * f, w: box.w * f, h: box.h * f };
    const dx = b.x < safe.left ? safe.left - b.x : b.x + b.w > safe.right ? safe.right - (b.x + b.w) : 0;
    const dy = b.y < safe.top ? safe.top - b.y : b.y + b.h > safe.bottom ? safe.bottom - (b.y + b.h) : 0;
    return { ...place, x: place.x + dx, y: place.y + dy, scale: place.scale * f };
}

/** The smallest rectangle around both. */
export function union(a: Rect, b: Rect): Rect {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

// ── Where the creator posts ───────────────────────────────────────────

const KEY = 'reel_platforms_v1';
let postingTo: PlatformId[] = ALL_PLATFORMS;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

void AsyncStorage.getItem(KEY).then((v) => {
    const ids = v ? (JSON.parse(v) as PlatformId[]).filter((id) => ALL_PLATFORMS.includes(id)) : null;
    if (ids?.length) { postingTo = ids; emit(); }
}).catch(() => {});

/** The platforms the coverage check checks: all three until the creator says otherwise. */
export function getPostingTo(): PlatformId[] {
    return postingTo;
}

/** Turns one platform on or off; the last one stays on. */
export function togglePostingTo(id: PlatformId) {
    const next = postingTo.includes(id) ? postingTo.filter((x) => x !== id) : ALL_PLATFORMS.filter((x) => x === id || postingTo.includes(x));
    if (!next.length) return;
    postingTo = next;
    void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
    emit();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => postingTo;

export function usePostingTo(): PlatformId[] {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
