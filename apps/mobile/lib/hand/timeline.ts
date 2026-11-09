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
import { seatName, type HandDraft, type StampKind } from '@/lib/hand/store';
import { PHRASES, handWord, madeWord, reelLang, type ReelLang } from '@/lib/hand/words';
import { lang } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';

export const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];
export const BOARD_AT: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/** Seconds the result (and stamp) waits after the last thing that happened. */
const RESULT_DELAY = 1.2;

/** The stamp's words, in the app's language (lib/i18n/poker.ts); 'none' is the editor's label for no stamp. */
export const STAMP_LABEL: Record<StampKind, string> = poker.stamps;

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

/**
 * The chips that stand in for a stack nobody entered: deeper than anyone at
 * the table, so that player covers every bet and is never all in or
 * eliminated. Only your own stack is needed to replay the betting; an
 * opponent's is often unknown. Never shown (see `stack` in buildStates).
 */
function coverStack(d: HandDraft): number {
    return Math.max(d.blinds.bigBlind ?? 0, ...d.players.map((p) => p.stack ?? 0), 1) * 1000;
}

export function setupOf(d: HandDraft): HandSetup {
    const share = flopShare(d);
    const cover = coverStack(d);
    return {
        seats: d.players.map((p) => ({ name: p.name, stack: p.stack ? p.stack + share : cover })),
        bigBlind: d.blinds.bigBlind || 1,
        ante: share ? undefined : d.blinds.ante ?? undefined,
    };
}

/** True when stacks are known well enough to replay betting: one is enough,
 *  and the rest cover it. */
export function hasStacks(d: HandDraft): boolean {
    return d.players.some((p) => (p.stack ?? 0) > 0);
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
    /** As the reel shows it (lib/hand/store seatName): never compared. */
    name: string;
    me: boolean;
    cards: (CardCode | null)[];
    /** Face down: mucked / never shown. */
    hidden: boolean;
    stack: string | null;
    /** The seat's label from hand.ts, still English ("Fold", "Bet 7M"): the overlay shows it through lib/i18n/poker actionLabel. */
    chip: string | null;
    chipTone: 'neutral' | 'accent' | 'win' | 'warn' | 'muted';
    equity: number | null;
    /** While the equity animates to a new value: the value it comes from and how far along it is, 0..1, eased. */
    change?: { from: number; p: number };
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
    // Stacks alone, with no betting entered, only show once every one is known:
    // your stack from Live is no reason for a pot of 0 on the reel.
    const betting = hasStacks(d) && (actions.length > 0 || (d.kind === 'betting' && d.players.every((p) => (p.stack ?? 0) > 0)));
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
            // A stack nobody entered replays as a cover stack, which is not a number to show.
            const stack = !p.stack ? null : final && finalStacks ? finalStacks[seat] : snap ? snap.stacks[seat] : p.stack;
            return {
                seat,
                name: seatName(p),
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
    return states[stateIndex(states, t)] ?? null;
}

function stateIndex(states: OverlayState[], t: number): number {
    const i = states.findIndex((s) => t >= s.t0 && t < s.t1);
    return i >= 0 ? i : states.length - 1;
}

// ── Animated equities ────────────────────────────────────────────────
//
// An equity doesn't just jump to its new value: it animates there over
// EQUITY_ANIM seconds — from the last street's number when a card lands, from
// 0 when the overlay first shows. How it animates (count, roll, pop, fade) is
// the creator's choice (lib/hand/motion.ts); this only says, as a pure function
// of time, which value it comes from and how far along it is, so the preview
// and the export (which draws it in EQUITY_STEPS captures) show the same thing.

/** How long an equity takes to animate to its new value, seconds. */
export const EQUITY_ANIM = 0.6;
/** Captures the export draws an animation in. */
export const EQUITY_STEPS = 8;

const easeOut = (p: number) => 1 - (1 - p) ** 3;

/**
 * The overlay state at `t`, with each equity that is animating carrying where
 * it comes from and how far along it is. `appearAt`: when the overlay showing
 * them appears; numbers animate up from 0 then if it appears after they were set.
 */
export function animatedState(states: OverlayState[], t: number, appearAt = 0): OverlayState | null {
    const i = stateIndex(states, t);
    const s = states[i];
    if (!s) return null;
    const appeared = appearAt > s.t0 + 0.001;
    const start = appeared ? appearAt : s.t0;
    const p = (t - start) / EQUITY_ANIM;
    if (p >= 1 || p < 0) return s;
    const prev = appeared ? null : states[i - 1] ?? null;
    let moved = false;
    const rows = s.rows.map((r) => {
        if (r.equity === null) return r;
        const from = prev?.rows.find((x) => x.seat === r.seat)?.equity ?? 0;
        if (from === r.equity) return r;
        moved = true;
        return { ...r, change: { from, p: easeOut(p) } };
    });
    return moved ? { ...s, rows } : s;
}

/** When the equity numbers change: the start of each state whose numbers differ from the last. */
export function equityChanges(states: OverlayState[]): number[] {
    const eq = (s: OverlayState | undefined) => s?.rows.map((r) => r.equity).join() ?? '';
    return states.filter((s, i) => s.rows.some((r) => r.equity !== null) && eq(s) !== eq(states[i - 1])).map((s) => s.t0);
}

/**
 * Where the export cuts while equities animate: EQUITY_STEPS moments after each
 * change of the numbers while a runout overlay shows (`spans`), and after each
 * moment one appears.
 */
export function countCuts(states: OverlayState[], spans: { from: number; to: number }[]): number[] {
    const starts = [
        ...equityChanges(states).filter((t) => spans.some((sp) => t >= sp.from && t < sp.to)),
        ...spans.map((sp) => sp.from).filter((a) => a > 0.05),
    ];
    return starts.flatMap((a) => Array.from({ length: EQUITY_STEPS }, (_, k) => a + ((k + 1) * EQUITY_ANIM) / EQUITY_STEPS));
}

/** German writes the action words as nouns, capitalised; the others in lower case after the street. */
const word = (w: string) => (lang === 'de' ? w : w.toLowerCase());
/** The action words a summary uses; posts are left out of it. */
const VERB: Record<Action['type'], string> = {
    post: '', get check() { return word(poker.check); }, get bet() { return word(poker.bet); }, get call() { return word(poker.call); },
    get raise() { return word(poker.raiseTo); }, get allin() { return word(poker.allIn); }, get fold() { return word(poker.fold); },
};

/** "Flop bet 7M, call · Turn check, check · River all-in, call", in the app's language. */
export function actionSummary(d: HandDraft): string {
    const parts: string[] = [];
    for (const street of STREETS) {
        const acts = d.actions.filter((a) => a.street === street && a.type !== 'post');
        if (!acts.length) continue;
        const words = acts.map((a) => (a.type === 'bet' || a.type === 'raise') && a.to ? `${VERB[a.type]} ${formatChips(a.to)}` : VERB[a.type]);
        parts.push(`${poker[street]} ${words.join(', ')}`);
    }
    return parts.join(' · ');
}

/**
 * Hook lines written from the hand itself: the equity swing, the made hand,
 * what it was up against. Ordered most dramatic first, in the reel's language.
 */
export function hookSuggestions(d: HandDraft, states: OverlayState[], madeHand?: string | null, lang: ReelLang = reelLang()): string[] {
    const w = PHRASES[lang];
    const me = d.players.find((p) => p.me);
    const out: string[] = [];
    const mine = states.map((s) => s.rows.find((r) => r.me)?.equity).filter((x): x is number => x != null);
    const start = mine[0], low = mine.length ? Math.min(...mine) : null, endEq = mine[mine.length - 1];
    // Every shown hand against mine: "QJ vs pocket tens vs pocket eights" in a
    // three-way pot. Only when all are known, so a hook never leaves one out.
    const opps = d.players.filter((p) => !p.me && !p.unknown).map((p) => handWord(p.cards, lang));
    const vs = opps.length && opps.every(Boolean) ? (opps as string[]).reduce((a, b) => w.vs(a, b)) : null;
    const made = madeWord(madeHand, lang);
    // One pair is no story, and "A pair vs A9" reads as aces.
    if (made && vs) out.push(w.vs(made, vs));
    if (start != null && start < 35 && endEq === 100) out.push(w.thenThe(start, swingStreet(states)));
    if (start != null && start <= 25 && endEq === 100) out.push(w.dominated);
    if (low != null && low < 20 && endEq === 100) out.push(w.downTo(low));
    if (start != null && start >= 75 && endEq === 0) out.push(w.knowHow(start));
    if (me && vs) {
        const hand = handWord(me.cards, lang);
        if (hand) out.push(w.vs(hand[0].toUpperCase() + hand.slice(1), vs));
    }
    out.push(w.called);
    return [...new Set(out)].slice(0, 5);
}

/** The street on which my equity rose the most: the one a comeback hook names. */
function swingStreet(states: OverlayState[]): 'flop' | 'turn' | 'river' {
    const eq = STREETS.map((st) => states.find((s) => s.street === st)?.rows.find((r) => r.me)?.equity ?? null);
    let best: 'flop' | 'turn' | 'river' = 'river';
    let gain = -Infinity;
    (['flop', 'turn', 'river'] as const).forEach((st, i) => {
        const before = eq[i], after = eq[i + 1];
        if (before != null && after != null && after - before > gain) { gain = after - before; best = st; }
    });
    return best;
}

/** "Three of a kind" for my hand on the full board, or null. */
export function madeHand(d: HandDraft): string | null {
    const me = d.players.find((p) => p.me);
    const cards = [...(me?.cards ?? []), ...d.board];
    if (!me || cards.length !== 7 || cards.some((c) => !c)) return null;
    return handName((cards as CardCode[]).map(cardId));
}

/**
 * "95.3M", "7,000,000", "450k" → chips; null when it isn't a number. Reads
 * what hand.ts formatChips writes in every language too ("95,3M", "7.000",
 * "7 000"), whichever separators the user types: one kind of separator more
 * than once, or once before exactly three digits and no k or M, groups
 * thousands; otherwise the last separator is the decimal point.
 */
export function parseChips(input: string): number | null {
    const m = input.trim().toLowerCase().replace(/[\s'’]/g, '').match(/^(\d[\d.,]*)([km]?)$/);
    if (!m) return null;
    const [, digits, unit] = m;
    const seps = digits.replace(/\d/g, '');
    const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
    const tail = digits.slice(last + 1);
    const grouped = !seps || (new Set(seps).size === 1 && (seps.length > 1 || (tail.length === 3 && !unit)));
    const plain = grouped ? digits.replace(/[.,]/g, '') : `${digits.slice(0, last).replace(/[.,]/g, '')}.${tail}`;
    const n = parseFloat(plain) * (unit === 'm' ? 1e6 : unit === 'k' ? 1e3 : 1);
    return n > 0 && Number.isFinite(n) ? Math.round(n) : null;
}
