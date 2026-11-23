// GENERATED from apps/web/src/lib/reel/kit-layout.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/kit-layout.ts
//
// A hand reel laid out in a style kit (lib/reel/kit.ts), as the phone's
// kitLayout does it (apps/mobile/lib/hand/autoedit.ts): the players' plates
// stacked together at the top of the safe area from when both hands are face
// up, the board centred on the safe area's lower edge (card backs until the
// flop), the hook, an all-in and the key moment in the kit's bubbles in the
// space between, and a winner's and a loser's sticker by their plates once it's
// decided. Each piece is an ordinary layer with `kitPart` set and a priority
// for How busy (lib/reel/density.ts); render.ts draws it in the kit's art with
// the hand drawn in code on top.
//
// A kit layer is placed like every layer — x and y its box's centre as
// fractions of the frame — and `width` is its box's width as a fraction of the
// frame's; its height follows from the piece's art (the plates: one per player,
// stacked). The badge goes under the plates on the web (render.ts), so the
// bubbles keep clear of it too.
//
// Pure: a doc in, a doc out. The creator's own texts, pictures, stamps and
// sounds stay as they are; the hook keeps its words and timing and moves into a
// bubble; action layers keep what they say and are drawn as the kit's check,
// bet or all-in bubble.

import type { KitDef } from './kit';
import type { ActionMove, CardCode, KitPart, ReadResult, ReelDoc, ReelLayer, Street } from './types';
import { layerId } from './hand';
import { ALL_ZONE_PLATFORMS, FRAME_H, FRAME_W, safeFor } from './platforms';

const W = FRAME_W;
const H = FRAME_H;

/** Box widths at scale 1 in frame pixels: the phone's KIT_W on its 360-wide canvas, at 3×. */
export const KIT_W = { board: 848, plate: 560, bubble: 540, sticker: 162 } as const;
/** Between two stacked plates, at a plate width of KIT_W.plate. */
export const PLATE_GAP = 10;
/** The bubbles' kinds: a kit piece each, with a box for its words. */
export type BubbleKind = 'check' | 'bet' | 'allin';
export const BUBBLES: BubbleKind[] = ['check', 'bet', 'allin'];

/** How busy each piece is kept: the board always, a loser's sticker first to go. */
export const PRIORITY = { board: 1, plates: 0.95, hook: 0.9, moment: 0.7, winSticker: 0.55, boardBacks: 0.4, allin: 0.35, loseSticker: 0.3 } as const;

/** A piece's height ÷ width, or `fallback` while the kit doesn't have it. */
export function pieceAspect(kit: KitDef | null | undefined, piece: 'board' | 'nameplate' | BubbleKind, fallback: number): number {
    const p = kit?.pieces[piece];
    return p && p.w > 0 && p.h > 0 ? p.h / p.w : fallback;
}

/** Fallback aspects for pieces a kit doesn't have yet. */
export const ASPECT = { board: 0.36, nameplate: 0.27, bubble: 0.45 } as const;

/** The stacked plates' height for `rows` players at width `w`. */
export function platesHeight(kit: KitDef | null | undefined, rows: number, w: number = KIT_W.plate): number {
    const k = w / KIT_W.plate;
    return rows * w * pieceAspect(kit, 'nameplate', ASPECT.nameplate) + Math.max(0, rows - 1) * PLATE_GAP * k;
}

/** The kit piece a player's move is drawn in. */
export function bubbleOf(move: ActionMove | undefined): BubbleKind {
    return move === 'all-in' ? 'allin' : move === 'check' || move === 'call' || move === 'fold' ? 'check' : 'bet';
}

/** Room the badge takes under the plates (render.ts drawBadge: 26 px gap, 92 px tall) plus a margin. */
const BADGE_ROOM = 26 + 92 + 24;
/** Bubbles are fitted between the plates and the board as they are at Balanced (lib/reel/density sizeAt). */
const BUBBLE_FIT_SIZE = 0.8;
const MARGIN = 24;
const HOOK_DEFAULT_Y = 0.42;

/** The area every platform leaves clear, in frame pixels. */
function safeBox() {
    const s = safeFor(ALL_ZONE_PLATFORMS);
    return { left: s.left * W, right: s.right * W, top: s.top * H, bottom: s.bottom * H, mid: ((s.left + s.right) / 2) * W };
}

/** When the hand's moments happen on the clip, from the read. */
function moments(read: ReadResult | null, dur: number) {
    const shown = read?.shown.far?.t ?? read?.reveals.flop?.t ?? 0;
    const from = shown < 0.5 ? 0 : Math.min(shown, dur - 1);
    const flop = read?.reveals.flop?.t ?? null;
    const river = read?.reveals.river?.t ?? null;
    const result = river ?? read?.reveals.turn?.t ?? flop;
    return { shown, from, flop, river, result };
}

/** Where the plates and the board go, in frame pixels: tops, heights and widths. */
function frame(kit: KitDef | null, rows: number) {
    const safe = safeBox();
    const pw = KIT_W.plate, plateH = pw * pieceAspect(kit, 'nameplate', ASPECT.nameplate), ph = platesHeight(kit, rows);
    const platesY = safe.top;
    // The board is a touch wider than the safe area: it keeps to it.
    const bw = Math.min(KIT_W.board, safe.right - safe.left), bh = bw * pieceAspect(kit, 'board', ASPECT.board);
    const boardY = safe.bottom - bh;
    return { safe, pw, plateH, ph, platesY, bw, bh, boardY };
}

/**
 * The reel in `kit`: the code-drawn plates and runout replaced by the kit's
 * plates and board, the hook in a bubble, an all-in and the key moment in
 * bubbles, the winner's and loser's stickers, each with its priority. With
 * `kit` null, the kit's layers go and the default plates and runout come back
 * (lib/reel/hand.ts firstDoc), the hook and actions drawn as pills again.
 * Applying the reel's own kit again keeps the pieces the creator added by hand.
 */
export function applyKit(doc: ReelDoc, kit: KitDef | null, read: ReadResult | null, clip: number): ReelDoc {
    const dur = Math.max(1, clip);
    const sameKit = !!kit && doc.kitId === kit.id;
    const kept: ReelLayer[] = [];
    let hook: ReelLayer | null = null;
    for (const l of doc.layers) {
        if (l.id === doc.hookId && l.kind === 'text') { hook = plain(l); kept.push(hook); continue; }
        if (l.kind === 'action') { kept.push(kit ? { ...l, kitPart: bubbleOf(l.move) } : withoutKit(l)); continue; }
        if (l.kitPart) { if (sameKit && l.priority === undefined) kept.push(l); continue; }
        if (kit && (l.kind === 'players' || l.kind === 'runout')) continue;
        kept.push(l);
    }

    if (!kit) {
        const restored: ReelLayer[] = [];
        if (!kept.some((l) => l.kind === 'players')) restored.push({ id: layerId(), kind: 'players', from: 0, until: dur });
        if (!kept.some((l) => l.kind === 'runout')) restored.push({ id: layerId(), kind: 'runout', from: 0, until: dur });
        return { ...doc, kitId: null, layers: [...restored, ...kept] };
    }

    const rows = read ? 2 + read.others.length : 2;
    const { safe, pw, plateH, ph, platesY, bw, bh, boardY } = frame(kit, rows);
    const { from, flop, river, shown, result } = moments(read, dur);
    const mid = safe.mid;
    const below: ReelLayer[] = [];
    const above: ReelLayer[] = [];

    // Plates at the top of the safe area, from when both hands are face up.
    below.push({ id: layerId(), kind: 'players', kitPart: 'nameplate', from, until: dur, x: mid / W, y: (platesY + ph / 2) / H, width: pw / W, priority: PRIORITY.plates, animation: from > 0.05 ? 'fade' : undefined });

    // The board on the safe area's lower edge: card backs until the flop, then the streets.
    const board = { x: mid / W, y: (boardY + bh / 2) / H, width: bw / W };
    const streets = flop !== null && flop > from + 0.5 ? flop : from;
    if (streets > from) below.push({ id: layerId(), kind: 'runout', kitPart: 'board', from, until: streets, ...board, priority: PRIORITY.boardBacks, animation: from > 0.05 ? 'fade' : undefined });
    below.push({ id: layerId(), kind: 'runout', kitPart: 'board', from: streets, until: dur, ...board, priority: PRIORITY.board, animation: streets > from || from <= 0.05 ? undefined : 'fade' });

    // Bubbles fit the space between the plates (and the badge under them) and the board as it is at Balanced.
    const s = BUBBLE_FIT_SIZE;
    const room = { top: platesY + ph + BADGE_ROOM, bottom: boardY + bh * (1 - s) - MARGIN };
    const bubbleH = (kind: BubbleKind) => KIT_W.bubble * pieceAspect(kit, kind, ASPECT.bubble);
    const place = (kind: BubbleKind, box: { top: number; bottom: number }) => {
        const scale = Math.max(0.3, Math.min(1, (box.bottom - box.top) / bubbleH(kind)));
        return { x: mid / W, y: (box.top + box.bottom) / 2 / H, width: (KIT_W.bubble * scale) / W };
    };

    // The hook: where the plates go, unless they're already up by its end; else the space under them.
    if (hook) {
        const box = from >= hook.until - 0.05 ? { top: platesY, bottom: platesY + bubbleH('check') } : room;
        const i = kept.indexOf(hook);
        kept[i] = { ...hook, kitPart: 'check', priority: PRIORITY.hook, ...place('check', box) };
    }

    // All in, before the hands are shown: both are face up before the river, so it went in.
    if (read && from >= 1.5 && (river === null || shown < river)) {
        const at = Math.min(1.2, from * 0.4);
        const box = { top: platesY + bubbleH('check') + MARGIN, bottom: safe.bottom - MARGIN };
        above.push({ id: layerId(), kind: 'text', text: 'All in', kitPart: 'allin', from: at, until: from - 0.05, ...place('allin', box), priority: PRIORITY.allin, callout: true, animation: 'pop' });
    }

    // The key moment, unless the creator already has words up then.
    const key = read ? keyMoment(read) : null;
    if (key) {
        const at = Math.min(key.at + 0.3, dur - 1), until = Math.min(dur, at + 3);
        const busy = kept.some((l) => l.kind === 'text' && l.id !== doc.hookId && l.from < until && l.until > at);
        if (!busy) above.push({ id: layerId(), kind: 'text', text: key.text, kitPart: 'check', from: at, until, ...place('check', room), priority: PRIORITY.moment, callout: true, animation: 'pop' });
    }

    // Stickers by the winner's and the loser's plates, once it's decided.
    const winner = read?.equity?.winner;
    if (read && result !== null && result < dur - 0.5 && (winner === 'near' || winner === 'far')) {
        const sticker = (role: 'win' | 'lose', row: number, priority: number) => {
            const st = kit.pieces.stickers?.find((x) => x.role === role);
            if (!st || st.w <= 0) return;
            const sw = KIT_W.sticker, aspect = st.h / st.w;
            const left = Math.min(safe.right - sw, mid + pw / 2 - 24);
            const cy = platesY + row * (plateH + PLATE_GAP) + plateH / 2;
            above.push({ id: layerId(), kind: 'image', kitPart: 'sticker', sticker: st.name, src: st.url, aspect, width: sw / W, x: (left + sw / 2) / W, y: cy / H, from: result + 0.2, until: dur, priority, animation: 'pop' });
        };
        sticker('win', winner === 'near' ? 0 : 1, PRIORITY.winSticker);
        sticker('lose', winner === 'near' ? 1 : 0, PRIORITY.loseSticker);
    }

    return { ...doc, kitId: kit.id, layers: [...below, ...kept, ...above] };
}

/** A layer with what a kit gave it taken off. */
function withoutKit(l: ReelLayer): ReelLayer {
    const out = { ...l };
    delete out.kitPart;
    delete out.priority;
    delete out.callout;
    return out;
}

/** The hook as a pill again: no kit piece, back where the first layout puts it when a kit had moved it. */
function plain(l: ReelLayer): ReelLayer {
    if (!l.kitPart) return l;
    const out = withoutKit(l);
    delete out.width;
    delete out.x;
    out.y = HOOK_DEFAULT_Y;
    return out;
}

// ── Pieces added by hand ──────────────────────────────────────────────

/** One piece of a kit the creator can add at the playhead (the Style panel). */
export interface KitPieceChoice {
    /** Unique within the kit: the part, or "sticker:<name>". */
    id: string;
    part: KitPart;
    name: string;
    /** The piece's art, for the panel's thumbnail. */
    url: string;
    sticker?: string;
}

/** The kit's pieces the creator can add by hand: the plates and board, the bubbles, the mascot, the card back and each sticker. */
export function kitPieceList(kit: KitDef | null): KitPieceChoice[] {
    if (!kit) return [];
    const p = kit.pieces;
    const out: KitPieceChoice[] = [];
    const add = (part: KitPart, name: string, url: string | undefined) => { if (url) out.push({ id: part, part, name, url }); };
    add('nameplate', 'Plates', p.nameplate?.url);
    add('board', 'Board', p.board?.url);
    add('check', 'Check bubble', p.check?.url);
    add('bet', 'Bet bubble', p.bet?.url);
    add('allin', 'All-in bubble', p.allin?.url);
    add('mascot', 'Mascot', p.mascot?.url);
    add('cardBack', 'Card back', p.cardBack?.url);
    for (const s of p.stickers ?? []) out.push({ id: `sticker:${s.name}`, part: 'sticker', name: s.name, url: s.url, sticker: s.name });
    return out;
}

const BUBBLE_WORDS: Record<BubbleKind, string> = { check: 'Check', bet: 'Bet', allin: 'All in' };

/**
 * A kit piece as its own layer at second `at`, where the kit's layout would
 * put it: plates at the top, the board on the safe area's lower edge, a bubble,
 * the mascot, the card back or a sticker in the middle. Plates and board run to
 * the end, the rest for three seconds. Added by the creator, so it has no
 * priority: How busy never hides it.
 */
export function kitPieceLayer(kit: KitDef, choice: KitPieceChoice, at: number, clip: number, read: ReadResult | null): ReelLayer {
    const dur = Math.max(1, clip);
    const from = Math.max(0, Math.min(at, dur - 0.5));
    const brief = { from, until: Math.min(dur, from + 3) };
    const rows = read ? 2 + read.others.length : 2;
    const { safe, pw, ph, platesY, bw, bh, boardY } = frame(kit, rows);
    const x = safe.mid / W;
    switch (choice.part) {
        case 'nameplate':
            return { id: layerId(), kind: 'players', kitPart: 'nameplate', from, until: dur, x, y: (platesY + ph / 2) / H, width: pw / W };
        case 'board':
            return { id: layerId(), kind: 'runout', kitPart: 'board', from, until: dur, x, y: (boardY + bh / 2) / H, width: bw / W };
        case 'check': case 'bet': case 'allin':
            return { id: layerId(), kind: 'text', text: BUBBLE_WORDS[choice.part], kitPart: choice.part, ...brief, x, y: 0.42, width: KIT_W.bubble / W, animation: 'pop' };
        case 'sticker': {
            const st = kit.pieces.stickers?.find((s) => s.name === choice.sticker);
            const aspect = st && st.w > 0 ? st.h / st.w : 1;
            const w = KIT_W.sticker * 1.6;
            return { id: layerId(), kind: 'image', kitPart: 'sticker', sticker: choice.sticker, src: choice.url, aspect, width: w / W, x, y: 0.36 + (w * aspect) / 2 / H, ...brief, animation: 'pop' };
        }
        default: {
            const piece = choice.part === 'mascot' ? kit.pieces.mascot : choice.part === 'cardBack' ? kit.pieces.cardBack : kit.pieces.cutaway;
            const aspect = piece && piece.w > 0 ? piece.h / piece.w : 1;
            const w = choice.part === 'cardBack' ? 180 : 360;
            return { id: layerId(), kind: 'image', kitPart: choice.part, src: choice.url, aspect, width: w / W, x, y: 0.5, ...brief, animation: 'pop' };
        }
    }
}

// ── The key moment ────────────────────────────────────────────────────
//
// The phone's keyMoment (lib/hand/autoedit.ts), in English: one caption per
// reel from how the filmer's equity (the near hand) moved street by street.
//   - won, and one street swung it 30 points or more: that street's card
//     ("Ace on the flop!"); on the flop, the card that paired a hole card
//   - won from ahead (55% or more at the start) without such a swing: the hand
//     held ("Tens hold!"), at the river
//   - lost after being 70% or more: the card that took it ("Ace on the river…")
//   - lost while behind all the way, or split: nothing

type Board = 'flop' | 'turn' | 'river';

const RANKS: Record<string, [one: string, pair: string]> = {
    A: ['Ace', 'Aces'], K: ['King', 'Kings'], Q: ['Queen', 'Queens'], J: ['Jack', 'Jacks'], T: ['Ten', 'Tens'],
    '9': ['Nine', 'Nines'], '8': ['Eight', 'Eights'], '7': ['Seven', 'Sevens'], '6': ['Six', 'Sixes'],
    '5': ['Five', 'Fives'], '4': ['Four', 'Fours'], '3': ['Three', 'Threes'], '2': ['Deuce', 'Deuces'],
};
const ORDER = '23456789TJQKA';
const rank = (c: CardCode) => c[0].toUpperCase();

function handWord(cards: CardCode[]): string {
    const [a, b] = [rank(cards[0]), rank(cards[1])];
    const suited = cards[0][1] === cards[1][1] ? ' suited' : '';
    const [hi, lo] = ORDER.indexOf(a) > ORDER.indexOf(b) ? [a, b] : [b, a];
    return `${hi === 'T' ? '10' : hi}${lo === 'T' ? '10' : lo}${suited}`;
}

export function keyMoment(read: ReadResult): { text: string; at: number; kind: 'hit' | 'hold' | 'beat' } | null {
    const me = read.near, opp = read.far;
    if (me.length < 2 || opp.length < 2 || me.some((c) => !c) || opp.some((c) => !c)) return null;
    const order: Street[] = ['preflop', 'flop', 'turn', 'river'];
    const eq = order.flatMap((street) => {
        const e = read.equity?.streets.find((x) => x.street === street);
        return e ? [{ street, eq: e.near }] : [];
    });
    const last = eq[eq.length - 1];
    if (!last || last.street !== 'river' || (last.eq !== 100 && last.eq !== 0)) return null;
    const steps = eq.slice(1).map((x, i) => ({ street: x.street as Board, delta: x.eq - eq[i].eq }));
    const at = (street: Board) => read.reveals[street]?.t ?? null;

    if (last.eq === 100) {
        const swing = steps.filter((s) => s.delta >= 30 && at(s.street) !== null).sort((a, b) => b.delta - a.delta)[0];
        if (swing) return { text: hitText(me as CardCode[], read.board, swing.street, 'hit'), at: at(swing.street)!, kind: 'hit' };
        const end = at('river') ?? at('turn') ?? at('flop');
        if (eq[0].eq >= 55 && end !== null) {
            const pair = rank(me[0]!) === rank(me[1]!);
            return { text: pair ? `${RANKS[rank(me[0]!)]?.[1] ?? 'They'} hold!` : `${handWord(me as CardCode[])} holds!`, at: end, kind: 'hold' };
        }
        return null;
    }
    const peak = eq.findIndex((x) => x.eq >= 70);
    if (peak < 0) return null;
    const fall = steps.slice(peak).filter((s) => s.delta < 0 && at(s.street) !== null).sort((a, b) => a.delta - b.delta)[0];
    if (!fall) return null;
    return { text: hitText(opp as CardCode[], read.board, fall.street, 'beat'), at: at(fall.street)!, kind: 'beat' };
}

/** "Ace on the flop!" / "Ace on the river…": the card a street brought for `hole`. */
function hitText(hole: CardCode[], board: (CardCode | null)[], street: Board, kind: 'hit' | 'beat'): string {
    const say = (what: string) => `${what} on the ${street}${kind === 'hit' ? '!' : '…'}`;
    const word = (c: CardCode | null | undefined) => (c ? RANKS[rank(c)]?.[0] : undefined);
    if (street === 'turn' && word(board[3])) return say(word(board[3])!);
    if (street === 'river' && word(board[4])) return say(word(board[4])!);
    const paired = board.slice(0, 3).filter((c): c is CardCode => !!c && hole.some((h) => rank(h) === rank(c)))
        .sort((a, b) => ORDER.indexOf(rank(b)) - ORDER.indexOf(rank(a)))[0];
    if (paired) return say(word(paired)!);
    return kind === 'hit' ? 'What a flop!' : 'That flop…';
}
