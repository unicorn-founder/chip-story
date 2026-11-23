// GENERATED from apps/web/src/lib/reel/replay-doc.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/replay-doc.ts
//
// A table replay as a reel (lib/reel/replay.ts draws it): the doc a new one
// starts with, and keeping the doc in step when the replay changes — its sound
// effects laid out again from the new timeline (layers `replay-n`), and the
// layers that ran to the old end (the hook) stretched to the new one, since a
// replay's length follows its hand and its mode.
//
// Web only (it uses layerId); the renderer and the backend's copy don't need it.

import { layerId } from './hand';
import type { ReelDoc, ReelLayer } from './types';
import { fromTold, replayHook, replayLength, replaySounds, type ReplayDoc, type ReplayLook, type ToldHand } from './replay';
import type { KitDef } from './kit';

/** A replay of what the player told: Story until there are coach notes to stop for. */
export function newReplay(told: ToldHand, mode: ReplayDoc['mode'] = 'story'): ReplayDoc {
    return { v: 1, told, hand: fromTold(told), mode };
}

/** The same replay, told differently (an assumption changed, the text read again). */
export function retold(replay: ReplayDoc, told: ToldHand): ReplayDoc {
    return { ...replay, told, hand: fromTold(told) };
}

/** A new reel's doc: the hook above the table the whole way through, then the replay's sounds. */
export function replayReelDoc(replay: ReplayDoc): ReelDoc {
    const len = replayLength(replay);
    // Smaller and higher than a clip reel's hook: one line, clear of the seats along the top.
    const hook: ReelLayer = { id: layerId(), kind: 'text', text: replayHook(replay.hand), from: 0, until: len, y: 0.158, size: 44, animation: 'pop' };
    return withReplay({ v: 1, hookId: hook.id, layers: [hook], endCard: true, endCardSeconds: 3, safeArea: 'tiktok', watermark: true }, replay);
}

/** The doc with `replay` in it: sounds laid out again, layers that ended with the replay ending with it still. */
export function withReplay(doc: ReelDoc, replay: ReplayDoc): ReelDoc {
    const oldLen = doc.replay ? replayLength(doc.replay) : null;
    const len = replayLength(replay);
    const layers = doc.layers
        .filter((l) => !l.id.startsWith('replay-'))
        .map((l) => {
            if (oldLen !== null && Math.abs(l.until - oldLen) < 0.05) return { ...l, until: len };
            if (l.until > len) return { ...l, from: Math.min(l.from, Math.max(0, len - 0.5)), until: len };
            return l;
        });
    return { ...doc, replay, layers: [...layers, ...replaySounds(replay)] };
}

/** "66 in the BB" for the library. */
export function replayTitle(replay: ReplayDoc): string {
    return replayHook(replay.hand).replace(/^Hand review:\s*/, '') || 'Table replay';
}

/** A told hand as the backend sends it, checked enough to replay (shape only; fromTold copes with the rest). */
export function isTold(x: unknown): x is ToldHand {
    const t = x as ToldHand | null;
    return !!t && typeof t.text === 'string' && !!t.blinds && !!t.hero && Array.isArray(t.villains) && Array.isArray(t.preflop);
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A style kit as a table's look: its card back on the cards, and its palette
 * (five colours, lightest to darkest; backend lib/kits/prompts.ts) on the
 * felt, the room and the hero's accent. A table has no plates or board to
 * swap, so this is what "put the kit on the reel" means for a replay. Only
 * what the kit has: a colour that isn't #rrggbb, or a missing card back,
 * keeps the table's own.
 */
export function kitLook(kit: KitDef): Partial<ReplayLook> {
    const p = kit.palette.filter((c) => HEX.test(c));
    const out: Partial<ReplayLook> = {};
    if (kit.pieces.cardBack?.url) out.backImage = kit.pieces.cardBack.url;
    if (p.length >= 5) {
        Object.assign(out, { felt: p[2], feltEdge: p[3], bg: p[4], bgEdge: p[3], accent: p[1], feltText: p[0], feltImage: undefined, roomImage: undefined });
    }
    return out;
}
