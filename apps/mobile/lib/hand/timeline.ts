// lib/hand/timeline.ts
//
// Turns a draft into what the reel shows over time: a list of overlay states,
// each valid from t0 to t1 seconds into the clip. A new state starts whenever
// a street turns face up, an action is taken, or the hand is decided. The
// editor's preview and the export both draw from this list, so what you scrub
// is what gets rendered.
//
// Betting comes from hand.ts (playHand / settle). A clip that starts on the
// flop with no preflop action entered still needs the pot that was already in
// the middle; it is modelled as equal preflop posts, which also takes those
// chips off the stacks, as calling preflop did.

import { formatBB, formatChips, playHand, settle, type Action, type HandSetup, type Snapshot, type Street } from '@/lib/hand/hand';
import { displayPercents, handEquity, strength, type CardCode } from '@/lib/hand/cards';
import { cardId, handName } from '@/lib/hand/equity';
import type { HandDraft, StampKind } from '@/lib/hand/store';

export const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];
export const BOARD_AT: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/** Seconds the result (and stamp) waits after the last thing that happened. */
const RESULT_DELAY = 1.2;

export const STAMP_LABEL: Record<StampKind, string> = {
    'none': 'None',
    'win': 'WIN',
    'eliminated': 'ELIMINATED',
    'win-eliminated': 'WIN + ELIMINATED',
    'doubled': 'DOUBLED UP',
    'bad-beat': 'BAD BEAT',
    'cooler': 'COOLER',
};

export function clock(t: number): string {
    const s = Math.max(0, Math.round(t));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "0:04.5" — for placing an action to the half second. */
export function clockTenths(t: number): string {
    const tenths = Math.max(0, Math.round(t * 10));
    const s = Math.floor(tenths / 10);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${tenths % 10}`;
}

/**
 * Chips each player put in before the clip starts, when the clip starts on the
 * flop and only the pot is known. Entered stacks are then what each player had
 * behind on the flop (Figma's "leaves 7.5M behind"), so the share is added back
 * to make the start-of-hand stack that hand.ts replays from.
 */
export function flopShare(d: HandDraft): number {
    if (!d.clipStartsOnFlop || !d.flopPot || d.actions.some((a) => a.street === 'preflop')) return 0;
    return d.flopPot / d.players.length;
}

export function setupOf(d: HandDraft): HandSetup {
    const share = flopShare(d);
    return {
        seats: d.players.map((p) => ({ name: p.name, stack: (p.stack ?? 0) + (p.stack ? share : 0) })),
        bigBlind: d.blinds.bigBlind || 1,
        ante: share ? undefined : d.blinds.ante ?? undefined,
    };
}

/** True when stacks are known well enough to replay betting. */
export function hasStacks(d: HandDraft): boolean {
    return d.players.every((p) => (p.stack ?? 0) > 0);
}

/** The user's actions, with the flop pot as preflop posts when it stands in for them. */
export function effectiveActions(d: HandDraft): Action[] {
    const share = flopShare(d);
    if (!share) return d.actions;
    const posts: Action[] = d.players.map((_, seat) => ({ street: 'preflop', seat, type: 'post', to: share, t: 0 }));
    return [...posts, ...d.actions];
}

/** The street on the table at `t`. */
export function streetAt(d: HandDraft, t: number): Street {
    const { flop, turn, river } = d.reveals;
    if (river !== null && t >= river) return 'river';
    if (turn !== null && t >= turn) return 'turn';
    if (flop !== null && t >= flop) return 'flop';
    // No reveal times (read failed or manual): a clip that starts on the flop shows it from 0.
    if (flop === null && d.clipStartsOnFlop) return 'flop';
    return 'preflop';
}

export interface OverlayRow {
    seat: number;
    name: string;
    me: boolean;
    cards: (CardCode | null)[];
    /** Face down: mucked / never shown. */
    hidden: boolean;
    stack: string | null;
    chip: string | null;
    chipTone: 'neutral' | 'accent' | 'win' | 'warn' | 'muted';
    equity: number | null;
    folded: boolean;
}

export interface OverlayState {
    t0: number;
    t1: number;
    street: Street;
    board: (CardCode | null)[];
    boardShown: number;
    pot: number | null;
    rows: OverlayRow[];
    stamp: string | null;
    final: boolean;
}

function chipTone(label: string): OverlayRow['chipTone'] {
    if (!label) return 'neutral';
    if (label === 'Fold' || label === 'Check') return 'muted';
    if (label.startsWith('+')) return 'win';
    if (label === 'All-in') return 'accent';
    if (label === 'Eliminated' || label.startsWith('−')) return 'warn';
    return 'neutral';
}

export function equityFor(d: HandDraft, boardShown: number, folded: boolean[]): (number | null)[] {
    const live = d.players.map((p, i) => ({ p, i })).filter(({ p, i }) => !folded[i] && !p.unknown && p.cards.every(Boolean));
    const board = d.board.slice(0, boardShown);
    if (live.length < 2 || board.some((c) => !c)) return d.players.map(() => null);
    const pct = handEquity(live.map(({ p }) => p.cards as CardCode[]), board as CardCode[]);
    if (!pct) return d.players.map(() => null);
    const shown = displayPercents(pct);
    const out: (number | null)[] = d.players.map(() => null);
    live.forEach(({ i }, k) => { out[i] = shown[k]; });
    return out;
}

/** Times at which the overlay changes, ascending and unique. */
function changeTimes(d: HandDraft, actions: Action[], end: number): number[] {
    const ts = [0, d.reveals.flop, d.reveals.turn, d.reveals.river, ...actions.map((a) => a.t ?? 0), end]
        .filter((t): t is number => t !== null && t >= 0 && t <= d.clip.duration)
        .map((t) => Math.round(t * 100) / 100);
    return [...new Set(ts)].sort((a, b) => a - b);
}

/** When the hand is decided: after the river and the last action. */
export function resultTime(d: HandDraft): number | null {
    if (d.board.some((c) => !c)) return null;
    const last = Math.max(d.reveals.river ?? 0, ...d.actions.map((a) => a.t ?? 0));
    const t = last + RESULT_DELAY;
    return t < d.clip.duration ? t : null;
}

export function buildStates(d: HandDraft): OverlayState[] {
    const actions = effectiveActions(d);
    const betting = hasStacks(d) && (actions.length > 0 || d.kind === 'betting');
    const setup = setupOf(d);
    const { snapshots } = betting ? playHand(setup, actions) : { snapshots: [] as Snapshot[] };
    const end = resultTime(d);
    const times = changeTimes(d, actions, end ?? d.clip.duration);

    // Final labels and stamp, when every hand still in is known.
    let finalLabels: string[] | null = null;
    let finalStacks: number[] | null = null;
    if (end !== null) {
        const last = snapshots[snapshots.length - 1];
        const folded = last?.folded ?? d.players.map(() => false);
        const strengths = d.players.map((p, i) => (folded[i] || p.unknown ? -1 : strength(p.cards, d.board)));
        if (betting && strengths.every((s, i) => s >= 0 || folded[i] || d.players[i].unknown)) {
            const res = settle(setup, actions, strengths);
            finalLabels = res.labels;
            finalStacks = res.finalStacks;
        }
    }

    return times.map((t0, k) => {
        const t1 = times[k + 1] ?? d.clip.duration + 1;
        const street = streetAt(d, t0);
        const boardShown = BOARD_AT[street];
        const final = end !== null && t0 >= end - 0.001;
        // Last action taken by t0 (actions are in played order, times ascending).
        let applied = -1;
        actions.forEach((a, i) => { if ((a.t ?? 0) <= t0 + 0.001) applied = i; });
        const snap = betting ? snapshots[applied + 1] : null;
        const folded = snap?.folded ?? d.players.map(() => false);
        const streetMoved = !!snap && STREETS.indexOf(street) > STREETS.indexOf(snap.street);
        const equity = equityFor(d, boardShown, folded);
        const rows: OverlayRow[] = d.players.map((p, seat) => {
            // A new street clears last street's "Bet 7M" / "Call"; all-in and fold stay.
            const carried = snap?.labels[seat] ?? '';
            const label = final && finalLabels ? finalLabels[seat]
                : streetMoved && carried !== 'All-in' && carried !== 'Fold' ? '' : carried;
            const stack = final && finalStacks ? finalStacks[seat] : snap ? snap.stacks[seat] : p.stack;
            return {
                seat,
                name: p.me ? 'You' : p.name,
                me: p.me,
                cards: p.cards,
                hidden: p.unknown,
                // No blinds entered (setup falls back to 1): chips only, not "30000 BB".
                stack: stack !== null && stack > 0 ? (d.blinds.bigBlind ? `${formatChips(stack)} · ${formatBB(stack, setup.bigBlind)}` : formatChips(stack)) : null,
                chip: label || null,
                chipTone: chipTone(label),
                equity: equity[seat],
                folded: folded[seat],
            };
        });
        // Opponents first, you last — the order on Figma's overlay.
        rows.sort((a, b) => Number(a.me) - Number(b.me));
        return {
            t0, t1, street, board: d.board, boardShown,
            pot: snap ? snap.pot : null,
            rows,
            stamp: final && d.stamp !== 'none' ? STAMP_LABEL[d.stamp] : null,
            final,
        };
    });
}

export function stateAt(states: OverlayState[], t: number): OverlayState | null {
    return states.find((s) => t >= s.t0 && t < s.t1) ?? states[states.length - 1] ?? null;
}

const VERB: Record<Action['type'], string> = { post: 'post', check: 'check', bet: 'bet', call: 'call', raise: 'raise', allin: 'all-in', fold: 'fold' };

/** "Flop bet 7M, call · Turn check, check · River all-in, call" */
export function actionSummary(d: HandDraft): string {
    const parts: string[] = [];
    for (const street of STREETS) {
        const acts = d.actions.filter((a) => a.street === street && a.type !== 'post');
        if (!acts.length) continue;
        const words = acts.map((a) => (a.type === 'bet' || a.type === 'raise') && a.to ? `${VERB[a.type]} ${formatChips(a.to)}` : VERB[a.type]);
        parts.push(`${street[0].toUpperCase()}${street.slice(1)} ${words.join(', ')}`);
    }
    return parts.join(' · ');
}

const RANK_WORD: Record<string, [string, string]> = {
    A: ['ace', 'aces'], K: ['king', 'kings'], Q: ['queen', 'queens'], J: ['jack', 'jacks'], T: ['ten', 'tens'],
    '9': ['nine', 'nines'], '8': ['eight', 'eights'], '7': ['seven', 'sevens'], '6': ['six', 'sixes'],
    '5': ['five', 'fives'], '4': ['four', 'fours'], '3': ['three', 'threes'], '2': ['deuce', 'deuces'],
};

function handWord(cards: (CardCode | null)[]): string | null {
    if (!cards[0] || !cards[1]) return null;
    const [a, b] = [cards[0][0], cards[1][0]];
    if (a === b) return `pocket ${RANK_WORD[a][1]}`;
    const suited = cards[0][1] === cards[1][1];
    const order = '23456789TJQKA';
    const [hi, lo] = order.indexOf(a) > order.indexOf(b) ? [a, b] : [b, a];
    return `${hi === 'T' ? '10' : hi}${lo === 'T' ? '10' : lo}${suited ? ' suited' : ''}`;
}

const MADE: Record<string, string> = {
    'Two pair': 'Two pair', 'Three of a kind': 'Trips', 'Straight': 'A straight',
    'Flush': 'A flush', 'Full house': 'A full house', 'Four of a kind': 'Quads', 'Straight flush': 'A straight flush',
};

/**
 * Hook lines written from the hand itself: the equity swing, the made hand,
 * what it was up against. Ordered most dramatic first.
 */
export function hookSuggestions(d: HandDraft, states: OverlayState[], madeHand?: string | null): string[] {
    const me = d.players.find((p) => p.me);
    const opp = d.players.find((p) => !p.me && !p.unknown);
    const out: string[] = [];
    const mine = states.map((s) => s.rows.find((r) => r.me)?.equity).filter((x): x is number => x != null);
    const start = mine[0], low = mine.length ? Math.min(...mine) : null, endEq = mine[mine.length - 1];
    const vs = opp ? handWord(opp.cards) : null;
    // One pair is no story, and "A pair vs A9" reads as aces.
    if (madeHand && MADE[madeHand] && vs) out.push(`${MADE[madeHand]} vs ${vs}`);
    if (start != null && start < 35 && endEq === 100) out.push(`${start}% … and then the ${d.reveals.river !== null ? 'river' : 'turn'}`);
    if (start != null && start <= 25 && endEq === 100) out.push('Dominated… until the flop');
    if (low != null && low < 20 && endEq === 100) out.push(`Down to ${low}% and still won it`);
    if (start != null && start >= 75 && endEq === 0) out.push(`${start}% to win. You know how this ends`);
    if (me && vs) out.push(`${handWord(me.cards) ?? 'My hand'} vs ${vs}`);
    out.push('Would you have called?');
    return [...new Set(out)].slice(0, 5);
}

/** "Three of a kind" for my hand on the full board, or null. */
export function madeHand(d: HandDraft): string | null {
    const me = d.players.find((p) => p.me);
    const cards = [...(me?.cards ?? []), ...d.board];
    if (!me || cards.length !== 7 || cards.some((c) => !c)) return null;
    return handName((cards as CardCode[]).map(cardId));
}

/** "95.3M", "7,000,000", "450k" → chips; null when it isn't a number. */
export function parseChips(input: string): number | null {
    const m = input.trim().toLowerCase().replace(/[,\s]/g, '').match(/^(\d+(?:\.\d+)?)([km]?)$/);
    if (!m) return null;
    const n = parseFloat(m[1]) * (m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1);
    return n > 0 ? Math.round(n) : null;
}
