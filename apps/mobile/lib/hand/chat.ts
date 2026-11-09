// lib/hand/chat.ts
//
// The hand chat: the player types or dictates what happened ("blinds 25k/50k,
// I had 2.1M, the BB shoved and I called") and /api/hand/chat answers with
// edit operations on the draft — players, stacks, blinds, cards, betting.
//
// Nothing the server sends is applied blind. The operations are applied to a
// copy and its betting replayed with hand.ts; when the replay refuses them the
// server is asked once to correct itself, and only a clean result goes into
// the draft, listed as change rows the player can undo in one tap.

import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { lang, t } from '@/lib/i18n';
import { formatChips, playHand, type Action, type ActionType, type Street } from '@/lib/hand/hand';
import { rankLabel, suitSymbol } from '@/lib/hand/cards';
import { playerName } from '@/lib/i18n/hand/names';
import { poker } from '@/lib/i18n/poker';
import { insertAction } from '@/lib/hand/betting';
import { STREETS, effectiveActions, setupOf } from '@/lib/hand/timeline';
import type { CardCode } from '@/lib/hand/equity';
import type { HandDraft, HandPlayer } from '@/lib/hand/store';

const CHAT_PATH = '/api/hand/chat';

/** One edit, as app/lib/hand-chat.ts on the server sends it: only the fields its `op` uses are set. */
export interface ChatOp {
    op: 'blinds' | 'add-player' | 'player' | 'remove-player' | 'action' | 'clear-actions' | 'board' | 'flop-start';
    seat?: number;
    name?: string;
    stack?: number;
    cards?: (CardCode | null)[];
    me?: boolean;
    unknown?: boolean;
    smallBlind?: number;
    bigBlind?: number;
    ante?: number;
    level?: number;
    street?: Street;
    type?: ActionType;
    to?: number;
    t?: number;
    index?: number;
    card?: CardCode;
    value?: boolean;
    flopPot?: number;
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string }

/** A chat answer: what to say, and the edits when there is something to apply. */
export interface ChatAnswer {
    reply: string;
    question: boolean;
    /** With a question: what doesn't add up, in a few words. */
    headline?: string;
    /** With a question: the likely answers, each sent as the player's reply when tapped. */
    choices: string[];
    /** What the player could tell next; a tap puts one in the field to finish. */
    suggestions: string[];
    /** Edits that replay cleanly; null when there are none or they were refused. Applied
     *  with applyOps to the draft as it is then: a card read may land in between. */
    ops: ChatOp[] | null;
    /** The replay's objections, when even the corrected edits were refused. */
    problems: string[];
}

/** What the server is told about the draft: the parts the chat may read or change. */
function summary(d: HandDraft) {
    return {
        players: d.players.map((p) => ({ name: p.name, stack: p.stack, cards: p.cards, me: p.me, unknown: p.unknown })),
        blinds: { smallBlind: d.blinds.smallBlind, bigBlind: d.blinds.bigBlind, ante: d.blinds.ante, level: d.blinds.level },
        clipStartsOnFlop: d.clipStartsOnFlop,
        flopPot: d.flopPot,
        board: d.board,
        reveals: d.reveals,
        duration: d.clip.duration,
        actions: d.actions,
    };
}

/** Gap between actions the player gave no time for, in seconds. */
const STEP = 1.2;

/**
 * When an action with no time of its own happens: after the last action
 * already on its street, else just after the street is dealt, never past the
 * next street's reveal or the end of the clip, and never before an earlier
 * action, since the overlay plays them in order.
 */
function placeAt(d: HandDraft, street: Street): number {
    const k = STREETS.indexOf(street);
    const reveal = (s: Street) => (s === 'preflop' ? 0 : d.reveals[s]);
    const before = d.actions.filter((a) => STREETS.indexOf(a.street) <= k).map((a) => a.t ?? 0);
    const onStreet = d.actions.filter((a) => a.street === street).map((a) => a.t ?? 0);
    const start = onStreet.length ? Math.max(...onStreet) + STEP : (reveal(street) ?? Math.max(0, ...before)) + (street === 'preflop' ? 0.5 : STEP);
    const nextReveal = STREETS.slice(k + 1).map(reveal).find((x): x is number => x !== null);
    const limit = Math.min(d.clip.duration, (nextReveal ?? d.clip.duration) - 0.2);
    return Math.round(Math.max(Math.max(0, ...before), Math.min(start, limit)) * 100) / 100;
}

const newPlayer = (name: string): HandPlayer => ({ name, stack: null, cards: [null, null], sure: [false, false], unknown: false, me: false });

/** The draft with every operation applied in order, and what was wrong with any of them. */
export function applyOps(d: HandDraft, ops: ChatOp[]): { next: HandDraft; problems: string[] } {
    const problems: string[] = [];
    let x: HandDraft = d;
    const seatOk = (seat: number | undefined, what: string): seat is number => {
        if (seat !== undefined && seat >= 0 && seat < x.players.length) return true;
        problems.push(`${what}: there is no seat ${seat}.`);
        return false;
    };
    const setPlayer = (seat: number, patch: Partial<HandPlayer>) => {
        x = { ...x, players: x.players.map((p, i) => (i === seat ? { ...p, ...patch } : p)) };
    };
    for (const o of ops) {
        switch (o.op) {
            case 'blinds':
                x = {
                    ...x,
                    blinds: {
                        ...x.blinds,
                        ...(o.smallBlind !== undefined ? { smallBlind: o.smallBlind } : {}),
                        ...(o.bigBlind !== undefined ? { bigBlind: o.bigBlind } : {}),
                        ...(o.ante !== undefined ? { ante: o.ante || null } : {}),
                        ...(o.level !== undefined ? { level: o.level } : {}),
                        fromLive: false,
                    },
                };
                break;
            case 'add-player': {
                const p = newPlayer(o.name || `Player ${x.players.length + 1}`);
                const cards = (o.cards ?? [null, null]).slice(0, 2) as [CardCode | null, CardCode | null];
                x = { ...x, players: [...x.players, { ...p, stack: o.stack ?? null, cards, sure: [!!cards[0], !!cards[1]] }] };
                break;
            }
            case 'player': {
                if (!seatOk(o.seat, 'Change player')) break;
                const patch: Partial<HandPlayer> = {};
                if (o.name) patch.name = o.name;
                if (o.stack !== undefined) patch.stack = o.stack || null;
                if (o.cards) {
                    const cards = o.cards.slice(0, 2) as [CardCode | null, CardCode | null];
                    // Cards the player states are as good as confirmed; one left out keeps what was read.
                    const old = x.players[o.seat];
                    patch.cards = [cards[0] ?? old.cards[0], cards[1] ?? old.cards[1]];
                    patch.sure = [cards[0] ? true : old.sure[0], cards[1] ? true : old.sure[1]];
                    patch.unknown = false;
                }
                if (o.unknown !== undefined) patch.unknown = o.unknown;
                if (o.me) x = { ...x, players: x.players.map((p) => ({ ...p, me: false })) };
                if (o.me !== undefined) patch.me = o.me;
                setPlayer(o.seat, patch);
                break;
            }
            case 'remove-player': {
                if (!seatOk(o.seat, 'Remove player')) break;
                const seat = o.seat;
                x = {
                    ...x,
                    players: x.players.filter((_, i) => i !== seat),
                    // Actions refer to seats by index, as on the Players screen.
                    actions: x.actions.filter((a) => a.seat !== seat).map((a) => (a.seat > seat ? { ...a, seat: a.seat - 1 } : a)),
                };
                break;
            }
            case 'clear-actions':
                x = { ...x, actions: o.street ? x.actions.filter((a) => a.street !== o.street) : [] };
                break;
            case 'action': {
                if (!seatOk(o.seat, 'Action') || !o.street || !o.type) { if (!o.street || !o.type) problems.push('An action needs a street and a type.'); break; }
                const sized = o.type === 'bet' || o.type === 'raise' || o.type === 'post';
                if (sized && !o.to) { problems.push(`A ${o.type} needs an amount ("to").`); break; }
                const a: Action = { street: o.street, seat: o.seat, type: o.type, t: o.t ?? placeAt(x, o.street), ...(sized ? { to: o.to } : {}) };
                x = insertAction(x, a);
                // A folded hand nobody showed has no cards to pick: mark it unknown.
                const p = x.players[o.seat];
                if (o.type === 'fold' && p.cards.every((c) => !c)) setPlayer(o.seat, { unknown: true });
                break;
            }
            case 'board': {
                if (o.index === undefined || o.index < 0 || o.index > 4 || !o.card) { problems.push('A board card needs a slot 0-4 and a card.'); break; }
                const i = o.index;
                x = { ...x, board: x.board.map((c, k) => (k === i ? o.card! : c)), boardSure: x.boardSure.map((s, k) => (k === i ? true : s)) };
                break;
            }
            case 'flop-start':
                x = { ...x, clipStartsOnFlop: o.value ?? true, ...(o.flopPot !== undefined ? { flopPot: o.flopPot || null } : {}) };
                break;
        }
    }
    // The same card twice means one of them is wrong.
    const all = [...x.players.flatMap((p) => p.cards), ...x.board].filter((c): c is CardCode => !!c);
    const twice = all.filter((c, i) => all.indexOf(c) !== i);
    if (twice.length) problems.push(`The same card twice: ${[...new Set(twice)].join(', ')}.`);
    // Replay the betting exactly as the reel will.
    if (x.actions.length) problems.push(...playHand(setupOf(x), effectiveActions(x)).errors);
    return { next: x, problems };
}

type Reply = { ops: ChatOp[]; reply: string; question: boolean; headline?: string; choices?: string[]; suggestions?: string[] };

async function ask(d: HandDraft, turns: ChatTurn[], problems: string[]): Promise<Reply> {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${API_BASE_URL}${CHAT_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ draft: summary(d), turns, lang, problems }),
    });
    if (res.status === 401) throw new Error(t.reel.read.signInAgain);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error(body?.error ?? t.hand.chat.failed);
    return body;
}

/** One message: the server's answer, applied to a copy and checked, with one correction if the replay refuses it. */
export async function sendChat(d: HandDraft, turns: ChatTurn[]): Promise<ChatAnswer> {
    let answer = await ask(d, turns, []);
    let tried = answer.ops.length ? applyOps(d, answer.ops) : null;
    if (tried?.problems.length) {
        answer = await ask(d, turns, tried.problems);
        tried = answer.ops.length ? applyOps(d, answer.ops) : null;
    }
    const clean = !!tried && tried.problems.length === 0;
    return {
        reply: answer.reply,
        question: answer.question,
        headline: answer.headline || undefined,
        choices: answer.question ? answer.choices ?? [] : [],
        suggestions: answer.suggestions ?? [],
        ops: clean ? answer.ops : null,
        problems: tried?.problems ?? [],
    };
}

/** One line of what a message changed: "Stacks" · "You 2.1M · Tom 1.4M". */
export interface ChatChange { title: string; detail: string }

// U+FE0E keeps ♥ and ♦ from turning into emoji.
const cardText = (c: CardCode) => `${rankLabel(c)}${suitSymbol(c)}\uFE0E`;

/** What `ops` changed, as the rows under the chat's answer; `after` is the draft with them applied. */
export function changesOf(before: HandDraft, after: HandDraft, ops: ChatOp[]): ChatChange[] {
    const w = t.hand.chat.changes;
    const who = (seat: number) => {
        const p = after.players[seat];
        return p?.me ? poker.you : p ? playerName(p.name) : '?';
    };
    const chips = (n: number | null | undefined) => (n ? formatChips(n) : '?');
    const rows: ChatChange[] = [];
    const stacks = new Set<number>();
    const cards = new Set<number>();
    const named = new Set<number>();
    const added: string[] = [];
    const removed: string[] = [];
    const board = new Set<number>();
    const streets = new Map<Street, ChatOp[]>();
    const cleared = new Set<Street | 'all'>();
    // Seats as the operations number them: an added player takes the next one.
    let n = before.players.length;
    for (const o of ops) {
        switch (o.op) {
            case 'add-player':
                if (o.stack) stacks.add(n);
                if (o.cards?.some(Boolean)) cards.add(n);
                added.push(o.name || `${n + 1}`);
                n++;
                break;
            case 'player':
                if (o.seat === undefined) break;
                if (o.stack !== undefined) stacks.add(o.seat);
                if (o.cards?.some(Boolean)) cards.add(o.seat);
                if (o.name || o.me) named.add(o.seat);
                break;
            case 'remove-player':
                if (o.seat !== undefined) removed.push(before.players[o.seat]?.name ?? `${o.seat + 1}`);
                n--;
                break;
            case 'action':
                if (o.street) streets.set(o.street, [...(streets.get(o.street) ?? []), o]);
                break;
            case 'clear-actions':
                cleared.add(o.street ?? 'all');
                break;
            case 'board':
                if (o.index !== undefined) board.add(o.index);
                break;
        }
    }
    if (ops.some((o) => o.op === 'blinds')) {
        const b = after.blinds;
        rows.push({
            title: w.blinds(chips(b.smallBlind), chips(b.bigBlind)),
            detail: [b.ante ? w.ante(formatChips(b.ante)) : null, b.level ? w.level(b.level) : null].filter(Boolean).join(' · '),
        });
    }
    if (added.length || removed.length || named.size) {
        rows.push({
            title: w.players,
            detail: [
                added.length ? w.added(added.join(', ')) : null,
                removed.length ? w.removed(removed.join(', ')) : null,
                named.size ? [...named].map(who).join(', ') : null,
            ].filter(Boolean).join(' · '),
        });
    }
    if (stacks.size) rows.push({ title: w.stacks, detail: [...stacks].map((s) => `${who(s)} ${chips(after.players[s]?.stack)}`).join(' · ') });
    if (cards.size) {
        rows.push({
            title: w.cards,
            detail: [...cards].map((s) => `${who(s)} ${(after.players[s]?.cards ?? []).map((c) => (c ? cardText(c) : '?')).join(' ')}`).join(' · '),
        });
    }
    if (board.size) rows.push({ title: w.board, detail: [...board].sort().map((i) => after.board[i]).filter((c): c is CardCode => !!c).map(cardText).join(' ') });
    const flop = ops.find((o) => o.op === 'flop-start');
    if (flop) rows.push({ title: flop.value === false ? w.startsPreflop : w.startsOnFlop, detail: after.flopPot ? w.potThen(formatChips(after.flopPot)) : '' });
    const act = (o: ChatOp) => {
        switch (o.type) {
            case 'bet': return `${poker.bet} ${chips(o.to)}`;
            case 'raise': return `${poker.raiseTo} ${chips(o.to)}`;
            case 'post': return w.posts(chips(o.to));
            case 'allin': return poker.allIn;
            case 'call': return poker.call;
            case 'check': return poker.check;
            default: return poker.fold;
        }
    };
    for (const street of STREETS) {
        const list = streets.get(street);
        if (list?.length) rows.push({ title: poker[street], detail: list.map((o) => `${who(o.seat ?? -1)}: ${act(o)}`).join(' · ') });
        else if (cleared.has(street)) rows.push({ title: poker[street], detail: w.cleared });
    }
    if (cleared.has('all') && !streets.size) rows.push({ title: w.betting, detail: w.cleared });
    return rows;
}
