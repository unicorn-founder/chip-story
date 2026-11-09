// lib/hand/betting.ts
//
// The "Add the betting" screen's view of one street: its actions with the
// state before and after each, the pot going in and out, who acts next, and
// whether the street is closed. All of it is replayed from the draft with
// hand.ts on every render — the actions list is the only thing stored.

import { playHand, type Action, type Snapshot, type Street } from '@/lib/hand/hand';
import type { HandDraft } from '@/lib/hand/store';
import { STREETS, effectiveActions, setupOf } from '@/lib/hand/timeline';

export interface StreetAction {
    action: Action;
    /** Index into draft.actions. */
    index: number;
    before: Snapshot;
    after: Snapshot;
}

export interface StreetView {
    street: Street;
    acts: StreetAction[];
    potStart: number;
    /** State after the last action so far on this street (or before it starts). */
    state: Snapshot;
    next: number;
    closed: boolean;
    /** One player left: the hand is over. */
    handOver: boolean;
    errors: string[];
}

const order = (s: Street) => STREETS.indexOf(s);

export function streetView(d: HandDraft, street: Street): StreetView {
    const eff = effectiveActions(d);
    const offset = eff.length - d.actions.length;
    const setup = setupOf(d);
    const { snapshots, errors } = playHand(setup, eff);
    // Snapshot k + 1 follows effective action k; snapshot 0 is the start.
    let startAt = 0;
    eff.forEach((a, k) => { if (order(a.street) < order(street)) startAt = k + 1; });
    const acts: StreetAction[] = [];
    eff.forEach((a, k) => {
        if (a.street !== street || k < offset) return;
        acts.push({ action: a, index: k - offset, before: snapshots[k], after: snapshots[k + 1] });
    });
    const start = snapshots[startAt];
    const state = acts.length ? acts[acts.length - 1].after : start;
    // A new street resets what is in front of players; the snapshot keeps the
    // previous street's numbers until an action on this street lands.
    const fresh = acts.length === 0 && state.street !== street;
    const streetIn = fresh ? state.streetIn.map(() => 0) : state.streetIn;
    const max = Math.max(...streetIn);
    const toCall = streetIn.map((v, i) => (state.folded[i] || state.stacks[i] === 0 ? 0 : Math.min(max - v, state.stacks[i])));
    const view: Snapshot = fresh ? { ...state, street, streetIn, toCall, labels: state.labels.map(() => '') } : state;

    const live = d.players.map((_, i) => i).filter((i) => !view.folded[i]);
    const active = live.filter((i) => view.stacks[i] > 0);
    const acted = new Set(acts.map((x) => x.action.seat));
    const handOver = live.length <= 1;
    const closed = handOver || (acts.length > 0 && active.every((i) => view.toCall[i] === 0 && (acted.has(i) || active.length === 1)));

    let next: number;
    if (acts.length) {
        const last = acts[acts.length - 1].action.seat;
        const after = active.filter((i) => i > last);
        next = after.length ? after[0] : active[0] ?? last;
    } else {
        // Whoever opened the previous street opens this one; heads-up, default to the opponent.
        const prev = eff.filter((a, k) => k >= offset && order(a.street) === order(street) - 1)[0]?.seat;
        next = prev !== undefined && active.includes(prev) ? prev : active.includes(1) ? 1 : active[0] ?? 0;
    }

    // Errors come in played order, as each action adds them (in the app's language,
    // so not matched by their words): this street's are the ones its actions added.
    const first = eff.findIndex((a) => a.street === street);
    const end = eff.map((a) => a.street).lastIndexOf(street) + 1;
    const errorsAfter = (n: number) => playHand(setup, eff.slice(0, n)).errors.length;
    const streetErrors = first < 0 ? [] : errors.slice(errorsAfter(first), errorsAfter(end));
    return { street, acts, potStart: start.pot, state: view, next, closed, handOver, errors: streetErrors };
}

/** Insert after the last action of this street or any earlier one, keeping played order. */
export function insertAction(d: HandDraft, a: Action): HandDraft {
    let at = 0;
    d.actions.forEach((x, i) => { if (order(x.street) <= order(a.street)) at = i + 1; });
    const actions = [...d.actions.slice(0, at), a, ...d.actions.slice(at)];
    return { ...d, actions, kind: 'betting' };
}

export function replaceAction(d: HandDraft, index: number, a: Action): HandDraft {
    return { ...d, actions: d.actions.map((x, i) => (i === index ? a : x)) };
}

export function removeAction(d: HandDraft, index: number): HandDraft {
    return { ...d, actions: d.actions.filter((_, i) => i !== index) };
}

/** First street whose betting is still open, from where the clip starts. */
export function openStreet(d: HandDraft): Street {
    const from = d.clipStartsOnFlop ? 1 : 0;
    for (const s of STREETS.slice(from)) {
        const v = streetView(d, s);
        if (v.handOver) return s;
        if (!v.closed) return s;
    }
    return 'river';
}
