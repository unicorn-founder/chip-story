// GENERATED from apps/web/src/lib/reel/replay-doc.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/replay-doc.ts
//
// A table replay as a reel (lib/reel/replay.ts draws it): the doc a new one
// starts with, and keeping the doc in step when the replay changes — its sound
// effects laid out again from the new timeline (layers `replay-n`), and the
// layers that ran to the old end (the hook) stretched to the new one, since a
// replay's length follows its hand.
//
// Web only (it uses layerId); the renderer and the backend's copy don't need it.

import { layerId } from './hand';
import type { ReelDoc, ReelLayer } from './types';
import { fromTold, replayHook, replayLength, replaySounds, type ReplayDoc, type ReplayLook, type ToldHand } from './replay';
import type { KitDef } from './kit';

/** A replay of what the player told. */
export function newReplay(told: ToldHand): ReplayDoc {
    return { v: 1, told, hand: fromTold(told) };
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

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const blend = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const light = (hex: string) => { const [r, g, b] = rgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const vivid = (hex: string) => { const c = rgb(hex); const hi = Math.max(...c); return hi === 0 ? 0 : (hi - Math.min(...c)) / hi; };

/**
 * A style kit as a table's look: its card back on the cards, and its palette
 * on the felt, the rail, the room, the card backs' colour and the accent. A
 * table has no plates or board to swap, so this is what "put the kit on the
 * reel" means for a replay. A kit's palette isn't in any order (Chipmon's goes
 * teal, yellow, purple, lime, navy), so the colours are picked by what they
 * are: the darkest is the room and, darker still, the rail; the most vivid of
 * the deeper ones the felt (with a darker edge, and white or dark text on it,
 * whichever reads); the most vivid of the rest the accent and the card backs.
 * Only what the kit has: fewer than three #rrggbb colours, or a missing card
 * back, keeps the table's own.
 */
export function kitLook(kit: KitDef): Partial<ReplayLook> {
    const p = [...new Set(kit.palette.filter((c) => HEX.test(c)).map((c) => c.toLowerCase()))];
    const out: Partial<ReplayLook> = {};
    if (kit.pieces.cardBack?.url) out.backImage = kit.pieces.cardBack.url;
    if (p.length >= 3) {
        const room = [...p].sort((a, b) => light(a) - light(b))[0];
        const rest = p.filter((c) => c !== room).sort((a, b) => vivid(b) - vivid(a));
        const deep = rest.filter((c) => light(c) < 0.65);
        const feltBase = deep[0] ?? blend(rest[0], '#000000', 0.35);
        const accent = rest.find((c) => c !== feltBase) ?? rest[0];
        const felt = blend(feltBase, '#000000', 0.12);
        Object.assign(out, {
            felt, feltEdge: blend(feltBase, '#000000', 0.5), bg: room, bgEdge: blend(room, feltBase, 0.25), accent,
            rail: blend(room, '#000000', 0.55), cardBack: accent,
            feltText: light(felt) > 0.6 ? '#14161A' : '#FFFFFF', feltImage: undefined, roomImage: undefined,
        });
    }
    return out;
}
