// src/lib/reel/equity.ts
//
// Copied from apps/backend/src/app/lib/runout/equity.ts (apps share no code),
// the same file apps/mobile/lib/hand/equity.ts copies; the backend's has the
// multiway runout this needs for a third hand. Keep them in step: the backend
// computes equity for the first read, the editor recomputes it here after the
// user corrects a card or tells us the hand. Only this header and the section
// at the end (the read's equity, in the read's shape) differ from the original.
//
// Exact heads-up hold'em equity by full enumeration of the remaining board.
// Ties count half to each player — the convention every equity overlay uses.
//
// Self-contained on purpose (no runtime imports): the app may want to run it
// in a worker later, and scripts can load it with plain `node` type stripping.
//
// Speed is the reason this is not a straight port of the Python prototype. That
// one scored every 5-of-7 combination and took 152s for the preflop enumeration
// (1,712,304 runouts), far beyond a route's 60s. eval7 below ranks seven cards
// directly from rank counts and per-suit bitmasks, so the same enumeration runs
// in well under a second.

import type { ReadResult } from './types';

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

/** "As", "Td", "9c" … — rank character then suit character. */
export type CardCode = string;

export const ALL_CARDS: CardCode[] = [...RANKS].flatMap((r) => [...SUITS].map((s) => r + s));

const CARD_RE = /^[2-9TJQKA][shdc]$/;

export function isCard(code: string): code is CardCode {
    return CARD_RE.test(code);
}

/** 0..51, rank-major: id = rank * 4 + suit, rank 0 = deuce. */
export function cardId(code: CardCode): number {
    if (!isCard(code)) throw new Error(`Not a card: ${code}`);
    return RANKS.indexOf(code[0]) * 4 + SUITS.indexOf(code[1]);
}

export const HAND_NAMES = [
    'High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight',
    'Flush', 'Full house', 'Four of a kind', 'Straight flush',
] as const;

/** Highest straight in a 13-bit rank mask, as the rank of its top card, or -1.
 *  The wheel (A-2-3-4-5) counts as a five-high straight. */
function straightTop(mask: number): number {
    // Shift every rank up one bit and mirror the ace into bit 0, below the deuce.
    const m = (mask << 1) | ((mask >> 12) & 1);
    for (let top = 12; top >= 3; top--) {
        const window = 0b11111 << (top - 3);
        if ((m & window) === window) return top;
    }
    return -1;
}

/** Top `n` set bits of a rank mask, highest first. */
function topRanks(mask: number, n: number): number[] {
    const out: number[] = [];
    for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
    return out;
}

/** Pack category and up to five tiebreak ranks into one comparable integer. */
function score(category: number, ranks: number[]): number {
    let s = category;
    for (let i = 0; i < 5; i++) s = s * 16 + (ranks[i] ?? 0);
    return s;
}

/**
 * Strength of the best five-card hand inside seven (or five or six) cards.
 * Larger is better; equal means a split pot.
 */
export function eval7(ids: readonly number[]): number {
    const counts = new Array<number>(13).fill(0);
    const suitMask = [0, 0, 0, 0];
    let rankMask = 0;
    for (const id of ids) {
        const r = id >> 2;
        counts[r]++;
        suitMask[id & 3] |= 1 << r;
        rankMask |= 1 << r;
    }

    for (const m of suitMask) {
        if (popcount(m) >= 5) {
            const sf = straightTop(m);
            if (sf >= 0) return score(8, [sf]);
            // Quads or a full house beat a flush, so it cannot return yet — but
            // with seven cards a flush leaves at most two other cards, which
            // cannot form quads or a full house alongside it. Safe to return.
            return score(5, topRanks(m, 5));
        }
    }

    const quads: number[] = [], trips: number[] = [], pairs: number[] = [];
    for (let r = 12; r >= 0; r--) {
        if (counts[r] === 4) quads.push(r);
        else if (counts[r] === 3) trips.push(r);
        else if (counts[r] === 2) pairs.push(r);
    }
    const without = (...rs: number[]) => rs.reduce((m, r) => m & ~(1 << r), rankMask);

    if (quads.length) return score(7, [quads[0], ...topRanks(without(quads[0]), 1)]);
    if (trips.length && (trips.length > 1 || pairs.length)) {
        // A second set of trips plays as the pair when it outranks any pair.
        const pair = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
        return score(6, [trips[0], pair]);
    }
    const st = straightTop(rankMask);
    if (st >= 0) return score(4, [st]);
    if (trips.length) return score(3, [trips[0], ...topRanks(without(trips[0]), 2)]);
    if (pairs.length >= 2) return score(2, [pairs[0], pairs[1], ...topRanks(without(pairs[0], pairs[1]), 1)]);
    if (pairs.length) return score(1, [pairs[0], ...topRanks(without(pairs[0]), 3)]);
    return score(0, topRanks(rankMask, 5));
}

function popcount(m: number): number {
    let c = 0;
    while (m) { m &= m - 1; c++; }
    return c;
}

export function handName(ids: readonly number[]): string {
    return HAND_NAMES[Math.floor(eval7(ids) / 16 ** 5)];
}

export interface StreetEquity {
    /** Percent, 0–100, ties counted half. */
    a: number;
    b: number;
    winsA: number;
    winsB: number;
    ties: number;
    runouts: number;
}

/**
 * Equity of hand A against hand B with `board` (0–5 cards) already dealt,
 * over every possible completion of the board.
 */
export function equity(handA: CardCode[], handB: CardCode[], board: CardCode[]): StreetEquity {
    const a = handA.map(cardId), b = handB.map(cardId), dealt = board.map(cardId);
    const used = new Set([...a, ...b, ...dealt]);
    if (used.size !== a.length + b.length + dealt.length) throw new Error('Duplicate card in hands or board.');
    if (a.length !== 2 || b.length !== 2 || dealt.length > 5) throw new Error('Need two hole cards each and at most five board cards.');

    const deck: number[] = [];
    for (let id = 0; id < 52; id++) if (!used.has(id)) deck.push(id);
    const need = 5 - dealt.length;

    let winsA = 0, winsB = 0, ties = 0;
    const handAll = [...a, ...dealt, 0, 0, 0, 0, 0].slice(0, 7);
    const handBll = [...b, ...dealt, 0, 0, 0, 0, 0].slice(0, 7);
    const base = 2 + dealt.length;
    const pick = new Array<number>(need);

    const settle = () => {
        for (let i = 0; i < need; i++) handAll[base + i] = handBll[base + i] = pick[i];
        const sa = eval7(handAll), sb = eval7(handBll);
        if (sa > sb) winsA++; else if (sb > sa) winsB++; else ties++;
    };
    const walk = (from: number, depth: number) => {
        if (depth === need) { settle(); return; }
        for (let i = from; i <= deck.length - (need - depth); i++) {
            pick[depth] = deck[i];
            walk(i + 1, depth + 1);
        }
    };
    walk(0, 0);

    const runouts = winsA + winsB + ties;
    return {
        a: ((winsA + ties / 2) / runouts) * 100,
        b: ((winsB + ties / 2) / runouts) * 100,
        winsA, winsB, ties, runouts,
    };
}

/**
 * Equity for two or more hands. Heads-up callers can keep using equity(); this
 * exists for multiway pots, which a hand with betting reaches far more often
 * than an all-in clip does. A k-way tie gives each tied hand 1/k of the runout.
 */
export function equityMulti(hands: CardCode[][], board: CardCode[]): { pct: number[]; runouts: number } {
    const hs = hands.map((h) => h.map(cardId));
    const dealt = board.map(cardId);
    const used = new Set([...hs.flat(), ...dealt]);
    if (used.size !== hs.flat().length + dealt.length) throw new Error('Duplicate card in hands or board.');
    if (hs.length < 2 || hs.some((h) => h.length !== 2) || dealt.length > 5) throw new Error('Need at least two hands of two cards and at most five board cards.');

    const deck: number[] = [];
    for (let id = 0; id < 52; id++) if (!used.has(id)) deck.push(id);
    const need = 5 - dealt.length;
    const share = new Array<number>(hs.length).fill(0);
    const sevens = hs.map((h) => [...h, ...dealt, 0, 0, 0, 0, 0].slice(0, 7));
    const base = 2 + dealt.length;
    const pick = new Array<number>(need);
    const scores = new Array<number>(hs.length);
    let runouts = 0;

    const settle = () => {
        let best = -1, winners = 0;
        for (let p = 0; p < hs.length; p++) {
            for (let i = 0; i < need; i++) sevens[p][base + i] = pick[i];
            scores[p] = eval7(sevens[p]);
            if (scores[p] > best) { best = scores[p]; winners = 1; } else if (scores[p] === best) winners++;
        }
        for (let p = 0; p < hs.length; p++) if (scores[p] === best) share[p] += 1 / winners;
        runouts++;
    };
    const walk = (from: number, depth: number) => {
        if (depth === need) { settle(); return; }
        for (let i = from; i <= deck.length - (need - depth); i++) { pick[depth] = deck[i]; walk(i + 1, depth + 1); }
    };
    walk(0, 0);
    return { pct: share.map((s) => (s / runouts) * 100), runouts };
}

/**
 * Whole-number percentages that still add up to 100, for display. Plain
 * rounding can show 67% + 32% (or 50% + 51%) — largest remainder fixes that.
 */
export function displayPercents(e: StreetEquity): [number, number] {
    const fa = Math.floor(e.a), fb = Math.floor(e.b);
    let left = 100 - fa - fb;
    const out: [number, number] = [fa, fb];
    for (const i of (e.a - fa >= e.b - fb ? [0, 1] : [1, 0])) if (left > 0) { out[i]++; left--; }
    return out;
}

export interface Runout {
    streets: { street: 'preflop' | 'flop' | 'turn' | 'river'; board: CardCode[]; equity: StreetEquity; display: [number, number] }[];
    /** 'a', 'b' or 'split' on the full board. */
    winner: 'a' | 'b' | 'split';
    handA: string;
    handB: string;
}

/** Equity at every street plus the result, for a full five-card board. */
export function runout(handA: CardCode[], handB: CardCode[], board: CardCode[]): Runout {
    if (board.length !== 5) throw new Error('runout() needs all five board cards.');
    const cut = { preflop: 0, flop: 3, turn: 4, river: 5 } as const;
    const streets = (Object.keys(cut) as (keyof typeof cut)[]).map((street) => {
        const e = equity(handA, handB, board.slice(0, cut[street]));
        return { street, board: board.slice(0, cut[street]), equity: e, display: displayPercents(e) };
    });
    const a = [...handA, ...board].map(cardId), b = [...handB, ...board].map(cardId);
    const sa = eval7(a), sb = eval7(b);
    return {
        streets,
        winner: sa > sb ? 'a' : sb > sa ? 'b' : 'split',
        handA: handName(a),
        handB: handName(b),
    };
}

/** displayPercents for any number of hands: whole numbers adding up to 100, largest remainder first. */
export function displayPercentsN(pct: number[]): number[] {
    const out = pct.map(Math.floor);
    let left = 100 - out.reduce((s, x) => s + x, 0);
    const order = pct.map((p, i) => i).sort((i, j) => (pct[j] - out[j]) - (pct[i] - out[i]));
    for (const i of order) if (left > 0) { out[i]++; left--; }
    return out;
}

export interface RunoutMulti {
    streets: { street: 'preflop' | 'flop' | 'turn' | 'river'; board: CardCode[]; pct: number[]; display: number[] }[];
    /** Index of every hand that wins on the full board; more than one is a split. */
    winners: number[];
    /** Each hand's best five on the full board, e.g. "Two pair". */
    names: string[];
}

/** runout() for two or more hands — a three-way all-in, say. */
export function runoutMulti(hands: CardCode[][], board: CardCode[]): RunoutMulti {
    if (board.length !== 5) throw new Error('runoutMulti() needs all five board cards.');
    const cut = { preflop: 0, flop: 3, turn: 4, river: 5 } as const;
    const streets = (Object.keys(cut) as (keyof typeof cut)[]).map((street) => {
        const { pct } = equityMulti(hands, board.slice(0, cut[street]));
        return { street, board: board.slice(0, cut[street]), pct, display: displayPercentsN(pct) };
    });
    const sevens = hands.map((h) => [...h, ...board].map(cardId));
    const scores = sevens.map(eval7);
    const best = Math.max(...scores);
    return {
        streets,
        winners: scores.flatMap((s, i) => (s === best ? [i] : [])),
        names: sevens.map(handName),
    };
}

// ── The read's equity ─────────────────────────────────────────────────

/** A card code as the read and the chat may spell it ("as", "10s", "AS") in the canonical "As" form; null when it isn't a card. */
export function canonical(code: string | null | undefined): CardCode | null {
    if (!code) return null;
    const c = code.trim().replace(/^10/, 'T');
    if (c.length !== 2) return null;
    const out = c[0].toUpperCase() + c[1].toLowerCase();
    return isCard(out) ? out : null;
}

/**
 * The read's `equity` from its cards, exactly as runout/read builds it: every
 * street from preflop, whole percentages, the winner and each hand's name.
 * Null until both hands, every further hand and all five board cards are
 * known, or when a card appears twice.
 */
export function equityOf(read: Pick<ReadResult, 'near' | 'far' | 'board' | 'others'>): ReadResult['equity'] {
    const hands = [read.near, read.far, ...read.others.map((o) => o.cards)].map((h) => h.map(canonical));
    const board = read.board.slice(0, 5).map(canonical);
    const known = (cs: (CardCode | null)[]): cs is CardCode[] => cs.every((c) => c !== null);
    if (!hands.every((h) => h.length === 2 && known(h)) || board.length !== 5 || !known(board)) return null;
    const all = [...hands.flat(), ...board];
    if (new Set(all).size !== all.length) return null;
    const r = runoutMulti(hands as CardCode[][], board);
    const who = (i: number) => (i === 0 ? 'near' : i === 1 ? 'far' : 'other') as 'near' | 'far' | 'other';
    return {
        streets: r.streets.map((s) => ({ street: s.street, near: s.display[0], far: s.display[1], others: s.display.slice(2) })),
        winner: r.winners.length > 1 ? 'split' : who(r.winners[0]),
        nearHand: r.names[0],
        farHand: r.names[1],
    };
}
