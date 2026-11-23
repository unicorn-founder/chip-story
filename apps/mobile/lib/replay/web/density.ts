// GENERATED from apps/web/src/lib/reel/density.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/density.ts
//
// How busy: one number, 0..1, for how much of the screen a reel's overlays may
// take (the phone's lib/hand/density.ts, Figma "Reel styles — kits, density,
// chat", Spec · How busy). Every layer a style kit lays out
// (lib/reel/kit-layout.ts) has a priority; the least important go first as the
// reel gets calmer, what stays shrinks towards the point it's anchored at, and
// one-off callouts leave sooner. Measured on the phone on AK vs 99 with
// Chipmon: Clean (0.2) covers about 4% of the screen over time, Balanced (0.5)
// 6%, Loud (1) 17%.
//
// Layers without a priority (everything the creator adds, and every reel
// without a kit) always show, as placed. The renderer (render.ts) draws the
// layers presentLayers returns, at the scale shownScale gives; the timeline
// keeps showing them as placed. Audio layers go by the Sounds level instead.

import type { KitPart, ReelDoc, ReelLayer } from './types';

export const DEFAULT_DENSITY = 0.5;

/** The three stops on the slider. */
export const DENSITY_STOPS = [
    { value: 0.2, label: 'Clean' },
    { value: 0.5, label: 'Balanced' },
    { value: 1, label: 'Loud' },
] as const;

/** The reel's How busy: its own, else the creator's default, else Balanced. */
export function densityOf(doc: Pick<ReelDoc, 'density'>, profileDensity?: number | null): number {
    const v = doc.density ?? profileDensity ?? DEFAULT_DENSITY;
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : DEFAULT_DENSITY;
}

/** The nearest stop's name: "Balanced". */
export function densityLabel(v: number): string {
    return DENSITY_STOPS.reduce<(typeof DENSITY_STOPS)[number]>((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a), DENSITY_STOPS[0]).label;
}

/** Whether a layer with this priority shows at `density`: unset always does. */
export const keeps = (priority: number | undefined, density: number) => priority === undefined || priority >= 1 - density - 1e-6;
/** Size of what stays: 60% at the calmest, full size at Loud. */
export const sizeAt = (density: number) => 0.6 + 0.4 * density;
/** How much of its span a callout stays: 40% at the calmest. */
export const lingerAt = (density: number) => 0.4 + 0.6 * density;

/**
 * The point of its box each kit piece shrinks towards, as fractions of the box:
 * the plates hang from the top, the board stands on the bottom, a sticker
 * leans on the plate to its left. Bubbles keep their size (they were fitted
 * between the plates and the board as they are at Balanced).
 */
const GROW: Partial<Record<KitPart, { ax: number; ay: number }>> = {
    nameplate: { ax: 0.5, ay: 0 },
    board: { ax: 0.5, ay: 1 },
    sticker: { ax: 0, ay: 0.5 },
};

/**
 * The layers as they show at `density`: some gone, callouts shorter. `keep`
 * (the layer selected in the editor) shows whatever its priority.
 */
export function presentLayers(layers: ReelLayer[], density: number, keep?: string | null): ReelLayer[] {
    const linger = lingerAt(density);
    return layers
        .filter((l) => l.id === keep || l.kind === 'audio' || keeps(l.priority, density))
        .map((l) => (l.priority !== undefined && l.callout && l.kind !== 'audio' ? { ...l, until: l.from + (l.until - l.from) * linger } : l));
}

/**
 * How big a showing layer is drawn at `density`, and the point of its box it
 * shrinks towards; null when it's drawn as placed (no priority, or a piece
 * that keeps its size).
 */
export function shownScale(l: ReelLayer, density: number): { s: number; ax: number; ay: number } | null {
    if (l.priority === undefined || !l.kitPart) return null;
    const g = GROW[l.kitPart];
    const s = sizeAt(density);
    return g && s !== 1 ? { s, ...g } : null;
}
