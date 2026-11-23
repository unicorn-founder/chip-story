// GENERATED from apps/web/src/lib/reel/platforms.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/platforms.ts
//
// Where TikTok, Instagram Reels and YouTube Shorts draw their own UI over a
// 9:16 video: the top bar, the caption and username, the button column. Each
// platform is a list of zones, as fractions of the 1080×1920 frame.
//
// TikTok's and Reels' numbers are the phone's (apps/mobile/lib/hand/
// platforms.ts — keep them in step); Shorts is new here, a first approximation
// from the app's layout. Tune them against real screenshots and everything
// follows: the editor's safe-area overlay, the check before export, and Fix it.
//
// Pure geometry: no network, no DOM, instant.

import type { Platform } from './web-types';
import type { SafeArea } from './types';

/** A rectangle as fractions of the frame: x and w of its width, y and h of its height. */
export interface Rect { x: number; y: number; w: number; h: number }

export interface Zone extends Rect {
    id: string;
    /** What the platform draws there, as a warning says it: "caption", "buttons". */
    label: string;
}

/** A safe-area choice that has zones: every SafeArea but 'off'. */
export type ZonePlatform = Exclude<SafeArea, 'off'>;

export interface PlatformZones {
    id: ZonePlatform;
    name: string;
    /** Short, for the stage's switch. */
    short: string;
    /** The platform as Ready to post names it. */
    platform: Platform;
    zones: Zone[];
}

export const FRAME_W = 1080;
export const FRAME_H = 1920;

/** A zone in pixels of the 1080×1920 frame. */
const px = (id: string, label: string, x: number, y: number, w: number, h: number): Zone => ({ id, label, x: x / FRAME_W, y: y / FRAME_H, w: w / FRAME_W, h: h / FRAME_H });

export const PLATFORM_ZONES: PlatformZones[] = [
    {
        id: 'tiktok', name: 'TikTok', short: 'TikTok', platform: 'tiktok',
        zones: [
            px('tabs', 'tabs', 0, 0, 1080, 150),
            px('caption', 'caption', 0, 1440, 1080, 480),
            px('buttons', 'buttons', 920, 700, 160, 800),
        ],
    },
    {
        id: 'reels', name: 'Instagram Reels', short: 'Reels', platform: 'instagram',
        zones: [
            px('header', 'header', 0, 0, 1080, 220),
            px('caption', 'caption', 0, 1500, 1080, 420),
            px('buttons', 'buttons', 940, 900, 140, 750),
        ],
    },
    {
        id: 'shorts', name: 'YouTube Shorts', short: 'Shorts', platform: 'youtube',
        zones: [
            px('top', 'top bar', 0, 0, 1080, 140),
            px('caption', 'title', 0, 1420, 1080, 500),
            px('buttons', 'buttons', 910, 760, 170, 840),
        ],
    },
];

export const ALL_ZONE_PLATFORMS: ZonePlatform[] = PLATFORM_ZONES.map((p) => p.id);

export function zonesOf(id: ZonePlatform): PlatformZones {
    return PLATFORM_ZONES.find((p) => p.id === id)!;
}

/** Room kept between a layer and the platform UI, in frame pixels. */
const MARGIN_X = 36 / FRAME_W;
const MARGIN_Y = 24 / FRAME_H;
const EDGE = 0.001;

/** The safe area as edges: everything between them is clear of the platforms' UI. */
export interface Safe { left: number; top: number; right: number; bottom: number }

/**
 * The rectangle left clear by these platforms, as the phone works it out:
 * below every full-width top bar, above every full-width bottom bar, left of
 * every button column, less a margin. The area beside a button column above or
 * below it is clear too; the rectangle leaves it out to stay one simple box.
 */
export function safeFor(ids: ZonePlatform[]): Safe {
    const zones = PLATFORM_ZONES.filter((p) => ids.includes(p.id)).flatMap((p) => p.zones);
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

/** A zone a layer runs into. */
export interface Hit { platform: ZonePlatform; zone: Zone }

/** Overlaps smaller than this (a sliver along an edge, fractions of the frame) don't count. */
const SLIVER = 4 / FRAME_W;

function overlaps(a: Rect, b: Rect): boolean {
    const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return dx > SLIVER && dy > SLIVER * (FRAME_W / FRAME_H);
}

/** The zones of these platforms that `box` runs into. */
export function coverage(box: Rect, ids: ZonePlatform[]): Hit[] {
    return PLATFORM_ZONES.filter((p) => ids.includes(p.id)).flatMap((p) => p.zones.filter((z) => overlaps(box, z)).map((zone) => ({ platform: p.id, zone })));
}

/** "TikTok caption", "Reels buttons and Shorts title". */
export function hitText(hits: Hit[]): string {
    const parts = [...new Set(hits.map((h) => `${zonesOf(h.platform).short} ${h.zone.label}`))];
    return parts.length <= 2 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** "TikTok and Shorts" from a list of platforms. */
export function platformList(ids: ZonePlatform[]): string {
    const names = ids.map((id) => zonesOf(id).short);
    return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The vertical centre (fraction of the frame) nearest to where `box` is now
 * at which it runs into none of these platforms' zones, nor any of `avoid`
 * (the other layers showing at the same time); null when no height clears
 * them. Moves only up and down: the layers keep their horizontal place.
 */
export function clearY(box: Rect, ids: ZonePlatform[], avoid: Rect[] = []): number | null {
    const centre = box.y + box.h / 2;
    const step = 4 / FRAME_H;
    const clear = (c: number) => {
        const b = { ...box, y: c - box.h / 2 };
        return coverage(b, ids).length === 0 && !avoid.some((a) => overlaps(b, a));
    };
    const lo = box.h / 2 + MARGIN_Y, hi = 1 - box.h / 2 - MARGIN_Y;
    for (let d = 0; d <= 1; d += step) {
        for (const c of [centre - d, centre + d]) {
            if (c >= lo && c <= hi && clear(c)) {
                // A margin's worth further in, so the box doesn't sit on the zone's edge.
                const nudge = c < centre ? -MARGIN_Y : c > centre ? MARGIN_Y : 0;
                return clear(c + nudge) && c + nudge >= lo && c + nudge <= hi ? c + nudge : c;
            }
        }
    }
    return null;
}
