'use client';

// src/components/editor/safe.ts
//
// The safe-area check: every layer's box (lib/reel/render.ts layerBoxes)
// against each platform's zones (lib/reel/platforms.ts). The Safe area tool
// lists the issues and counts them on the rail; Export lists them before
// rendering; Fix it moves the layer to the nearest height that clears every
// platform, back in the middle when it was dragged off it.

import { layerBoxes, type LayerBox, type RenderDraft } from '@/lib/reel/render';
import { ALL_ZONE_PLATFORMS, clearY, coverage, hitText, platformList, type Hit, type ZonePlatform } from '@/lib/reel/platforms';
import { clock } from '@/lib/reel/hand';
import type { ReelLayer } from '@/lib/reel/types';

export interface SafeIssue {
    layer: ReelLayer;
    box: LayerBox;
    hits: Hit[];
    /** The platforms it's covered on. */
    platforms: ZonePlatform[];
    /** Where Fix it moves it (its vertical centre, a fraction of the frame); null when nothing clears. */
    y: number | null;
    /** It was dragged off the middle: Fix it centres it as well. */
    centre: boolean;
}

export function safeIssues(draft: RenderDraft, ids: ZonePlatform[] = ALL_ZONE_PLATFORMS): SafeIssue[] {
    const boxes = layerBoxes(draft);
    const out: SafeIssue[] = [];
    for (const box of boxes) {
        const layer = draft.doc.layers.find((l) => l.id === box.id);
        if (!layer) continue;
        const hits = coverage(box, ids);
        if (!hits.length) continue;
        // What else shows while it does: Fix it shouldn't move it on top of the plates or the runout.
        const others = boxes.filter((b) => {
            const o = draft.doc.layers.find((l) => l.id === b.id);
            return b.id !== box.id && !!o && o.from < layer.until && o.until > layer.from;
        });
        // Dragged sideways into a button column, no height clears it: look for one back in the middle.
        const centre = layer.x != null && Math.abs(box.x + box.w / 2 - 0.5) > 0.001;
        const at = centre ? { ...box, x: 0.5 - box.w / 2 } : box;
        out.push({ layer, box, hits, platforms: [...new Set(hits.map((h) => h.platform))], y: clearY(at, ALL_ZONE_PLATFORMS, others), centre });
    }
    return out;
}

export function layerName(l: ReelLayer): string {
    if (l.kind === 'players') return 'The player plates';
    if (l.kind === 'runout') return l.variant === 'strip' ? 'The strip' : 'The runout';
    if (l.kind === 'stamp') return `The ${l.text ?? 'stamp'} stamp`;
    if (l.kind === 'action') return `The ${l.move === 'all-in' ? 'all-in' : l.move ?? 'bet'} action`;
    if (l.kind === 'image') return l.kitPart === 'sticker' ? 'The sticker' : 'The picture';
    // An audio layer's box is its subtitles.
    if (l.kind === 'audio') return l.sound?.words?.length ? 'The subtitles' : l.sound?.name ? `The ${l.sound.name} sound` : 'The sound';
    const text = l.text ?? '';
    return `“${text.length > 22 ? `${text.slice(0, 21)}…` : text}”`;
}

/** "From 0:06 to 0:20 the runout runs into TikTok's caption. Reels and Shorts are fine." */
export function issueText(i: SafeIssue): string {
    const fine = ALL_ZONE_PLATFORMS.filter((p) => !i.platforms.includes(p));
    return `From ${clock(i.layer.from)} to ${clock(i.layer.until)} it runs into the ${hitText(i.hits)}.${fine.length ? ` ${platformList(fine)} ${fine.length === 1 ? 'is' : 'are'} fine.` : ''}`;
}
