// lib/hand/hand.ts
//
// Copied from apps/backend/src/app/lib/runout/hand.ts (apps share no code).
// Keep the two in step. Only this header, the numbers (written in the app's
// language: 12.000 in German) and playHand's errors (shown on the betting
// screen, in the app's language) differ from the original. The labels stay
// English: they are data the timeline compares, and lib/i18n/poker.ts
// actionLabel puts them into the app's language where they are shown.
//
// The betting side of a hand reel: replays the actions of one hand and gives
// the pot, every stack, what each player faces, and the label the overlay shows
// next to each player ("Bet 7M", "7M to call", "Check", "All-in", "Eliminated",
// "+32M") at every moment.
//
// Betting cannot be read reliably from a phone video — chips get pushed in one
// motion and sizes are spoken — so the app collects actions on the confirm
// screen and this file turns them into state. It is pure, and depends on
// nothing but lib/i18n for its words, for the same reason as equity.ts: the
// app recomputes as the user edits.
//
// Amounts are chips. For bets, raises and blinds, `to` is the player's TOTAL
// contribution on that street after the action — how dealers and overlays say
// it ("raise to 7M"), and it makes a re-raise unambiguous.

import { formatNumber, t } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export type ActionType = 'post' | 'check' | 'bet' | 'call' | 'raise' | 'allin' | 'fold';

export interface Seat {
    name: string;
    /** Stack at the start of the hand, before blinds and antes. */
    stack: number;
}

export interface Action {
    street: Street;
    seat: number;
    type: ActionType;
    /** post / bet / raise: total put in on this street after the action. */
    to?: number;
    /** Seconds into the clip, when the overlay should switch to this state. */
    t?: number;
}

export interface HandSetup {
    seats: Seat[];
    bigBlind: number;
    /** Per player, posted before the preflop action. */
    ante?: number;
}

export interface Snapshot {
    /** Index of the action that produced this state; -1 for the starting state. */
    index: number;
    street: Street;
    t?: number;
    pot: number;
    stacks: number[];
    /** Chips each player has in front of them on this street. */
    streetIn: number[];
    toCall: number[];
    folded: boolean[];
    allIn: boolean[];
    labels: string[];
}

export interface HandResult {
    /** Chips won minus chips put in, per seat. */
    net: number[];
    finalStacks: number[];
    /** Overlay labels for the end of the hand: "+32M", "Eliminated", "−7M". */
    labels: string[];
}

/**
 * "95.3M", "450k", "7,000" in the app's language ("95,3M", "7.000" in German).
 * lib/hand/timeline parseChips reads every one of them back.
 */
export function formatChips(n: number): string {
    const a = Math.abs(n);
    const trim = (x: number) => formatNumber(Math.round(x * 10) / 10, { maximumFractionDigits: 1 });
    if (a >= 1e6) return trim(n / 1e6) + 'M';
    if (a >= 1e4) return trim(n / 1e3) + 'k';
    return formatNumber(Math.round(n));
}

export function formatBB(n: number, bigBlind: number): string {
    return formatNumber(Math.round((n / bigBlind) * 10) / 10, { maximumFractionDigits: 1 }) + ' BB';
}

/** Replay the actions; one snapshot per action plus the starting state. */
export function playHand(setup: HandSetup, actions: Action[]): { snapshots: Snapshot[]; errors: string[] } {
    const n = setup.seats.length;
    const errors: string[] = [];
    const stacks = setup.seats.map((s) => s.stack);
    const streetIn = new Array<number>(n).fill(0);
    const folded = new Array<boolean>(n).fill(false);
    const labels = new Array<string>(n).fill('');
    let pot = 0;
    let street: Street = 'preflop';

    if (setup.ante) {
        for (let i = 0; i < n; i++) { const a = Math.min(setup.ante, stacks[i]); stacks[i] -= a; pot += a; }
    }

    const put = (seat: number, amount: number) => {
        const a = Math.max(0, Math.min(amount, stacks[seat]));
        stacks[seat] -= a; streetIn[seat] += a; pot += a;
        return a;
    };
    const facing = () => Math.max(...streetIn);
    const snap = (index: number, t?: number): Snapshot => {
        const max = facing();
        const toCall = streetIn.map((v, i) => (folded[i] || stacks[i] === 0 ? 0 : Math.min(max - v, stacks[i])));
        const actor = actions[index]?.seat;
        const shown = labels.map((l, i) => {
            if (folded[i]) return 'Fold';
            if (stacks[i] === 0) return 'All-in';
            if (toCall[i] > 0 && i !== actor) return `${formatChips(toCall[i])} to call`;
            return l;
        });
        return {
            index, street, t, pot,
            stacks: [...stacks], streetIn: [...streetIn], toCall,
            folded: [...folded], allIn: stacks.map((s, i) => s === 0 && !folded[i]),
            labels: shown,
        };
    };

    const snapshots: Snapshot[] = [snap(-1, 0)];
    actions.forEach((a, index) => {
        const w = t.reel.betting;
        const tag = w.action(index + 1, poker[a.street], a.seat + 1);
        const problem = (text: string) => errors.push(w.problem(tag, text));
        if (a.seat < 0 || a.seat >= n) { problem(w.noSeat); return; }
        if (a.street !== street) {
            // New street: chips in front of players go into the pot (already
            // counted) and everyone's street contribution starts again.
            street = a.street;
            streetIn.fill(0);
            labels.fill('');
        }
        if (folded[a.seat]) { problem(w.folded); return; }
        const max = facing();
        switch (a.type) {
            case 'post':
                put(a.seat, (a.to ?? 0) - streetIn[a.seat]);
                labels[a.seat] = '';
                break;
            case 'check':
                if (max > streetIn[a.seat]) problem(w.cannotCheck(formatChips(max - streetIn[a.seat])));
                labels[a.seat] = 'Check';
                break;
            case 'call': {
                if (max <= streetIn[a.seat]) problem(w.nothingToCall);
                put(a.seat, max - streetIn[a.seat]);
                labels[a.seat] = stacks[a.seat] === 0 ? 'All-in' : 'Call';
                break;
            }
            case 'bet':
            case 'raise': {
                const to = a.to ?? 0;
                if (to <= max) problem((a.type === 'bet' ? w.betTooSmall : w.raiseTooSmall)(formatChips(to), formatChips(max)));
                const wanted = to - streetIn[a.seat];
                if (wanted > stacks[a.seat]) problem(w.allInBehind(formatChips(stacks[a.seat])));
                put(a.seat, wanted);
                labels[a.seat] = stacks[a.seat] === 0 ? 'All-in' : `${a.type === 'bet' ? 'Bet' : 'Raise to'} ${formatChips(streetIn[a.seat])}`;
                break;
            }
            case 'allin':
                put(a.seat, stacks[a.seat]);
                labels[a.seat] = 'All-in';
                break;
            case 'fold':
                folded[a.seat] = true;
                labels[a.seat] = 'Fold';
                break;
        }
        snapshots.push(snap(index, a.t));
    });
    return { snapshots, errors };
}

/**
 * Split the pot, side pots included. `strength` ranks the hands still in at
 * showdown (higher wins, equal splits) — pass eval7 scores of the final board.
 * A seat that folded never wins, whatever its strength.
 */
export function settle(setup: HandSetup, actions: Action[], strength: number[]): HandResult {
    const n = setup.seats.length;
    const contributed = new Array<number>(n).fill(0);
    const folded = new Array<boolean>(n).fill(false);
    // Contributions are what each stack lost over the hand.
    const { snapshots } = playHand(setup, actions);
    const last = snapshots[snapshots.length - 1];
    for (let i = 0; i < n; i++) { contributed[i] = setup.seats[i].stack - last.stacks[i]; folded[i] = last.folded[i]; }

    const won = new Array<number>(n).fill(0);
    const levels = [...new Set(contributed.filter((c) => c > 0))].sort((a, b) => a - b);
    let prev = 0;
    for (const level of levels) {
        const layer = contributed.reduce((sum, c) => sum + Math.max(0, Math.min(c, level) - prev), 0);
        const eligible = contributed.map((c, i) => (c >= level && !folded[i] ? i : -1)).filter((i) => i >= 0);
        if (eligible.length === 0) {
            // Everyone who reached this level folded: the chips go back to the
            // only players who put them in (uncalled part of a bet).
            const owners = contributed.map((c, i) => (c >= level ? i : -1)).filter((i) => i >= 0);
            for (const i of owners) won[i] += layer / owners.length;
        } else {
            const best = Math.max(...eligible.map((i) => strength[i]));
            const winners = eligible.filter((i) => strength[i] === best);
            for (const i of winners) won[i] += layer / winners.length;
        }
        prev = level;
    }

    const net = won.map((w, i) => w - contributed[i]);
    const finalStacks = setup.seats.map((s, i) => s.stack + net[i]);
    const labels = net.map((d, i) => (finalStacks[i] === 0 ? 'Eliminated' : d > 0 ? `+${formatChips(d)}` : d < 0 ? `−${formatChips(-d)}` : 'Chop'));
    return { net, finalStacks, labels };
}
