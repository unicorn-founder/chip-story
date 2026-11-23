// GENERATED from apps/web/src/lib/reel/replay.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/replay.ts
//
// A table replay: a hand reel without a clip. The player tells the hand in
// words ("HJ opens at 15bb effective and I call 66 in the BB…"), the backend
// reads it into a ToldHand (apps/backend lib/hand-replay.ts: only what was
// said, nothing invented), and fromTold() here fills in the rest — the
// blinds, the open size, the suits, the folds nobody mentions — and says so in
// `assumed`, one line per guess, so the player can see and change every one.
//
// The reel's "clip" is then this replay, drawn rather than filmed: drawReplay()
// paints a 9-max (or 6-max, heads-up…) table at second `t` — the deal, every
// action with its chips, the board, the pot, the showdown — and render.ts
// draws the reel's own layers (the hook, stamps, stickers) and the end card on
// top, as it does over a video. Everything is worked out from `t` alone, so a
// scrub, the editor's stage, the preview and the export agree. The backend
// exports with this same file (a synced copy in apps/backend lib/reel-render).
//
// The table sits inside every platform's safe area (lib/reel/platforms.ts):
// clear of the top bars, of the caption at the bottom and of the button column
// on the right, which is why it leans a little left of centre.
//
// Drawing only, no React, no DOM beyond the canvas it is given.

import type { CardCode, ReelLayer, Street } from './types';
import { soundEffect } from './end-card';

// ── The model ─────────────────────────────────────────────────────────

export type Move = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';
/** A bet's size as told: chips, big blinds, a fraction of the pot, or times the bet faced. */
export interface Size { kind: 'chips' | 'bb' | 'pot' | 'x'; value: number }

/** One action as the player told it. `who` is a position ("HJ"), "hero", or a name they gave. */
export interface ToldAction { who: string; move: Move; size?: Size | null }

/** The hand as the player told it: everything left null was not said. */
export interface ToldHand {
    text: string;
    game: 'tournament' | 'cash' | null;
    /** Players dealt in, when said ("9-handed", "6-max"). */
    tableSize: number | null;
    blinds: { sb: number | null; bb: number | null; ante: number | null };
    effectiveBb: number | null;
    hero: { position: string | null; cards: string | null; stackBb: number | null };
    villains: { position: string | null; name: string | null; stackBb: number | null; cards: string | null }[];
    preflop: ToldAction[];
    flop: { cards: string | null; texture: 'rainbow' | 'monotone' | 'two-tone' | null; actions: ToldAction[] } | null;
    turn: { card: string | null; actions: ToldAction[] } | null;
    river: { card: string | null; actions: ToldAction[] } | null;
}

export interface ReplaySeat {
    pos: string;
    name: string;
    /** Chips at the start of the hand, before the blinds and ante. */
    stack: number;
    cards: (CardCode | null)[];
    hero?: boolean;
    /** Took part in the hand (the player told something about them). */
    involved?: boolean;
}

/** An action as played: `to` is the player's total on the street after it; `add` the chips it put in. */
export interface ReplayAction { street: Street; seat: number; move: Move; to: number; add: number; implied?: boolean }

/** One thing fromTold() guessed: what it is, and what it chose. */
export interface Assumption { key: 'blinds' | 'stacks' | 'others' | 'seat' | 'open' | 'size' | 'suits' | 'cards' | 'table'; label: string; value: string }

export interface ReplayHand {
    /** Clockwise from the small blind: SB, BB, UTG … BTN. */
    seats: ReplaySeat[];
    sb: number;
    bb: number;
    ante: number;
    anteMode: 'bb' | 'each' | 'none';
    currency: '' | '$';
    actions: ReplayAction[];
    board: (CardCode | null)[];
    /** The felt's first line, "TOURNAMENT · 9-MAX". */
    title: string;
    assumed: Assumption[];
}

/** How the table looks (the Table tool); every field optional over DEFAULT_LOOK. */
export interface ReplayLook {
    felt: string;
    feltEdge: string;
    rail: string;
    bg: string;
    bgEdge: string;
    line: string;
    feltText: string;
    plate: 'light' | 'dark';
    fourColour: boolean;
    hero: string;
    accent: string;
    call: string;
    allin: string;
    /** The card backs' colour. */
    cardBack: string;
    /** Drawn with Nano Banana (Table tool → Draw your own) or taken from a style kit: public image URLs. */
    feltImage?: string;
    roomImage?: string;
    backImage?: string;
}

/** Every picture a replay draws, for an export to load first (render.ts picturesFor). */
export function replayPictures(d: ReplayDoc): string[] {
    const l = d.look ?? {};
    return [l.feltImage, l.roomImage, l.backImage].filter((x): x is string => !!x);
}

export const DEFAULT_LOOK: ReplayLook = {
    felt: '#7658FA', feltEdge: '#4E2ECE', rail: '#0B0B0E', bg: '#0C0C16', bgEdge: '#181334', line: '#FFFFFF', feltText: '#EBE6FF',
    plate: 'light', fourColour: false, hero: '#F08C00', accent: '#7C5CFF', call: '#34D27B', allin: '#E5484D', cardBack: '#5D3BE7',
};

/** The coach's word on one street (apps/backend lib/hand-coach.ts). `need` and `have` are worked out in code, never by the model. */
export interface CoachStreet {
    street: Street;
    verdict: 'good' | 'ok' | 'close' | 'mistake' | 'none';
    /** Two or three words for the chip: "CALL OK", "FOLD". */
    label: string;
    note: string;
    /** One line for the verdict card. */
    short: string;
    /** Pot odds, percent, when the hero faced a bet. */
    need?: number;
    /** The hero's equity against the estimated range, percent. */
    have?: number;
    /** Shown in the reel: Review stops for it. */
    on: boolean;
}

export interface Coach { streets: CoachStreet[]; lesson: string; at: string }

/** A replay as a reel carries it (ReelDoc.replay). */
export interface ReplayDoc {
    v: 1;
    told: ToldHand;
    hand: ReplayHand;
    /** Review stops on each street for a coach note; Story is the action alone. */
    mode: 'review' | 'story';
    look?: Partial<ReplayLook>;
    coach?: Coach;
    /** Names the player gave the seats (the Table tool's Players), by position; "HERO" for theirs. */
    names?: Record<string, string>;
    /** Each moment's sound: another effect (or none, fx null) and its volume, over the defaults in CUE_KINDS. */
    sounds?: Partial<Record<CueKind, { fx: string | null; volume: number }>>;
}

/** A seat's name on its plate: the player's own name for it, else the told one. */
export function seatName(d: Pick<ReplayDoc, 'names'>, s: ReplaySeat): string {
    const own = d.names?.[s.hero ? 'HERO' : s.pos]?.trim();
    return own || (s.hero ? 'You' : s.name);
}

/** A spot where the hero faced a bet: what calling cost and what it needed to win. */
export interface Decision { street: Street; move: Move; toCall: number; pot: number; need: number; board: CardCode[] }

/** Every bet the hero faced, with its pot odds (the pot includes the call). */
export function decisions(h: ReplayHand): Decision[] {
    const n = h.seats.length;
    const hero = heroIndex(h);
    const bets = new Array<number>(n).fill(0);
    const stack = h.seats.map((s) => s.stack);
    let pot = 0;
    if (h.anteMode === 'each') for (let i = 0; i < n; i++) { const a = Math.min(h.ante, stack[i]); stack[i] -= a; pot += a; }
    if (h.anteMode === 'bb') { const a = Math.min(h.ante, stack[1]); stack[1] -= a; pot += a; }
    const post = (i: number, x: number) => { const a = Math.min(x, stack[i]); stack[i] -= a; bets[i] += a; };
    post(0, h.sb); post(1, h.bb);
    const out: Decision[] = [];
    let street: Street = 'preflop';
    for (const a of h.actions) {
        if (a.street !== street) { pot += bets.reduce((x, y) => x + y, 0); bets.fill(0); street = a.street; }
        const maxBet = Math.max(...bets);
        if (a.seat === hero && maxBet > bets[hero] && (a.move === 'call' || a.move === 'fold' || a.move === 'allin' || a.move === 'raise')) {
            const toCall = Math.min(maxBet - bets[hero], stack[hero]);
            const inMiddle = pot + bets.reduce((x, y) => x + y, 0);
            const cards = street === 'preflop' ? 0 : street === 'flop' ? 3 : street === 'turn' ? 4 : 5;
            out.push({ street, move: a.move, toCall, pot: inMiddle, need: Math.round((toCall / (inMiddle + toCall)) * 1000) / 10, board: h.board.slice(0, cards).filter(Boolean) as CardCode[] });
        }
        stack[a.seat] -= a.add;
        bets[a.seat] = a.to;
    }
    return out;
}

const LOOK_COLOURS = ['felt', 'feltEdge', 'rail', 'bg', 'bgEdge', 'line', 'feltText', 'hero', 'accent', 'call', 'allin', 'cardBack'] as const;
const HEX = /^#[0-9a-f]{6}$/i;

/** The look over DEFAULT_LOOK; a colour that isn't #rrggbb (a saved reel from an older editor) falls back to the default, so it never breaks drawing. */
export const lookOf = (d: Pick<ReplayDoc, 'look'>): ReplayLook => {
    const look = { ...DEFAULT_LOOK, ...(d.look ?? {}) };
    for (const k of LOOK_COLOURS) if (typeof look[k] !== 'string' || !HEX.test(look[k])) look[k] = DEFAULT_LOOK[k];
    return look;
};

// ── From what was told to a hand ──────────────────────────────────────

const ORDER: Record<number, string[]> = {
    2: ['SB', 'BB'],
    3: ['SB', 'BB', 'BTN'],
    4: ['SB', 'BB', 'CO', 'BTN'],
    5: ['SB', 'BB', 'HJ', 'CO', 'BTN'],
    6: ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN'],
    7: ['SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO', 'BTN'],
    8: ['SB', 'BB', 'UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN'],
    9: ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN'],
    10: ['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO', 'BTN'],
};

const ALIAS: Record<string, string> = {
    BU: 'BTN', BUTTON: 'BTN', DEALER: 'BTN', D: 'BTN', 'SMALL BLIND': 'SB', 'BIG BLIND': 'BB', SMALLBLIND: 'SB', BIGBLIND: 'BB',
    LOJACK: 'LJ', HIJACK: 'HJ', CUTOFF: 'CO', 'CUT OFF': 'CO', EP: 'UTG', UTG1: 'UTG+1', 'UTG 1': 'UTG+1', UTG2: 'UTG+2', MP1: 'MP', MP2: 'LJ',
};

/** "hj", "Hijack", "the button" → "HJ", "BTN"; anything else → null. */
export function normPos(p: string | null | undefined): string | null {
    if (!p) return null;
    const s = p.toUpperCase().replace(/^THE\s+/, '').replace(/[^A-Z0-9+ ]/g, '').trim();
    if (ORDER[10].includes(s)) return s;
    return ALIAS[s] ?? null;
}

const RANKS = '23456789TJQKA';
const SUITS = ['s', 'h', 'd', 'c'];
const rankOf = (r: string) => (r === '10' ? 'T' : r.toUpperCase());

/** "6h6c" → exact cards; "66", "AKs", "A72", "J" → ranks with a suit hint, suits picked later. */
function parseCards(s: string | null | undefined): { cards: (CardCode | null)[]; ranks: string[]; suited: boolean | null } {
    const out: (CardCode | null)[] = [];
    const ranks: string[] = [];
    if (!s) return { cards: out, ranks, suited: null };
    const t = s.replace(/10/g, 'T').replace(/[^2-9TJQKAtjqka♠♥♦♣shdcSHDC]/g, '');
    const suitChar = (c: string) => ({ '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' } as Record<string, string>)[c] ?? c.toLowerCase();
    let i = 0;
    let suited: boolean | null = null;
    while (i < t.length) {
        const r = rankOf(t[i]);
        if (!RANKS.includes(r)) { i++; continue; }
        const nx = t[i + 1];
        if (nx && 'shdc♠♥♦♣'.includes(nx.toLowerCase()) && !(RANKS.includes(rankOf(nx)) && /[A-Z]/.test(nx))) {
            // "As" is the ace of spades; a trailing lone "s"/"o" after two ranks is suitedness.
            const isSuitedness = (nx === 's' || nx === 'o') && ranks.length === 1 && out.length === 0 && i === t.length - 2;
            if (isSuitedness) { ranks.push(r); suited = nx === 's'; i += 2; continue; }
            out.push(r + suitChar(nx));
            i += 2;
            continue;
        }
        ranks.push(r);
        i++;
    }
    if (/o$/i.test(s.trim()) && ranks.length === 2) suited = false;
    return { cards: out, ranks, suited };
}

/** Deterministic filler stacks for players the hand never mentions, in big blinds. */
const FILLER_BB = [26, 19, 31, 22, 29, 21, 17.5, 34, 24, 27];

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
export const chips = (h: Pick<ReplayHand, 'currency'>, n: number) => `${h.currency}${fmt(n)}`;

/**
 * The hand as played, from what was told: positions, stacks, blinds, the
 * cards, every action with its amount, and the list of what had to be assumed.
 */
export function fromTold(told: ToldHand): ReplayHand {
    const assumed: Assumption[] = [];
    const game = told.game ?? 'tournament';
    const mentioned = [normPos(told.hero.position), ...told.villains.map((v) => normPos(v.position))].filter(Boolean) as string[];
    let n = Math.max(2, Math.min(10, Math.round(told.tableSize ?? (game === 'cash' ? 6 : 9))));
    if (mentioned.some((p) => !ORDER[n].includes(p))) n = mentioned.includes('UTG+2') ? 10 : 9;
    if (!told.tableSize) assumed.push({ key: 'table', label: 'Table', value: `${n}-handed` });
    const order = ORDER[n];

    // Blinds.
    const cash = game === 'cash';
    let bb = told.blinds.bb ?? (cash ? 2 : 2000);
    let sb = told.blinds.sb ?? bb / 2;
    if (told.blinds.sb && !told.blinds.bb) { sb = told.blinds.sb; bb = sb * 2; }
    const ante = told.blinds.ante ?? (cash ? 0 : bb);
    const anteMode: ReplayHand['anteMode'] = ante > 0 ? (cash ? 'each' : 'bb') : 'none';
    const currency: ReplayHand['currency'] = cash ? '$' : '';
    if (!told.blinds.bb) assumed.push({ key: 'blinds', label: 'Blinds', value: `${chips({ currency }, sb)}/${chips({ currency }, bb)}${ante ? `, ${chips({ currency }, ante)} ${anteMode === 'bb' ? 'BB ante' : 'ante'}` : ''}` });

    // Who sits where.
    const posOf: (string | null)[] = [];
    const taken = new Set<string>();
    let heroPos = normPos(told.hero.position);
    const villainPos = told.villains.map((v) => normPos(v.position));
    const free = () => [...order].reverse().find((p) => !taken.has(p) && p !== heroPos && !villainPos.includes(p)) ?? order[0];
    if (!heroPos) {
        heroPos = order.includes('BB') && !villainPos.includes('BB') ? 'BB' : free();
        assumed.push({ key: 'seat', label: 'Your seat', value: heroPos });
    }
    taken.add(heroPos);
    told.villains.forEach((v, i) => {
        let p = villainPos[i];
        if (!p || taken.has(p)) { p = free(); assumed.push({ key: 'seat', label: `${v.name || 'Villain'}’s seat`, value: p }); }
        taken.add(p);
        posOf[i] = p;
    });

    // Stacks.
    const eff = told.effectiveBb;
    const villainStacks = told.villains.map((v) => v.stackBb);
    const heroBb = told.hero.stackBb ?? eff ?? (villainStacks.find((x) => x != null) ?? 40);
    const missingStacks = told.hero.stackBb == null || villainStacks.some((x) => x == null);
    const seats: ReplaySeat[] = order.map((pos, i) => {
        if (pos === heroPos) return { pos, name: 'You', stack: Math.round(heroBb * bb), cards: [], hero: true, involved: true };
        const vi = posOf.indexOf(pos);
        if (vi >= 0) {
            const v = told.villains[vi];
            const sBb = v.stackBb ?? eff ?? heroBb;
            return { pos, name: v.name?.trim() || pos, stack: Math.round(sBb * bb), cards: [], involved: true };
        }
        return { pos, name: pos, stack: Math.round(FILLER_BB[i % FILLER_BB.length] * bb), cards: [] };
    });
    if (missingStacks) {
        const toldStack = (s: ReplaySeat) => (s.hero ? told.hero.stackBb != null : told.villains[posOf.indexOf(s.pos)]?.stackBb != null);
        const parts = seats.filter((s) => s.involved && !toldStack(s)).map((s) => `${s.hero ? 'you' : s.name} ${+(s.stack / bb).toFixed(1)}bb`);
        assumed.push({ key: 'stacks', label: 'Stacks', value: parts.join(', ') });
    }
    if (n > 2) assumed.push({ key: 'others', label: 'Everyone else', value: 'Stacks are placeholders' });

    // Cards: exact ones first, then suits picked for ranks, avoiding every card already out.
    const used = new Set<string>();
    const heroIdx = seats.findIndex((s) => s.hero);
    const flop = parseCards(told.flop?.cards);
    const turn = parseCards(told.turn?.card);
    const river = parseCards(told.river?.card);
    const heroC = parseCards(told.hero.cards);
    const villainC = told.villains.map((v) => parseCards(v.cards));
    for (const c of [...flop.cards, ...turn.cards, ...river.cards, ...heroC.cards, ...villainC.flatMap((v) => v.cards)]) if (c) used.add(c);
    let picked = false;
    const take = (rank: string, prefer: string[] = SUITS): CardCode | null => {
        for (const s of prefer) if (!used.has(rank + s)) { used.add(rank + s); picked = true; return rank + s; }
        for (const s of SUITS) if (!used.has(rank + s)) { used.add(rank + s); picked = true; return rank + s; }
        return null;
    };
    const handOf = (p: ReturnType<typeof parseCards>): (CardCode | null)[] => {
        if (p.cards.length >= 2) return p.cards.slice(0, 2);
        if (p.ranks.length >= 2) {
            if (p.suited) {
                // Suited: a suit both cards are free in.
                const suit = ['h', 's', 'd', 'c'].find((s) => !used.has(p.ranks[0] + s) && !used.has(p.ranks[1] + s)) ?? 'h';
                return [take(p.ranks[0], [suit]), take(p.ranks[1], [suit])];
            }
            const a = take(p.ranks[0], ['h', 's', 'd', 'c']);
            const suit = a?.[1] ?? 'h';
            const b = take(p.ranks[1], SUITS.filter((s) => s !== suit).reverse());
            return [a, b];
        }
        return [null, null];
    };
    // Board ranks get suits by texture: a rainbow flop has three suits, a monotone one a single suit.
    const boardCards: (CardCode | null)[] = [];
    if (flop.cards.length >= 3) boardCards.push(...flop.cards.slice(0, 3));
    else if (flop.ranks.length >= 3) {
        const tex = told.flop?.texture ?? null;
        const plan = tex === 'monotone' ? ['d', 'd', 'd'] : tex === 'two-tone' ? ['s', 's', 'd'] : ['s', 'd', 'c'];
        flop.ranks.slice(0, 3).forEach((r, i) => boardCards.push(take(r, [plan[i], ...SUITS])));
    }
    const offSuit = (): string[] => {
        // A suit that keeps the board from three of a kind in suit.
        const count = (s: string) => boardCards.filter((c) => c?.[1] === s).length;
        return [...SUITS].sort((a, b) => count(a) - count(b));
    };
    if (boardCards.length === 3) {
        if (turn.cards[0]) boardCards.push(turn.cards[0]);
        else if (turn.ranks[0]) boardCards.push(take(turn.ranks[0], ['h', ...offSuit()]));
        if ((boardCards.length as number) === 4) {
            if (river.cards[0]) boardCards.push(river.cards[0]);
            else if (river.ranks[0]) boardCards.push(take(river.ranks[0], offSuit()));
        }
    }
    seats[heroIdx].cards = handOf(heroC);
    told.villains.forEach((v, vi) => {
        const s = seats.find((x) => x.pos === posOf[vi]);
        if (s) s.cards = villainC[vi].ranks.length || villainC[vi].cards.length ? handOf(villainC[vi]) : [null, null];
    });
    for (const s of seats) if (!s.cards.length) s.cards = [null, null];
    if (picked) assumed.push({ key: 'suits', label: 'Suits', value: 'Picked for you' });
    if (told.villains.some((v) => !v.cards)) assumed.push({ key: 'cards', label: told.villains.length > 1 ? 'Their cards' : `${told.villains[0]?.name || posOf[0] || 'Villain'}’s cards`, value: 'Unknown, shown as ? ?' });

    const hand: ReplayHand = {
        seats, sb, bb, ante, anteMode, currency, actions: [], board: [...boardCards, null, null, null, null, null].slice(0, 5),
        title: `${cash ? 'CASH GAME' : 'TOURNAMENT'} · ${n === 2 ? 'HEADS-UP' : `${n}-MAX`}`,
        assumed,
    };
    // Who is "HJ", "hero", "Tom".
    const seatOf = (who: string): number => {
        const w = who.trim().toLowerCase();
        if (['hero', 'me', 'i', 'you', 'myself'].includes(w)) return heroIdx;
        const p = normPos(who);
        if (p) { const k = seats.findIndex((s) => s.pos === p); if (k >= 0) return k; }
        const byName = seats.findIndex((s) => s.name.toLowerCase() === w);
        if (byName >= 0) return byName;
        const vi = told.villains.findIndex((v) => v.name?.toLowerCase() === w);
        if (vi >= 0) return seats.findIndex((s) => s.pos === posOf[vi]);
        return told.villains.length === 1 ? seats.findIndex((s) => s.pos === posOf[0]) : -1;
    };
    const streets: [Street, ToldAction[]][] = [
        ['preflop', told.preflop], ['flop', told.flop?.actions ?? []], ['turn', told.turn?.actions ?? []], ['river', told.river?.actions ?? []],
    ];
    hand.actions = play(hand, streets.map(([st, list]) => [st, list.map((a) => ({ ...a, seat: seatOf(a.who) })).filter((a) => a.seat >= 0)] as const), assumed, game);
    return hand;
}

/** Big blinds a first raise goes to when the player didn't say: smaller when stacks are short. */
function defaultOpen(game: string, effBb: number): number {
    if (game === 'cash') return 2.5;
    return effBb <= 25 ? 2 : effBb <= 40 ? 2.2 : 2.3;
}

/**
 * Plays the told actions in order, filling in what poker implies — the folds
 * of players nobody mentions, the checks before a bet — and works out every
 * amount (a pot-sized bet needs the pot as it is then). Missing sizes are
 * guessed and added to `assumed`.
 */
function play(hand: ReplayHand, streets: (readonly [Street, (ToldAction & { seat: number })[]])[], assumed: Assumption[], game: string): ReplayAction[] {
    const n = hand.seats.length;
    const stack = hand.seats.map((s) => s.stack);
    const folded = new Array<boolean>(n).fill(false);
    const out: ReplayAction[] = [];
    let pot = 0;
    // Blinds and ante.
    const bets = new Array<number>(n).fill(0);
    const post = (i: number, amt: number) => { const a = Math.min(amt, stack[i]); stack[i] -= a; bets[i] += a; };
    if (hand.anteMode === 'each') for (let i = 0; i < n; i++) { const a = Math.min(hand.ante, stack[i]); stack[i] -= a; pot += a; }
    if (hand.anteMode === 'bb') { const a = Math.min(hand.ante, stack[1]); stack[1] -= a; pot += a; }
    post(0, hand.sb);
    post(1, hand.bb);
    const effBb = Math.min(...hand.seats.filter((s) => s.involved).map((s) => s.stack)) / hand.bb;

    for (const [street, told] of streets) {
        if (street !== 'preflop') { pot += bets.reduce((a, b) => a + b, 0); bets.fill(0); }
        const live = () => folded.map((f, i) => !f && stack[i] > 0);
        if (live().filter(Boolean).length < 2 && street !== 'preflop') break;
        // Who acts first, and in what order.
        const first = street === 'preflop' ? (n === 2 ? 0 : 2 % n) : (n === 2 ? 1 : 0);
        const ring = Array.from({ length: n }, (_, k) => (first + k) % n);
        let maxBet = Math.max(...bets);
        let lastRaise = street === 'preflop' ? hand.bb : hand.bb;
        const acted = new Array<boolean>(n).fill(false);
        let p = 0; // index into ring of who is to act
        const canAct = (i: number) => !folded[i] && stack[i] > 0;
        const closed = () => ring.every((i) => !canAct(i) || (acted[i] && bets[i] === maxBet));
        const apply = (i: number, move: Move, size: Size | null | undefined, implied: boolean) => {
            let to = bets[i];
            if (move === 'fold') folded[i] = true;
            else if (move === 'check') { /* nothing */ }
            else if (move === 'call' && maxBet <= bets[i]) move = 'check';
            else if (move === 'call') to = Math.min(maxBet, bets[i] + stack[i]);
            else if (move === 'allin') to = bets[i] + stack[i];
            else {
                // bet or raise: the size as told, or a guess.
                const potNow = pot + bets.reduce((a, b) => a + b, 0);
                let target: number;
                if (size) {
                    if (size.kind === 'chips') target = size.value;
                    else if (size.kind === 'bb') target = size.value * hand.bb;
                    else if (size.kind === 'x') target = size.value * Math.max(maxBet, hand.bb);
                    else target = maxBet + size.value * (potNow + (maxBet - bets[i]));
                } else if (street === 'preflop' && maxBet <= hand.bb) {
                    const o = defaultOpen(game, effBb);
                    target = o * hand.bb;
                    assumed.push({ key: 'open', label: `${hand.seats[i].hero ? 'Your' : hand.seats[i].name} open`, value: `${o}bb (${chips(hand, target)})` });
                } else if (maxBet === 0) {
                    target = Math.round(potNow * 0.5);
                    assumed.push({ key: 'size', label: `${hand.seats[i].hero ? 'Your' : hand.seats[i].name} ${street} bet`, value: `½ pot (${chips(hand, target)})` });
                } else {
                    target = maxBet * 3;
                    assumed.push({ key: 'size', label: `${hand.seats[i].hero ? 'Your' : hand.seats[i].name} ${street} raise`, value: `3x (${chips(hand, target)})` });
                }
                const unit = hand.bb >= 100 ? 50 : hand.currency ? 1 : 1;
                to = Math.min(bets[i] + stack[i], Math.max(maxBet + 1, Math.round(target / unit) * unit));
                if (to === bets[i] + stack[i]) move = 'allin';
            }
            const add = Math.max(0, to - bets[i]);
            stack[i] -= add;
            bets[i] = to;
            if (to > maxBet) { lastRaise = Math.max(lastRaise, to - maxBet); maxBet = to; acted.fill(false); }
            acted[i] = true;
            out.push({ street, seat: i, move, to, add, ...(implied ? { implied: true } : {}) });
        };
        // Everyone between the last actor and `target` who should have acted: folds facing a bet, checks otherwise.
        const fillTo = (target: number) => {
            let guard = 0;
            while (ring[p % n] !== target && guard++ < n * 3) {
                const i = ring[p % n];
                if (canAct(i) && !(acted[i] && bets[i] === maxBet)) apply(i, bets[i] < maxBet ? 'fold' : 'check', null, true);
                p++;
            }
        };
        for (const a of told) {
            if (!canAct(a.seat)) continue;
            fillTo(a.seat);
            apply(a.seat, a.move === 'check' && bets[a.seat] < maxBet ? 'call' : a.move, a.size, false);
            p++;
        }
        // Close the street: whoever still faces a bet folds, the rest check — unless nobody acted at all on a later street.
        if (told.length || street === 'preflop') {
            let guard = 0;
            while (!closed() && guard++ < n * 3) {
                const i = ring[p % n];
                if (canAct(i) && !(acted[i] && bets[i] === maxBet)) apply(i, bets[i] < maxBet ? 'fold' : 'check', null, true);
                p++;
            }
        }
        if (folded.filter((f) => !f).length < 2) break;
    }
    return out;
}

// ── The timeline ──────────────────────────────────────────────────────

interface Snap { t: number; stacks: number[]; bets: number[]; pot: number }
interface Flight { t0: number; d: number; amount: number; from: [number, number]; to: [number, number]; seatFrom: number }
interface Pill { seat: number; text: string; kind: 'fold' | 'check' | 'call' | 'bet' | 'allin' | 'post' | 'hand' | 'unknown'; t0: number; t1: number }
/** The moments of a hand a sound can mark; each one's sound and volume can be changed (ReplayDoc.sounds). */
export type CueKind = 'deal' | 'chips' | 'check' | 'collect' | 'board' | 'reveal' | 'allin' | 'verdict';
export const CUE_KINDS: { kind: CueKind; label: string; fx: string }[] = [
    { kind: 'deal', label: 'Deal', fx: 'card-shuffle' }, { kind: 'chips', label: 'Chips in', fx: 'chips' }, { kind: 'check', label: 'Check', fx: 'table-knock' },
    { kind: 'allin', label: 'All in', fx: 'impact-2' }, { kind: 'board', label: 'Board card', fx: 'card-flip' }, { kind: 'collect', label: 'Pot collected', fx: 'chip-splash' },
    { kind: 'reveal', label: 'Cards turned', fx: 'card-flip-2' }, { kind: 'verdict', label: 'Verdict', fx: 'level-up' },
];
export interface ReplayCue { t: number; kind: CueKind; fx: string; volume: number }

export interface Timeline {
    duration: number;
    snaps: Snap[];
    flights: Flight[];
    pills: Pill[];
    /** Per seat: when its two hole cards land. */
    dealt: number[][];
    folds: (number | null)[];
    heroFlip: number;
    board: (number | null)[];
    showdown: number | null;
    /** When each street's action starts, for the timeline's labels. */
    streets: { street: Street; t: number }[];
    /** Review: the pause after each street's action, where its coach note shows. */
    pauses: { street: Street; t0: number; t1: number }[];
    cues: ReplayCue[];
    glow: { seat: number; t0: number; t1: number }[];
    /** Review: when the verdict card comes up, at the end. */
    verdict: number | null;
}

const DEAL = 0.26;
const timelineCache = new WeakMap<ReplayDoc, Timeline>();

/** The replay's timeline: every snap, flight, pill and card, laid out in seconds. Cached per doc. */
export function timelineOf(doc: ReplayDoc): Timeline {
    const hit = timelineCache.get(doc);
    if (hit) return hit;
    const tl = build(doc);
    timelineCache.set(doc, tl);
    return tl;
}

/** How long the replay plays, seconds: the reel's clip length. */
export function replayLength(doc: ReplayDoc): number {
    return timelineOf(doc).duration;
}

function build(doc: ReplayDoc): Timeline {
    const h = doc.hand;
    const n = h.seats.length;
    const g = geometry(h, doc.mode);
    const stacks = h.seats.map((s) => s.stack);
    const bets = new Array<number>(n).fill(0);
    let pot = 0;
    const tl: Timeline = { duration: 0, snaps: [], flights: [], pills: [], dealt: h.seats.map(() => []), folds: new Array(n).fill(null), heroFlip: 0, board: [null, null, null, null, null], showdown: null, streets: [], pauses: [], cues: [], glow: [], verdict: null };
    const snap = (t: number) => tl.snaps.push({ t, stacks: [...stacks], bets: [...bets], pot });
    snap(0);
    let T = 1.2;
    // The part of a bet nobody matched goes back to its player before the pot is collected.
    const giveBack = (t: number): boolean => {
        const order = bets.map((b, i) => [b, i] as const).sort((a, b) => b[0] - a[0]);
        const [top, second] = [order[0], order[1] ?? [0, -1] as const];
        const excess = top[0] - second[0];
        if (excess <= 0 || top[0] === 0) return false;
        const i = top[1];
        tl.flights.push({ t0: t, d: 0.4, amount: excess, from: g.bet[i], to: g.chipFrom[i], seatFrom: -2 });
        bets[i] -= excess; stacks[i] += excess;
        snap(t + 0.4);
        return true;
    };
    const fly = (seat: number, amount: number, t: number, toPot = false) => {
        const from = g.chipFrom[seat], to = toPot ? g.pot : g.bet[seat];
        tl.flights.push({ t0: t, d: toPot ? 0.45 : 0.36, amount, from, to, seatFrom: seat });
    };
    // Blinds and ante.
    const anteSeats = h.anteMode === 'each' ? h.seats.map((_, i) => i) : h.anteMode === 'bb' ? [1] : [];
    for (const i of anteSeats) { const a = Math.min(h.ante, stacks[i]); stacks[i] -= a; fly(i, a, T + 0.4, true); pot += a; }
    const postBlind = (i: number, amt: number, label: string, t: number) => {
        const a = Math.min(amt, stacks[i]);
        stacks[i] -= a; bets[i] += a;
        fly(i, a, t);
        tl.pills.push({ seat: i, text: label, kind: 'post', t0: t, t1: t + 1.3 });
    };
    postBlind(0, h.sb, `SB ${chips(h, h.sb)}`, T);
    postBlind(1, h.bb, h.anteMode === 'bb' ? 'BB + ANTE' : `BB ${chips(h, h.bb)}`, T + 0.4);
    snap(T + 0.45);
    tl.cues.push({ t: T + 0.15, kind: 'chips', fx: 'chips', volume: 0.45 });
    // The deal, starting left of the button.
    T += 1.1;
    for (let k = 0; k < 2; k++) for (let j = 0; j < n; j++) tl.dealt[j].push(T + (k * n + j) * 0.055 + DEAL);
    tl.cues.push({ t: T, kind: 'deal', fx: 'card-shuffle', volume: 0.35 });
    T += 2 * n * 0.055 + DEAL + 0.25;
    tl.heroFlip = T;
    tl.cues.push({ t: T, kind: 'reveal', fx: 'card-flip-2', volume: 0.7 });
    T += 0.6;

    const streets: Street[] = ['preflop', 'flop', 'turn', 'river'];
    const boardAt = [3, 4, 5];
    const liveCount = () => tl.folds.filter((f) => f === null).length;
    let allInRunout = false;
    for (let si = 0; si < streets.length; si++) {
        const street = streets[si];
        const acts = h.actions.filter((a) => a.street === street);
        if (si > 0) {
            if (liveCount() < 2) break;
            // Collect the bets into the pot, then deal the street.
            const any = bets.some((b) => b > 0);
            if (any && giveBack(T)) T += 0.5;
            if (any) {
                for (let i = 0; i < n; i++) if (bets[i] > 0) tl.flights.push({ t0: T, d: 0.5, amount: bets[i], from: g.bet[i], to: g.pot, seatFrom: -1 });
                tl.cues.push({ t: T + 0.3, kind: 'collect', fx: 'chip-splash', volume: 0.45 });
                pot += bets.reduce((a, b) => a + b, 0);
                bets.fill(0);
                snap(T + 0.5);
                T += 0.9;
            }
            const from = si === 1 ? 0 : boardAt[si - 2];
            const to = boardAt[si - 1];
            for (let c = from; c < to; c++) { tl.board[c] = T + (c - from) * 0.16; }
            tl.cues.push({ t: T, kind: 'board', fx: 'card-flip', volume: 0.75 });
            T += 1.0 + (to - from - 1) * 0.16;
        }
        tl.streets.push({ street, t: T });
        for (const a of acts) {
            const s = a.seat;
            if (a.move === 'fold') {
                tl.pills.push({ seat: s, text: 'FOLD', kind: 'fold', t0: T, t1: T + 0.85 });
                tl.folds[s] = T;
                T += a.implied ? 0.42 : 0.7;
                continue;
            }
            if (a.move === 'check') {
                tl.pills.push({ seat: s, text: 'CHECK', kind: 'check', t0: T, t1: T + 1.3 });
                tl.glow.push({ seat: s, t0: T, t1: T + 1.3 });
                tl.cues.push({ t: T, kind: 'check', fx: 'table-knock', volume: 0.5 });
                T += a.implied ? 0.6 : 0.95;
                continue;
            }
            const label = a.move === 'call' ? `CALL ${chips(h, a.add)}` : a.move === 'allin' ? `ALL IN ${chips(h, a.to)}` : `${a.move === 'raise' || (street === 'preflop') ? 'RAISE' : 'BET'} ${chips(h, a.to)}`;
            const kind: Pill['kind'] = a.move === 'call' ? 'call' : a.move === 'allin' ? 'allin' : 'bet';
            const hold = a.move === 'allin' ? 2.4 : 1.6;
            tl.pills.push({ seat: s, text: label, kind, t0: T, t1: T + hold });
            tl.glow.push({ seat: s, t0: T, t1: T + hold });
            stacks[s] -= a.add;
            fly(s, a.add, T + 0.12);
            bets[s] = a.to;
            snap(T + 0.12 + 0.36);
            tl.cues.push({ t: T + 0.25, kind: 'chips', fx: 'chips', volume: 0.5 });
            if (a.move === 'allin') tl.cues.push({ t: T, kind: 'allin', fx: 'impact-2', volume: 0.5 });
            T += a.move === 'allin' ? 1.9 : 1.3;
        }
        const note = doc.mode === 'review' ? doc.coach?.streets.find((c) => c.street === street && c.on) : undefined;
        if (acts.length && note) {
            const d = Math.max(4, Math.min(7.5, 3 + note.note.length / 36));
            tl.pauses.push({ street, t0: T, t1: T + d });
            T += d;
        }
        // Everyone left all in: the rest of the board comes without betting.
        const canBet = h.seats.filter((_, i) => tl.folds[i] === null && stacks[i] > 0).length;
        if (liveCount() >= 2 && canBet < 2 && si < 3) allInRunout = true;
        if (allInRunout && acts.length === 0 && si > 0) T += 0.4;
    }
    // The last bets into the pot, then the showdown.
    if (bets.some((b) => b > 0) && giveBack(T)) T += 0.5;
    if (bets.some((b) => b > 0)) {
        for (let i = 0; i < n; i++) if (bets[i] > 0) tl.flights.push({ t0: T, d: 0.5, amount: bets[i], from: g.bet[i], to: g.pot, seatFrom: -1 });
        pot += bets.reduce((a, b) => a + b, 0);
        bets.fill(0);
        snap(T + 0.5);
        tl.cues.push({ t: T + 0.3, kind: 'collect', fx: 'chip-splash', volume: 0.45 });
        T += 0.9;
    }
    const live = h.seats.map((_, i) => i).filter((i) => tl.folds[i] === null);
    if (live.length >= 2) {
        tl.showdown = T;
        tl.cues.push({ t: T, kind: 'reveal', fx: 'card-flip-2', volume: 0.7 });
        const board = h.board.filter(Boolean) as CardCode[];
        const known = live.filter((i) => h.seats[i].cards.every(Boolean));
        const ranks = new Map(known.map((i) => [i, rank7([...(h.seats[i].cards as CardCode[]), ...board])]));
        // A winner only when every hand still in is known and the board is out.
        let winners: number[] = [];
        if (known.length === live.length && board.length === 5) {
            const top = [...ranks.values()].reduce((a, b) => (cmp(a, b) >= 0 ? a : b));
            winners = known.filter((i) => cmp(ranks.get(i)!, top) === 0);
        }
        for (const i of live) {
            const k = h.seats[i].cards.every(Boolean);
            const name = k ? handName([...(h.seats[i].cards as CardCode[]), ...board]) : 'HAND NOT GIVEN';
            const won = winners.includes(i);
            tl.pills.push({ seat: i, text: won ? `${winners.length > 1 ? 'SPLIT' : 'WINS'} · ${name}` : name, kind: won ? 'call' : k ? 'hand' : 'unknown', t0: T, t1: T + (doc.mode === 'review' ? 5 : 4) });
        }
        if (winners.length) {
            const share = Math.floor(pot / winners.length);
            for (const w of winners) tl.flights.push({ t0: T + 1.3, d: 0.6, amount: share, from: g.pot, to: g.chipFrom[w], seatFrom: -3 });
            for (const w of winners) stacks[w] += share;
            pot = 0;
            snap(T + 1.9);
            tl.cues.push({ t: T + 1.4, kind: 'collect', fx: 'chip-splash', volume: 0.5 });
        }
        T += doc.mode === 'review' ? 5 : 4;
    } else {
        // Everyone else folded: the pot goes to the last player in.
        if (live.length === 1 && pot > 0) {
            tl.flights.push({ t0: T, d: 0.6, amount: pot, from: g.pot, to: g.chipFrom[live[0]], seatFrom: -3 });
            stacks[live[0]] += pot; pot = 0; snap(T + 0.6);
            tl.pills.push({ seat: live[0], text: 'WINS THE POT', kind: 'call', t0: T, t1: T + 2 });
        }
        T += 2;
    }
    if (doc.mode === 'review' && doc.coach && doc.coach.streets.some((c) => c.on)) {
        tl.verdict = T;
        tl.cues.push({ t: T, kind: 'verdict', fx: 'level-up', volume: 0.35 });
        T += 6;
    }
    tl.duration = Math.round(T * 10) / 10;
    return tl;
}

export const heroIndex = (h: ReplayHand) => Math.max(0, h.seats.findIndex((s) => s.hero));

/** The best five of up to seven cards as a comparable list: category first, then the ranks that break ties. */
export function rank7(cards: CardCode[]): number[] {
    const cs = cards.filter(Boolean);
    let best: number[] = [-1];
    const k = Math.min(5, cs.length);
    const pick = (start: number, chosen: CardCode[]) => {
        if (chosen.length === k) { const r = rank5(chosen); if (cmp(r, best) > 0) best = r; return; }
        for (let i = start; i < cs.length; i++) pick(i + 1, [...chosen, cs[i]]);
    };
    pick(0, []);
    return best;
}

const cmp = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; } return 0; };

function rank5(cs: CardCode[]): number[] {
    const rs = cs.map((c) => RANKS.indexOf(c[0])).sort((a, b) => b - a);
    const flush = cs.length === 5 && cs.every((c) => c[1] === cs[0][1]);
    const u = [...new Set(rs)];
    let straight = -1;
    if (u.length === 5 && u[0] - u[4] === 4) straight = u[0];
    if (u.join() === '12,3,2,1,0') straight = 3;
    const counts = new Map<number, number>();
    for (const r of rs) counts.set(r, (counts.get(r) ?? 0) + 1);
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const shape = groups.map((g) => g[1]).join('');
    const ordered = groups.map((g) => g[0]);
    if (straight >= 0 && flush) return [8, straight];
    if (shape === '41') return [7, ...ordered];
    if (shape === '32') return [6, ...ordered];
    if (flush) return [5, ...rs];
    if (straight >= 0) return [4, straight];
    if (shape.startsWith('3')) return [3, ...ordered];
    if (shape.startsWith('22')) return [2, ...ordered];
    if (shape.startsWith('2')) return [1, ...ordered];
    return [0, ...rs];
}

/** "PAIR OF 6s", "TWO PAIR", "FLUSH" for a 7- (or fewer) card hand. */
export function handName(cards: CardCode[]): string {
    const cs = cards.filter(Boolean);
    const ranks = cs.map((c) => RANKS.indexOf(c[0])).sort((a, b) => b - a);
    const counts = new Map<number, number>();
    for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
    const bySuit = new Map<string, number>();
    for (const c of cs) bySuit.set(c[1], (bySuit.get(c[1]) ?? 0) + 1);
    const uniq = [...new Set(ranks)];
    const straight = (() => { const u = uniq.includes(12) ? [...uniq, -1] : uniq; for (let i = 0; i + 4 < u.length; i++) if (u[i] - u[i + 4] === 4) return true; return false; })();
    const flush = [...bySuit.values()].some((v) => v >= 5);
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const name = (r: number) => `${RANKS[r] === 'T' ? '10' : RANKS[r]}s`;
    if (straight && flush) return 'STRAIGHT FLUSH';
    if (groups[0][1] === 4) return `QUADS, ${name(groups[0][0])}`;
    if (groups[0][1] === 3 && (groups[1]?.[1] ?? 0) >= 2) return 'FULL HOUSE';
    if (flush) return 'FLUSH';
    if (straight) return 'STRAIGHT';
    if (groups[0][1] === 3) return `TRIPS, ${name(groups[0][0])}`;
    if (groups[0][1] === 2 && (groups[1]?.[1] ?? 0) === 2) return 'TWO PAIR';
    if (groups[0][1] === 2) return `PAIR OF ${name(groups[0][0])}`;
    return `${RANKS[ranks[0]] === 'T' ? '10' : RANKS[ranks[0]]} HIGH`;
}

// ── Geometry ──────────────────────────────────────────────────────────

/** Where everything sits, in frame pixels, for this hand and mode. */
interface Geo {
    k: number;
    box: { x: number; y: number; w: number; h: number };
    rail: { x: number; y: number; w: number; h: number };
    plate: [number, number][];
    avatar: [number, number][];
    bet: [number, number][];
    chipFrom: [number, number][];
    pill: [number, number, 'below' | 'right'][];
    pot: [number, number];
    boardY: number;
    button: [number, number];
}

/** Plate centres as fractions of the table box, clockwise from the hero at the bottom. */
const LAYOUT: Record<number, [number, number][]> = {
    2: [[0.5, 0.93], [0.5, 0.1]],
    3: [[0.5, 0.93], [0.13, 0.32], [0.87, 0.32]],
    4: [[0.5, 0.93], [0.11, 0.5], [0.5, 0.1], [0.89, 0.5]],
    5: [[0.5, 0.93], [0.11, 0.62], [0.3, 0.1], [0.7, 0.1], [0.89, 0.62]],
    6: [[0.5, 0.93], [0.11, 0.7], [0.11, 0.3], [0.5, 0.08], [0.89, 0.3], [0.89, 0.7]],
    7: [[0.5, 0.93], [0.11, 0.74], [0.1, 0.44], [0.27, 0.1], [0.73, 0.1], [0.9, 0.44], [0.89, 0.74]],
    8: [[0.5, 0.93], [0.12, 0.79], [0.1, 0.53], [0.15, 0.27], [0.5, 0.08], [0.85, 0.27], [0.9, 0.53], [0.88, 0.79]],
    9: [[0.5, 0.93], [0.12, 0.8], [0.1, 0.555], [0.12, 0.31], [0.33, 0.1], [0.67, 0.1], [0.88, 0.31], [0.9, 0.555], [0.88, 0.8]],
    10: [[0.5, 0.93], [0.12, 0.82], [0.09, 0.62], [0.09, 0.4], [0.2, 0.15], [0.5, 0.07], [0.8, 0.15], [0.91, 0.4], [0.91, 0.62], [0.88, 0.82]],
};

/** The table's box in the frame: inside every platform's safe area, shorter in Review to leave room for the coach note. */
export const TABLE_BOX = { x: 56, w: 848, top: 360, storyBottom: 1320, reviewBottom: 1095 };
/** Where render.ts puts the creator's badge on a replay: under the table, above every platform's caption. */
export const REPLAY_BADGE_TOP = 1338;

const geoCache = new WeakMap<ReplayHand, Map<string, Geo>>();

function geometry(h: ReplayHand, mode: ReplayDoc['mode']): Geo {
    let m = geoCache.get(h);
    if (!m) { m = new Map(); geoCache.set(h, m); }
    const hit = m.get(mode);
    if (hit) return hit;
    const n = h.seats.length;
    const box = { x: TABLE_BOX.x, y: TABLE_BOX.top, w: TABLE_BOX.w, h: (mode === 'review' ? TABLE_BOX.reviewBottom : TABLE_BOX.storyBottom) - TABLE_BOX.top };
    const k = Math.min(1, box.h / 1040);
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    const rail = { w: box.w * 0.58, h: box.h * 0.8, x: 0, y: 0 };
    rail.x = cx - rail.w / 2; rail.y = cy - rail.h / 2;
    const lay = LAYOUT[n] ?? LAYOUT[9];
    const hero = heroIndex(h);
    // Seat i of the hand sits at layout slot (i - hero) mod n: clockwise from the hero.
    const plate: [number, number][] = h.seats.map((_, i) => { const [fx, fy] = lay[(i - hero + n) % n]; return [box.x + fx * box.w, box.y + fy * box.h]; });
    const avatar = plate.map(([x, y]) => [x, y - 62 * k] as [number, number]);
    const pot: [number, number] = [cx, cy + 105 * k];
    const boardY = cy - 20 * k;
    const bet = plate.map(([x, y], i) => {
        const slot = (i - hero + n) % n;
        if (slot === 0) return [x, y - 235 * k] as [number, number];
        const fy = lay[slot][1];
        // Seats along the top keep their chips just under their pill, clear of the felt's words.
        if (fy < 0.2) return [x + (cx - x) * 0.22, y + 150 * k] as [number, number];
        const f = fy > 0.4 && fy < 0.7 ? 0.33 : 0.4;
        return [x + (cx - x) * f, y + (cy - y) * f] as [number, number];
    });
    const chipFrom = plate.map(([x, y], i) => { const [bx, by] = bet[i]; const d = Math.hypot(bx - x, by - y) || 1; return [x + (bx - x) / d * 50 * k, y + (by - y) / d * 50 * k] as [number, number]; });
    const pill = plate.map(([x, y], i) => ((i - hero + n) % n === 0 ? [x + 118 * k, y, 'right'] : [x, y + 66 * k, 'below']) as [number, number, 'below' | 'right']);
    const btnSeat = h.seats.findIndex((s) => s.pos === 'BTN');
    const bs = btnSeat >= 0 ? btnSeat : 0;
    const button: [number, number] = (bs - hero + n) % n === 0
        ? [plate[bs][0] - 135 * k, plate[bs][1] - 20 * k]
        : [plate[bs][0] + (cx - plate[bs][0]) * 0.32, plate[bs][1] + (cy - plate[bs][1]) * 0.32 + 50 * k];
    const g: Geo = { k, box, rail, plate, avatar, bet, chipFrom, pill, pot, boardY, button };
    m.set(mode, g);
    return g;
}

// ── Drawing ───────────────────────────────────────────────────────────

type Ctx = CanvasRenderingContext2D;
type Fonts = { sans: string; mono: string };
/** The renderer's picture cache: a loaded image for a URL, or null until it is in. */
export type Pictures = (src: string) => CanvasImageSource | null;
/** The drawn card back for this frame (set at the top of drawReplay). */
let backArt: CanvasImageSource | null = null;

/** The image cover-cropped into the box. */
function cover(ctx: Ctx, im: CanvasImageSource, x: number, y: number, w: number, h: number) {
    const iw = (im as HTMLImageElement).naturalWidth || (im as { width: number }).width;
    const ih = (im as HTMLImageElement).naturalHeight || (im as { height: number }).height;
    if (!iw || !ih) return;
    const s = Math.max(w / iw, h / ih);
    const sw = w / s, sh = h / s;
    ctx.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
const easeInOut = (x: number) => { const c = clamp01(x); return c * c * (3 - 2 * c); };
const easeBack = (x: number) => { const c = clamp01(x) - 1; return 1 + 2.9 * c ** 3 + 1.9 * c ** 2; };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
    const q = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + q, y);
    ctx.arcTo(x + w, y, x + w, y + h, q);
    ctx.arcTo(x + w, y + h, x, y + h, q);
    ctx.arcTo(x, y + h, x, y, q);
    ctx.arcTo(x, y, x + w, y, q);
    ctx.closePath();
}

function hexA(hex: string, a: number): string {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
    const v = parseInt(full, 16);
    if (Number.isNaN(v)) return `rgba(0,0,0,${a})`;
    return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}

/** The value at `t` of the last snap at or before it. */
function snapAt(tl: Timeline, t: number): Snap {
    let s = tl.snaps[0];
    for (const x of tl.snaps) { if (x.t <= t) s = x; else break; }
    return s;
}

const SUIT_GLYPH: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

/** Paints the table at second `t` over the whole 1080×1920 frame (the caller's transform already scaled). */
export function drawReplay(ctx: Ctx, doc: ReplayDoc, t: number, f: Fonts, img: Pictures = () => null): void {
    const h = doc.hand;
    const look = lookOf(doc);
    backArt = look.backImage ? img(look.backImage) : null;
    const tl = timelineOf(doc);
    const g = geometry(h, doc.mode);
    const k = g.k;
    const W = 1080, H = 1920;

    // Room: a drawn one, darkened enough for the plates and texts, or the gradient.
    const room = look.roomImage ? img(look.roomImage) : null;
    if (room) {
        cover(ctx, room, 0, 0, W, H);
        ctx.fillStyle = 'rgba(6,6,12,0.38)';
        ctx.fillRect(0, 0, W, H);
    } else {
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, look.bg);
        bg.addColorStop(1, look.bgEdge);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);
    }
    const cx = g.rail.x + g.rail.w / 2, cy = g.rail.y + g.rail.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 1.5);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, g.rail.w * 0.95);
    glow.addColorStop(0, hexA(look.felt, 0.3));
    glow.addColorStop(1, hexA(look.felt, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-W, -H, W * 2, H * 2);
    ctx.restore();

    // Rail, felt, line.
    const r = g.rail;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 40 * k;
    ctx.shadowOffsetY = 18 * k;
    rr(ctx, r.x, r.y, r.w, r.h, r.w / 2);
    ctx.fillStyle = look.rail;
    ctx.fill();
    ctx.restore();
    rr(ctx, r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3, r.w / 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();
    const inset = 30 * k;
    const fx = r.x + inset, fy = r.y + inset, fw = r.w - inset * 2, fh = r.h - inset * 2;
    ctx.save();
    rr(ctx, fx, fy, fw, fh, fw / 2);
    ctx.clip();
    const cloth = look.feltImage ? img(look.feltImage) : null;
    if (cloth) {
        // A drawn felt, with a light vignette so it still reads as a table.
        cover(ctx, cloth, fx, fy, fw, fh);
        ctx.translate(cx, cy - fh * 0.06);
        ctx.scale(1, fh / fw);
        const vg = ctx.createRadialGradient(0, 0, fw * 0.25, 0, 0, fw * 0.62);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = vg;
        ctx.fillRect(-fw, -fw, fw * 2, fw * 2);
    } else {
        ctx.translate(cx, cy - fh * 0.06);
        ctx.scale(1, fh / fw);
        const fg = ctx.createRadialGradient(0, 0, 0, 0, 0, fw * 0.62);
        fg.addColorStop(0, look.felt);
        fg.addColorStop(1, look.feltEdge);
        ctx.fillStyle = fg;
        ctx.fillRect(-fw, -fw, fw * 2, fw * 2);
    }
    ctx.restore();
    // A soft shadow where the felt meets the rail.
    ctx.save();
    rr(ctx, fx, fy, fw, fh, fw / 2);
    ctx.clip();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 26 * k;
    rr(ctx, fx - 40, fy - 40, fw + 80, fh + 80, (fw + 80) / 2);
    rr(ctx, fx, fy, fw, fh, fw / 2);
    ctx.lineWidth = 40;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.stroke();
    ctx.restore();
    const li = 82 * k;
    rr(ctx, r.x + li, r.y + li, r.w - li * 2, r.h - li * 2, (r.w - li * 2) / 2);
    ctx.strokeStyle = hexA(look.line, 0.7);
    ctx.lineWidth = 2.5 * k;
    ctx.stroke();

    // Felt text.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = look.feltText;
    ctx.font = `600 ${Math.round(23 * k)}px ${f.sans}`;
    ctx.fillText(h.title, cx, cy - 175 * k);
    ctx.fillStyle = hexA(look.feltText, 0.8);
    ctx.font = `500 ${Math.round(22 * k)}px ${f.sans}`;
    ctx.fillText(`${chips(h, h.sb)}/${chips(h, h.bb)}${h.ante ? `  ·  ${h.anteMode === 'bb' ? 'BB ANTE' : 'ANTE'} ${chips(h, h.ante)}` : ''}`, cx, cy - 142 * k);

    // Dealer button.
    disc(ctx, g.button[0], g.button[1], 22 * k, f, k);

    // Pot.
    const s = snapAt(tl, t);
    const toWinner = tl.flights.some((fl) => fl.seatFrom === -3 && t >= fl.t0 && t < fl.t0 + fl.d);
    if (s.pot > 0 && !toWinner) {
        const last = [...tl.snaps].reverse().find((x) => x.t <= t && x.pot === s.pot);
        const pop = last ? 1 + 0.08 * (1 - easeOut((t - last.t) / 0.3)) : 1;
        pile(ctx, g.pot[0], g.pot[1], s.pot, h, f, k * pop, 'POT');
    }
    // Bets in front of players (a seat's bet shows once its chips land).
    for (let i = 0; i < h.seats.length; i++) {
        const flying = tl.flights.find((fl) => fl.seatFrom === -1 && fl.from === g.bet[i] && t >= fl.t0 && t < fl.t0 + fl.d);
        const back = tl.flights.find((fl) => fl.seatFrom === -2 && fl.from === g.bet[i] && t >= fl.t0 && t < fl.t0 + fl.d);
        if (back && s.bets[i] > 0) { pile(ctx, g.bet[i][0], g.bet[i][1], s.bets[i] - back.amount, h, f, k); continue; }
        if (s.bets[i] > 0 && !flying) pile(ctx, g.bet[i][0], g.bet[i][1], s.bets[i], h, f, k);
    }

    // Board.
    const cw = 76 * k, ch = 106 * k, gap = 8 * k;
    const bx0 = cx - (5 * cw + 4 * gap) / 2;
    for (let i = 0; i < 5; i++) {
        const ta = tl.board[i];
        const code = h.board[i];
        if (ta === null || !code || t < ta - 0.18) continue;
        const x = bx0 + i * (cw + gap) + cw / 2, y = g.boardY;
        if (t < ta) { const p = easeOut((t - (ta - 0.18)) / 0.18); ctx.save(); ctx.globalAlpha = p; cardBack(ctx, x, y - 24 * k * (1 - p), cw, ch, look); ctx.restore(); continue; }
        flipCard(ctx, x, y, cw, ch, code, (t - ta) / 0.3, look, f);
    }

    // Seats.
    // Every seat is there from the first frame: it is the reel's poster, and the paused stage at 0:00.
    for (let i = 0; i < h.seats.length; i++) {
        const seat = h.seats[i];
        const sc = 1;
        const [ax, ay] = g.avatar[i];
        const [px, py] = g.plate[i];
        const foldT = tl.folds[i];
        const folded = foldT !== null && t > foldT;
        const alpha = folded ? lerp(1, 0.42, easeOut((t - (foldT as number) - 0.15) / 0.35)) : 1;
        const gl = tl.glow.find((x) => x.seat === i && t >= x.t0 && t < x.t1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(px, py); ctx.scale(sc, sc); ctx.translate(-px, -py);
        if (gl) {
            const a = Math.min(1, (t - gl.t0) / 0.15, (gl.t1 - t) / 0.25) * (0.75 + 0.25 * Math.sin((t - gl.t0) * 9));
            ctx.save();
            ctx.globalAlpha = alpha * a;
            ctx.shadowColor = 'rgba(255,255,255,0.9)';
            ctx.shadowBlur = 24 * k;
            ctx.beginPath(); ctx.arc(ax, ay, 52 * k, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 6 * k; ctx.stroke();
            ctx.restore();
        }
        // The plate hides the avatar's foot: draw only the part above it, so a dimmed seat doesn't show one through the other.
        ctx.save();
        ctx.beginPath(); ctx.rect(ax - 80 * k, ay - 80 * k, 160 * k, py - 36 * k - (ay - 80 * k)); ctx.clip();
        const named = doc.names?.[seat.hero ? 'HERO' : seat.pos]?.trim();
        avatar(ctx, ax, ay, 50 * k, seat.hero ? look.hero : i === villainIndex(h) ? look.accent : '#ECEDF2', seat.hero || i === villainIndex(h) ? 7 * k : 4 * k, named ? initialsOf(named) : null, f);
        ctx.restore();
        // Hole cards.
        for (let c = 0; c < 2; c++) {
            const ta = tl.dealt[i][c];
            if (ta === undefined || t < ta) continue;
            const hero = !!seat.hero;
            const w = hero ? 62 * k : 44 * k, hh = hero ? 88 * k : 62 * k;
            const x = ax + (c === 0 ? -1 : 1) * (hero ? 32 : 22) * k, y = py - 36 * k - hh / 2 + 4 * k;
            if (folded && foldT !== null && t > foldT + 0.1) {
                const p = easeInOut((t - foldT - 0.1) / 0.45);
                if (p < 1) { ctx.save(); ctx.globalAlpha = (1 - p) * alpha; cardBack(ctx, lerp(x, cx, p), lerp(y, cy, p), w * (1 - 0.4 * p), hh * (1 - 0.4 * p), look); ctx.restore(); }
                continue;
            }
            if (hero) {
                const code = seat.cards[c];
                if (code && t >= tl.heroFlip) flipCard(ctx, x, y, w, hh, code, (t - tl.heroFlip) / 0.3, look, f);
                else cardBack(ctx, x, y, w, hh, look);
            } else if (tl.showdown !== null && t >= tl.showdown) {
                const code = seat.cards[c];
                flipCard(ctx, x, y, w, hh, code ?? '??', (t - tl.showdown) / 0.3, look, f);
            } else cardBack(ctx, x, y, w, hh, look);
        }
        plate(ctx, px, py, { ...seat, name: seatName(doc, seat) }, snapAt(tl, t).stacks[i], h, look, f, k, i === villainIndex(h));
        ctx.restore();
    }

    // Cards in flight (the deal).
    for (let i = 0; i < h.seats.length; i++) for (let c = 0; c < 2; c++) {
        const ta = tl.dealt[i][c];
        if (ta === undefined || t < ta - DEAL || t >= ta) continue;
        const p = easeOut((t - (ta - DEAL)) / DEAL);
        const hero = !!h.seats[i].hero;
        const [ax] = g.avatar[i];
        const tx = ax + (c === 0 ? -1 : 1) * (hero ? 32 : 22) * k, ty = g.plate[i][1] - 36 * k - (hero ? 44 : 31) * k;
        cardBack(ctx, lerp(cx, tx, p), lerp(cy, ty, p), (hero ? 62 : 44) * k * lerp(0.7, 1, p), (hero ? 88 : 62) * k * lerp(0.7, 1, p), look);
    }
    // Chips in flight.
    for (const fl of tl.flights) {
        if (t < fl.t0 || t >= fl.t0 + fl.d) continue;
        const p = easeInOut((t - fl.t0) / fl.d);
        chipStack(ctx, lerp(fl.from[0], fl.to[0], p), lerp(fl.from[1], fl.to[1], p), fl.amount, h, k);
    }
    // Action pills.
    for (const p of tl.pills) {
        if (t < p.t0 || t >= p.t1) continue;
        const a = Math.min(1, (p.t1 - t) / 0.25);
        const sc = t - p.t0 < 0.22 ? easeBack((t - p.t0) / 0.22) : 1;
        const [x, y, side] = g.pill[p.seat];
        pill(ctx, x, y, side, p.text, p.kind, look, f, k, a, sc);
    }
    // Review: the street's coach note under the table while the hand waits for it.
    for (const pz of tl.pauses) {
        if (t < pz.t0 - 0.05 || t >= pz.t1) continue;
        const c = doc.coach?.streets.find((x) => x.street === pz.street);
        if (!c) continue;
        const a = Math.min(1, (t - pz.t0) / 0.3, (pz.t1 - t) / 0.3);
        coachPanel(ctx, c, h, look, f, a);
    }
    if (tl.verdict !== null && t >= tl.verdict && doc.coach) verdictCard(ctx, doc.coach, h, look, f, easeOut((t - tl.verdict) / 0.5));
}

const VERDICT: Record<CoachStreet['verdict'], [string, string]> = {
    good: ['#34D27B', '#08301A'], ok: ['#34D27B', '#08301A'], close: ['#F5A524', '#2B1A00'], mistake: ['#E5484D', '#FFFFFF'], none: ['#2C2D3A', '#C8CBDC'],
};

function wrapText(ctx: Ctx, text: string, maxW: number): string[] {
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
        const tryLine = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(tryLine).width <= maxW || !cur) cur = tryLine;
        else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines;
}

/** The stats under a note: pot odds and equity, worked out in code. */
export function coachStats(c: CoachStreet): string {
    const parts: string[] = [];
    if (c.need != null) parts.push(`Need ${Math.round(c.need)}%`);
    if (c.have != null) parts.push(`You have ~${Math.round(c.have)}%`);
    return parts.join('  ·  ');
}

function coachPanel(ctx: Ctx, c: CoachStreet, h: ReplayHand, look: ReplayLook, f: Fonts, alpha: number) {
    const x = TABLE_BOX.x, w = TABLE_BOX.w, y = TABLE_BOX.reviewBottom + 14, hh = 1326 - y;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(0, 24 * (1 - alpha));
    rr(ctx, x, y, w, hh, 26);
    ctx.fillStyle = 'rgba(10,10,14,0.9)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = `500 22px ${f.mono}`; ctx.fillStyle = look.accent;
    ctx.fillText(c.street.toUpperCase(), x + 30, y + 34);
    const [bg, fg] = VERDICT[c.verdict];
    ctx.font = `700 21px ${f.sans}`;
    const lw = ctx.measureText(c.label).width + 30;
    rr(ctx, x + w - 30 - lw, y + 17, lw, 36, 18); ctx.fillStyle = bg; ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.fillText(c.label, x + w - 30 - lw / 2, y + 36);
    ctx.textAlign = 'left';
    ctx.font = `600 27px ${f.sans}`; ctx.fillStyle = '#F3F3FA';
    const all = wrapText(ctx, c.note, w - 60);
    const lines = all.slice(0, 3);
    if (all.length > 3) lines[2] = `${lines[2].replace(/[\s,.;:]+\S*$/, '')}…`;
    lines.forEach((l, i) => ctx.fillText(l, x + 30, y + 76 + i * 35));
    const stats = coachStats(c);
    if (stats) { ctx.font = `500 21px ${f.mono}`; ctx.fillStyle = '#B0A4FF'; ctx.fillText(stats, x + 30, y + hh - 26); }
    ctx.restore();
    void h;
}

function verdictCard(ctx: Ctx, coach: Coach, h: ReplayHand, look: ReplayLook, f: Fonts, p: number) {
    ctx.save();
    ctx.fillStyle = `rgba(6,6,12,${0.72 * p})`;
    ctx.fillRect(0, 0, 1080, 1920);
    ctx.globalAlpha = p;
    ctx.translate(0, 40 * (1 - p));
    const rows = coach.streets.filter((c) => c.on);
    const x = 60, w = 840, rowH = 96, y = 380, hh = 190 + rows.length * rowH + 170;
    rr(ctx, x, y, w, hh, 30);
    ctx.fillStyle = 'rgba(16,15,28,0.97)'; ctx.fill();
    ctx.strokeStyle = hexA(look.accent, 0.5); ctx.lineWidth = 3; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F3F3FA'; ctx.font = `700 52px ${f.sans}`;
    ctx.fillText('Hand verdict', x + 44, y + 70);
    const hero = h.seats[heroIndex(h)];
    ctx.fillStyle = '#8B8EA8'; ctx.font = `500 26px ${f.sans}`;
    ctx.fillText(`${replayHook(h).replace(/^Hand review:\s*/, '')}  ·  ${+(hero.stack / h.bb).toFixed(0)}bb`, x + 44, y + 122);
    rows.forEach((c, i) => {
        const ry = y + 190 + i * rowH;
        ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x + 44, ry - rowH / 2 + 6); ctx.lineTo(x + w - 44, ry - rowH / 2 + 6); ctx.stroke();
        ctx.font = `500 23px ${f.mono}`; ctx.fillStyle = look.accent; ctx.fillText(c.street.toUpperCase(), x + 44, ry);
        const [bg, fg] = VERDICT[c.verdict];
        ctx.font = `700 20px ${f.sans}`;
        const lw = ctx.measureText(c.label).width + 28;
        rr(ctx, x + 190, ry - 19, lw, 38, 19); ctx.fillStyle = bg; ctx.fill();
        ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.fillText(c.label, x + 190 + lw / 2, ry + 1); ctx.textAlign = 'left';
        ctx.font = `600 26px ${f.sans}`; ctx.fillStyle = '#F3F3FA';
        const line = wrapText(ctx, c.short || c.note, w - 44 - (220 + lw))[0] ?? '';
        ctx.fillText(line, x + 190 + lw + 24, ry);
    });
    const ly = y + 190 + rows.length * rowH - 20;
    rr(ctx, x + 44, ly, w - 88, 130, 20);
    ctx.fillStyle = hexA(look.accent, 0.18); ctx.fill();
    ctx.strokeStyle = hexA(look.accent, 0.55); ctx.lineWidth = 2; ctx.stroke();
    ctx.font = `500 21px ${f.mono}`; ctx.fillStyle = '#BEB2FF'; ctx.fillText('THE LESSON', x + 72, ly + 34);
    ctx.font = `700 31px ${f.sans}`; ctx.fillStyle = '#F3F3FA';
    wrapText(ctx, coach.lesson, w - 150).slice(0, 2).forEach((l, i) => ctx.fillText(l, x + 72, ly + 76 + i * 38));
    ctx.restore();
}

export const villainIndex = (h: ReplayHand): number => {
    const hero = heroIndex(h);
    // The opponent: the involved player who isn't the hero, else whoever put the most in.
    const inv = h.seats.findIndex((s, i) => i !== hero && s.involved);
    return inv;
};

const INITIAL_COLOURS = ['#2F9E8F', '#D9488B', '#3B82F6', '#E8A317', '#64748B', '#16A34A', '#EF4444', '#8B5CF6', '#0EA5E9'];

function initialsOf(name: string): string {
    const parts = name.trim().split(/\s+/);
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

function avatar(ctx: Ctx, x: number, y: number, r: number, ring: string, rw: number, initials: string | null = null, f?: Fonts) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = ring; ctx.fill();
    ctx.restore();
    if (initials && f) {
        const hue = INITIAL_COLOURS[[...initials].reduce((a, c) => a + c.charCodeAt(0), 0) % INITIAL_COLOURS.length];
        ctx.beginPath(); ctx.arc(x, y, r - rw, 0, Math.PI * 2); ctx.fillStyle = hue; ctx.fill();
        ctx.fillStyle = '#FFFFFF'; ctx.font = `700 ${Math.round(r * 0.72)}px ${f.sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(initials, x, y + 1);
        return;
    }
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r - rw, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#E9EAF0'; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = '#CCCFDA';
    ctx.beginPath(); ctx.ellipse(x, y - r * 0.3, r * 0.29, r * 0.31, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.72, r * 0.66, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}

function plate(ctx: Ctx, x: number, y: number, seat: ReplaySeat, stack: number, h: ReplayHand, look: ReplayLook, f: Fonts, k: number, villain: boolean) {
    const w = 190 * k, hh = 76 * k;
    const dark = look.plate === 'dark';
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 12 * k; ctx.shadowOffsetY = 4 * k;
    rr(ctx, x - w / 2, y - hh / 2, w, hh, 13 * k);
    ctx.fillStyle = dark ? '#14152A' : '#FFFFFF';
    ctx.fill();
    ctx.restore();
    const border = seat.hero ? look.hero : villain ? look.accent : dark ? 'rgba(255,255,255,0.18)' : '#D9DAE0';
    const bw = seat.hero ? 6 * k : villain ? 5 * k : 2.5 * k;
    rr(ctx, x - w / 2 + bw / 2, y - hh / 2 + bw / 2, w - bw, hh - bw, 13 * k);
    ctx.strokeStyle = border; ctx.lineWidth = bw; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (seat.hero || villain) {
        const tag = seat.hero ? `${seat.name === 'You' ? 'HERO' : seat.name.toUpperCase()} · ${seat.pos}` : `${seat.name === seat.pos ? 'VILLAIN' : seat.name.toUpperCase()} · ${seat.pos}`;
        ctx.font = `700 ${Math.round(16 * k)}px ${f.sans}`;
        const tw = ctx.measureText(tag).width + 22 * k;
        rr(ctx, x - tw / 2, y - hh / 2 + 9 * k, tw, 25 * k, 12.5 * k);
        ctx.fillStyle = seat.hero ? look.hero : look.accent; ctx.fill();
        ctx.fillStyle = '#FFFFFF'; ctx.fillText(tag, x, y - hh / 2 + 22 * k);
    } else {
        ctx.font = `600 ${Math.round(21 * k)}px ${f.sans}`;
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.65)' : '#565B73';
        ctx.fillText(seat.name.length > 12 ? `${seat.name.slice(0, 11)}…` : seat.name, x, y - hh / 2 + 22 * k);
    }
    const main = stack <= 0 ? 'ALL IN' : chips(h, stack);
    const bbs = stack / h.bb;
    const sub = stack <= 0 ? '' : `${bbs >= 100 ? Math.round(bbs) : +bbs.toFixed(1)}bb`;
    ctx.font = `700 ${Math.round(27 * k)}px ${f.sans}`;
    const mw = ctx.measureText(main).width;
    ctx.font = `500 ${Math.round(18 * k)}px ${f.sans}`;
    const sw = sub ? ctx.measureText(sub).width + 7 * k : 0;
    const x0 = x - (mw + sw) / 2;
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(27 * k)}px ${f.sans}`;
    ctx.fillStyle = dark ? '#F3F3FA' : '#11142A';
    ctx.fillText(main, x0, y + 15 * k);
    if (sub) { ctx.font = `500 ${Math.round(18 * k)}px ${f.sans}`; ctx.fillStyle = dark ? 'rgba(255,255,255,0.5)' : '#8E93A8'; ctx.fillText(sub, x0 + mw + 7 * k, y + 16 * k); }
    ctx.textAlign = 'center';
}

function cardBack(ctx: Ctx, x: number, y: number, w: number, h: number, look: ReplayLook) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
    rr(ctx, x - w / 2, y - h / 2, w, h, w * 0.12); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.restore();
    if (backArt) {
        ctx.save();
        rr(ctx, x - w / 2, y - h / 2, w, h, w * 0.12); ctx.clip();
        cover(ctx, backArt, x - w / 2, y - h / 2, w, h);
        ctx.restore();
        return;
    }
    const i = w * 0.09;
    rr(ctx, x - w / 2 + i, y - h / 2 + i, w - i * 2, h - i * 2, w * 0.07);
    ctx.fillStyle = look.cardBack; ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = Math.max(1, w * 0.02);
    const step = w * 0.16;
    for (let d = -h; d < w + h; d += step) {
        ctx.beginPath(); ctx.moveTo(x - w / 2 + d, y - h / 2); ctx.lineTo(x - w / 2 + d + h, y + h / 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - w / 2 + d, y + h / 2); ctx.lineTo(x - w / 2 + d + h, y - h / 2); ctx.stroke();
    }
    ctx.restore();
}

function cardFace(ctx: Ctx, x: number, y: number, w: number, h: number, code: string, look: ReplayLook, f: Fonts) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
    rr(ctx, x - w / 2, y - h / 2, w, h, w * 0.12); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.restore();
    rr(ctx, x - w / 2 + 1, y - h / 2 + 1, w - 2, h - 2, w * 0.12); ctx.strokeStyle = '#D6D8E2'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (code === '??') { ctx.fillStyle = '#8E93A8'; ctx.font = `700 ${Math.round(h * 0.55)}px ${f.sans}`; ctx.fillText('?', x, y + h * 0.03); return; }
    const rank = code[0] === 'T' ? '10' : code[0];
    const suit = code[1];
    const four: Record<string, string> = { s: '#111114', h: '#D63B2E', d: '#1F6FEB', c: '#16924A' };
    const col = look.fourColour ? four[suit] : suit === 'h' || suit === 'd' ? '#D63B2E' : '#111114';
    ctx.fillStyle = col;
    ctx.font = `700 ${Math.round(h * (rank.length > 1 ? 0.36 : 0.42))}px ${f.sans}`;
    ctx.fillText(rank, x, y - h * 0.22);
    ctx.font = `${Math.round(h * 0.4)}px ${f.sans}`;
    ctx.fillText(SUIT_GLYPH[suit] ?? '', x, y + h * 0.22);
}

/** A card turning over: the back narrows to an edge, the face widens from it. */
function flipCard(ctx: Ctx, x: number, y: number, w: number, h: number, code: string, p: number, look: ReplayLook, f: Fonts) {
    if (p >= 1) { cardFace(ctx, x, y, w, h, code, look, f); return; }
    ctx.save();
    ctx.translate(x, y);
    if (p < 0.5) { ctx.scale(Math.max(0.02, 1 - 2 * p), 1); cardBack(ctx, 0, 0, w, h, look); }
    else { const s = 1 + 0.06 * Math.sin(Math.PI * (p - 0.5) * 2); ctx.scale(Math.max(0.02, 2 * p - 1) * s, s); cardFace(ctx, 0, 0, w, h, code, look, f); }
    ctx.restore();
}

const DENOMS: [number, string][] = [[25, '#E25CD6'], [5, '#2854D6'], [1, '#F7C426'], [0.25, '#E84646']];

/** A few columns of chips for an amount, counted in big blinds so every game looks alike. */
function chipStack(ctx: Ctx, x: number, y: number, amount: number, h: ReplayHand, k: number) {
    let left = amount / h.bb * 2; // in "half big blinds"
    const cols: [number, string][] = [];
    for (const [v, col] of DENOMS) { const c = Math.floor(left / v); if (c > 0) { cols.push([Math.min(c, 7), col]); left -= c * v; } }
    if (!cols.length) cols.push([1, DENOMS[3][1]]);
    const cw = 36 * k, gap = 6 * k, th = 5.5 * k, eh = 14 * k;
    const total = cols.length * cw + (cols.length - 1) * gap;
    cols.forEach(([n, col], ci) => {
        const x0 = x - total / 2 + ci * (cw + gap) + cw / 2;
        for (let i = 0; i < n; i++) {
            const yy = y - i * th;
            ctx.beginPath(); ctx.ellipse(x0, yy + th * 0.6, cw / 2, eh / 2, 0, 0, Math.PI * 2); ctx.fillStyle = shade(col, 0.68); ctx.fill();
            ctx.beginPath(); ctx.ellipse(x0, yy, cw / 2, eh / 2, 0, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
            ctx.beginPath(); ctx.ellipse(x0, yy, cw / 2 * 0.6, eh / 2 * 0.6, 0, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.6 * k; ctx.stroke();
        }
    });
}

function shade(hex: string, f: number): string {
    const v = parseInt(hex.replace('#', ''), 16);
    return `rgb(${Math.round(((v >> 16) & 255) * f)},${Math.round(((v >> 8) & 255) * f)},${Math.round((v & 255) * f)})`;
}

/** Chips with the amount under them, centred on (x, y). */
function pile(ctx: Ctx, x: number, y: number, amount: number, h: ReplayHand, f: Fonts, k: number, prefix?: string) {
    chipStack(ctx, x, y - 6 * k, amount, h, k);
    const text = chips(h, amount);
    ctx.font = `700 ${Math.round(22 * k)}px ${f.sans}`;
    const tw = ctx.measureText(text).width;
    ctx.font = `600 ${Math.round(16 * k)}px ${f.sans}`;
    const pw = prefix ? ctx.measureText(prefix).width + 8 * k : 0;
    const w = tw + pw + 24 * k, hh = 34 * k;
    rr(ctx, x - w / 2, y + 14 * k, w, hh, 10 * k);
    ctx.fillStyle = 'rgba(22,14,64,0.88)'; ctx.fill();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    let xx = x - w / 2 + 12 * k;
    if (prefix) { ctx.fillStyle = '#BEB2FF'; ctx.fillText(prefix, xx, y + 14 * k + hh / 2 + 1); xx += pw; }
    ctx.font = `700 ${Math.round(22 * k)}px ${f.sans}`;
    ctx.fillStyle = '#FFFFFF'; ctx.fillText(text, xx, y + 14 * k + hh / 2 + 1);
    ctx.textAlign = 'center';
}

function disc(ctx: Ctx, x: number, y: number, r: number, f: Fonts, k: number) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 8 * k; ctx.shadowOffsetY = 3 * k;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#11142A'; ctx.font = `700 ${Math.round(r * 1.1)}px ${f.sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('D', x, y + 1);
}

function pill(ctx: Ctx, x: number, y: number, side: 'below' | 'right', text: string, kind: Pill['kind'], look: ReplayLook, f: Fonts, k: number, alpha: number, scale: number) {
    const style: Record<Pill['kind'], [string, string]> = {
        fold: ['rgba(44,45,58,0.92)', '#BEC1D2'], check: ['#FFFFFF', '#11142A'], call: [look.call, '#08301A'], bet: [look.accent, '#FFFFFF'],
        allin: [look.allin, '#FFFFFF'], post: ['rgba(10,10,10,0.88)', '#F3F3FA'], hand: ['#FFFFFF', '#11142A'], unknown: ['rgba(10,10,10,0.88)', '#8B8EA8'],
    };
    const [bg, fg] = style[kind];
    ctx.font = `700 ${Math.round(24 * k)}px ${f.sans}`;
    const w = ctx.measureText(text).width + 34 * k, hh = 44 * k;
    const cx = side === 'right' ? x + w / 2 : x;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, y); ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetY = 4 * k;
    rr(ctx, -w / 2, -hh / 2, w, hh, hh / 2); ctx.fillStyle = bg; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 1);
    ctx.restore();
}

// ── Sounds and words ──────────────────────────────────────────────────

/** The replay's sound effects as audio layers (ids `replay-n`), from the app's built-in effects. */
export function replaySounds(doc: ReplayDoc): ReelLayer[] {
    const tl = timelineOf(doc);
    return tl.cues.flatMap((c, i) => {
        const own = doc.sounds?.[c.kind];
        if (own && own.fx === null) return [];
        const fx = soundEffect(own?.fx ?? c.fx);
        if (!fx) return [];
        const until = Math.min(tl.duration, c.t + fx.length);
        if (until <= c.t) return [];
        const volume = Math.round(c.volume * (own ? own.volume : 1) * 100) / 100;
        if (volume <= 0) return [];
        return [{
            id: `replay-${i}`, kind: 'audio' as const, from: Math.round(c.t * 100) / 100, until: Math.round(until * 100) / 100,
            sound: { src: fx.src, name: fx.name, offset: 0, length: fx.length, volume, role: 'fx' as const },
        }];
    });
}

/** "Hand review: 66 in the BB" — the hook a new replay opens with. */
export function replayHook(h: ReplayHand): string {
    const hero = h.seats[heroIndex(h)];
    const cards = hero.cards.filter(Boolean) as CardCode[];
    if (cards.length < 2) return `Hand review: ${hero.pos}`;
    const [a, b] = cards;
    const r = (c: string) => (c[0] === 'T' ? 'T' : c[0]);
    const label = a[0] === b[0] ? `${r(a)}${r(b)}` : `${r(a)}${r(b)}${a[1] === b[1] ? 's' : 'o'}`;
    return `Hand review: ${label} in the ${hero.pos}`;
}

/** The hand, street by street, as short lines for the editor's panel. */
export function describeHand(h: ReplayHand): { street: Street; board: (CardCode | null)[]; lines: string[] }[] {
    const name = (i: number) => (h.seats[i].hero ? 'You' : h.seats[i].name);
    const out: { street: Street; board: (CardCode | null)[]; lines: string[] }[] = [];
    for (const st of ['preflop', 'flop', 'turn', 'river'] as Street[]) {
        const acts = h.actions.filter((a) => a.street === st);
        if (!acts.length && st !== 'preflop' && !h.board[st === 'flop' ? 0 : st === 'turn' ? 3 : 4]) continue;
        const folds = acts.filter((a) => a.move === 'fold' && a.implied).length;
        const lines: string[] = [];
        if (folds) lines.push(`${folds} fold${folds > 1 ? 's' : ''}`);
        for (const a of acts) {
            if (a.implied && a.move === 'fold') continue;
            const you = !!h.seats[a.seat].hero;
            const v = (verb: string) => (you ? verb : `${verb}s`);
            const what = a.move === 'call' ? `${v('call')} ${chips(h, a.add)}` : a.move === 'allin' ? `all in ${chips(h, a.to)}` : a.move === 'bet' ? `${v('bet')} ${chips(h, a.to)}` : a.move === 'raise' ? `${v('raise')} to ${chips(h, a.to)}` : v(a.move);
            lines.push(`${name(a.seat)} ${what}`);
        }
        const board = st === 'preflop' ? [] : st === 'flop' ? h.board.slice(0, 3) : st === 'turn' ? h.board.slice(3, 4) : h.board.slice(4, 5);
        out.push({ street: st, board, lines });
    }
    return out;
}
