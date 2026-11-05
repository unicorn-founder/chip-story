// lib/hand/coverage.ts
//
// Which of a reel's layers the platforms' UI would cover (lib/hand/platforms):
// each visual layer's box — measured by the overlay, placed and scaled as the
// layer is, rotated if it is — against the zones of the platforms the creator
// posts to, and for a runout overlay the stamp that sits on it as well. Pure
// geometry on numbers the editor already has, so it runs on every change.

import { coverage, intoSafe, union, type Hit, type PlatformId, type Rect, type Safe } from '@/lib/hand/platforms';
import type { VisualLayer } from '@/lib/hand/store';

const CANVAS_W = 360;
const CANVAS_H = 640;
/** The stamp is tilted 6°; its measured box is the upright one. */
const STAMP_TILT = 6;

/** A part's box inside its placed wrapper, before scaling (components/hand/reel-overlay PartRect). */
export interface PartBox { x: number; y: number; w: number; h: number }

/** Where a measured part shows on the frame, as fractions: placed, scaled and turned like its layer. */
export function frameBox(place: { x: number; y: number; scale: number; rotation?: number }, part: PartBox, tilt = 0): Rect {
    const s = place.scale;
    let x = place.x * CANVAS_W + part.x * s, y = place.y * CANVAS_H + part.y * s;
    let w = part.w * s, h = part.h * s;
    const turn = ((place.rotation ?? 0) + tilt) * (Math.PI / 180);
    if (turn) {
        // Turned about its centre, it takes up its bounding box.
        const bw = Math.abs(w * Math.cos(turn)) + Math.abs(h * Math.sin(turn));
        const bh = Math.abs(w * Math.sin(turn)) + Math.abs(h * Math.cos(turn));
        x += (w - bw) / 2; y += (h - bh) / 2; w = bw; h = bh;
    }
    return { x: x / CANVAS_W, y: y / CANVAS_H, w: w / CANVAS_W, h: h / CANVAS_H };
}

export interface Issue {
    id: string;
    /** The platform zones the layer itself runs into. */
    hits: Hit[];
    /** For a runout overlay: the zones its stamp runs into. */
    stampHits: Hit[];
    /** Everything the layer shows, stamp included: what a fix moves into the safe area. */
    box: Rect;
}

/**
 * The layers some platform UI would cover. `measured` has each layer's part
 * box by id (and a runout layer's stamp under `${id}${stampPart}`); a layer not
 * measured yet is skipped. `stamp` is the stamp's span when the reel has one.
 */
export function issuesOf(layers: VisualLayer[], measured: Record<string, PartBox>, platforms: PlatformId[], stamp: { from: number; to: number } | null, stampPart: string): Issue[] {
    const out: Issue[] = [];
    for (const l of layers) {
        const part = measured[l.id];
        if (!part) continue;
        const box = frameBox(l.place, part);
        const hits = coverage(box, platforms);
        let stampHits: Hit[] = [];
        let all = box;
        const sp = l.kind === 'runout' && stamp && stamp.from < l.to && stamp.to > l.from ? measured[`${l.id}${stampPart}`] : undefined;
        if (sp) {
            const sb = frameBox(l.place, sp, -STAMP_TILT);
            stampHits = coverage(sb, platforms);
            all = union(box, sb);
        }
        if (hits.length || stampHits.length) out.push({ id: l.id, hits, stampHits, box: all });
    }
    return out;
}

/** The layer's placement moved (and if need be shrunk) the least that brings everything it shows inside `safe`. */
export function fixed<L extends VisualLayer>(l: L, issue: Issue, safe: Safe): L {
    return { ...l, place: intoSafe(issue.box, l.place, safe) };
}
