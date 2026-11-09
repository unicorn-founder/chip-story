// lib/hand/cards.ts
//
// Card display helpers and the equity the reel shows. equity.ts enumerates
// every runout exactly; from the flop on that is a few thousand boards and
// instant, but preflop heads-up is 1.7M runouts — under a second in Node, many
// seconds on Hermes, and it would block the UI every time a card is corrected.
// Preflop therefore samples a fixed-seed set of boards: stable between renders
// and within ±0.5% of the exact figure, which the overlay rounds anyway.

import { ALL_CARDS, cardId, equityMulti, eval7, isCard, RANKS, SUITS, type CardCode } from '@/lib/hand/equity';
import { t } from '@/lib/i18n';

export type { CardCode };
export { ALL_CARDS, isCard };

/** Picker order: one row per suit, ace high first. */
export const PICKER_SUITS = ['s', 'h', 'd', 'c'] as const;
export const PICKER_RANKS = [...RANKS].reverse();

export function rankLabel(code: CardCode): string {
    return code[0] === 'T' ? '10' : code[0];
}

export function suitSymbol(code: CardCode): string {
    return { s: '♠', h: '♥', d: '♦', c: '♣' }[code[1] as 's' | 'h' | 'd' | 'c'];
}

export function isRed(code: CardCode): boolean {
    return code[1] === 'h' || code[1] === 'd';
}

/** Suits and face cards by name, in the app's language; 2–9 are said as digits. */
export const SUIT_NAMES: Record<string, string> = t.reel.cards.suits;
const RANK_NAMES: Record<string, string> = t.reel.cards.ranks;

/** "queen of hearts", "Herz Dame", for accessibility labels. */
export function cardName(code: CardCode): string {
    return t.reel.cards.name(RANK_NAMES[code[0]] ?? code[0], SUIT_NAMES[code[1]]);
}

const SAMPLES = 24_000;
const cache = new Map<string, number[]>();

/** Deterministic PRNG (mulberry32) so a sampled equity never flickers. */
function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function sampled(hands: CardCode[][], board: CardCode[]): number[] {
    const hs = hands.map((h) => h.map(cardId));
    const dealt = board.map(cardId);
    const used = new Set([...hs.flat(), ...dealt]);
    const deck: number[] = [];
    for (let id = 0; id < 52; id++) if (!used.has(id)) deck.push(id);
    const need = 5 - dealt.length;
    const share = new Array<number>(hs.length).fill(0);
    const sevens = hs.map((h) => [...h, ...dealt, 0, 0, 0, 0, 0].slice(0, 7));
    const base = 2 + dealt.length;
    const rand = rng(hs.flat().reduce((s, x) => s * 53 + x + 1, 7) & 0x7fffffff);
    const scores = new Array<number>(hs.length);
    for (let n = 0; n < SAMPLES; n++) {
        // Partial Fisher–Yates: the first `need` slots become the runout.
        for (let i = 0; i < need; i++) {
            const j = i + Math.floor(rand() * (deck.length - i));
            const tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
            for (const s of sevens) s[base + i] = deck[i];
        }
        let best = -1, winners = 0;
        for (let p = 0; p < hs.length; p++) {
            scores[p] = eval7(sevens[p]);
            if (scores[p] > best) { best = scores[p]; winners = 1; } else if (scores[p] === best) winners++;
        }
        for (let p = 0; p < hs.length; p++) if (scores[p] === best) share[p] += 1 / winners;
    }
    return share.map((s) => (s / SAMPLES) * 100);
}

/**
 * Equity in percent for each hand with `board` (0–5 cards) dealt. Exact from
 * the flop on, sampled preflop. Null when fewer than two hands or a duplicate.
 */
export function handEquity(hands: CardCode[][], board: CardCode[]): number[] | null {
    if (hands.length < 2) return null;
    const all = [...hands.flat(), ...board];
    if (new Set(all).size !== all.length) return null;
    const key = hands.map((h) => h.join('')).join('|') + '/' + board.join('');
    const hit = cache.get(key);
    if (hit) return hit;
    const pct = board.length < 3 ? sampled(hands, board) : equityMulti(hands, board).pct;
    if (cache.size > 400) cache.clear();
    cache.set(key, pct);
    return pct;
}

/** Whole percentages that add up to 100 (largest remainder). */
export function displayPercents(pct: number[]): number[] {
    const floors = pct.map(Math.floor);
    let left = 100 - floors.reduce((a, b) => a + b, 0);
    const order = pct.map((p, i) => [p - Math.floor(p), i] as const).sort((a, b) => b[0] - a[0]);
    for (const [, i] of order) if (left > 0) { floors[i]++; left--; }
    return floors;
}

/** Hand strength on a full board, for settle(); -1 for an unknown hand. */
export function strength(hand: (CardCode | null)[], board: (CardCode | null)[]): number {
    const cards = [...hand, ...board];
    if (cards.some((c) => !c) || board.length !== 5) return -1;
    return eval7((cards as CardCode[]).map(cardId));
}

export { RANKS, SUITS };
