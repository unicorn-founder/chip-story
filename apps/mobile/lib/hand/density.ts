// lib/hand/density.ts
//
// How busy: one number, 0..1, for how much of the screen a reel's overlays may
// take (Figma "Reel styles — kits, density, chat", Spec · How busy). Every layer
// a style kit lays out has a priority; the least important go first as the
// reel gets calmer, what stays shrinks towards the point it's anchored at, and
// one-off callouts leave sooner. Measured on AK vs 99 with Chipmon: Clean (0.2)
// covers about 4% of the screen over time, Balanced (0.5) 6%, Loud (1) 17%.
//
// Layers without a priority (everything the user adds, and every reel without
// a kit) always show, as placed. The preview and the export both draw the
// layers this returns; the timeline keeps showing them as placed.

import type { HandDraft, Placement, ReelLayer } from '@/lib/hand/store';
import { getCreator } from '@/lib/hand/creator';
import { t } from '@/lib/i18n';

export const DEFAULT_DENSITY = 0.5;

/** The three stops on the slider, named in the app's language. */
export const DENSITY_STOPS = [
    { value: 0.2, get label() { return t.reel.density.clean; } },
    { value: 0.5, get label() { return t.reel.density.balanced; } },
    { value: 1, get label() { return t.reel.density.loud; } },
] as const;

const CW = 360, CH = 640;

/** The draft's How busy: its own, else the creator's default. */
export function densityOf(d: HandDraft): number {
    return d.density ?? getCreator()?.density ?? DEFAULT_DENSITY;
}

/** The nearest stop's name: "Balanced". */
export function densityLabel(v: number): string {
    return DENSITY_STOPS.reduce((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a)).label;
}

const keeps = (priority: number | undefined, density: number) => priority === undefined || priority >= 1 - density - 1e-6;
/** Size of what stays: 60% at the calmest, full size at Loud. */
const sizeAt = (density: number) => 0.6 + 0.4 * density;
/** How much of its span a callout stays: 40% at the calmest. */
const lingerAt = (density: number) => 0.4 + 0.6 * density;

/** The layers as they show at `density`: some gone, some smaller, callouts shorter. */
export function presentLayers(layers: ReelLayer[], density: number, keep?: string | null): ReelLayer[] {
    const s = sizeAt(density);
    // Sounds go by the Sounds level instead (lib/hand/autosound presentSounds).
    return layers.filter((l) => l.id === keep || l.kind === 'audio' || keeps(l.priority, density)).map((l) => {
        if (l.priority === undefined || l.kind === 'audio') return l;
        let out: ReelLayer = l;
        if (l.callout) out = { ...out, to: l.from + (l.to - l.from) * lingerAt(density) };
        if (l.grow && 'place' in l) out = { ...out, place: shrunk(l.place, l.grow, s) } as ReelLayer;
        return out;
    });
}

/**
 * Where to save a layer moved on the preview: the preview shows it as it is at
 * `density`, so a shrunk layer's new spot is grown back to its full-size place.
 */
export function storedPlace(l: ReelLayer, shownPlace: Placement, density: number): Placement {
    if (l.priority === undefined || !l.grow) return shownPlace;
    const s = sizeAt(density);
    const scale = shownPlace.scale / s;
    return {
        ...shownPlace,
        x: shownPlace.x - (l.grow.w * scale * (1 - s) * l.grow.ax) / CW,
        y: shownPlace.y - (l.grow.h * scale * (1 - s) * l.grow.ay) / CH,
        scale,
    };
}

/** A placement scaled by `s` about its anchor point instead of its top-left corner. */
function shrunk(p: Placement, g: NonNullable<ReelLayer['grow']>, s: number): Placement {
    return {
        ...p,
        x: p.x + (g.w * p.scale * (1 - s) * g.ax) / CW,
        y: p.y + (g.h * p.scale * (1 - s) * g.ay) / CH,
        scale: p.scale * s,
    };
}
