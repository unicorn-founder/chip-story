// src/lib/reel/chat.ts
//
// The hand chat on the web, after the phone's apps/mobile/lib/hand/chat.ts. The
// player types what they want ("make the hook shorter", "the river was the K♣")
// and the backend's hand/chat answers with edit operations; nothing it sends is
// applied blind. The operations go onto a copy, are checked (the same card
// twice, a text that doesn't exist), and when they don't hold the backend is
// asked once to correct itself with the reasons, as the phone does.
//
// Two uses:
//   - Ask, in the editor: the reel is in the summary, so the chat may edit
//     texts, the board and the hole cards, the watermark, the end card, the
//     stamp, the style, the style kit (lib/reel/kit-layout.ts applyKit), How
//     busy, the auto sounds' level and the clip's volume. Each applied change
//     comes back as a row with its own undo. What the web can't do yet
//     (images, the betting) is reported, never pretended. A new style kit
//     ("create-kit") and the end card's design ("end-card") are the brand's,
//     not this reel's: Ask starts and saves those itself
//     (components/editor/AskPanel.tsx useAsk); here "end-card" only turns the
//     card on for this reel, and a kit lands as a "look" with its id once it's
//     drawn. On a table replay a kit dresses the table (replay-doc.ts kitLook).
//   - "Tell us the hand", when the read failed: no reel in the summary, a hand
//     sketch the chat fills in (seats, cards, board); once both hands and the
//     board are known it becomes a ReadResult (readFromSketch).
//
// The summary keeps the phone's shape exactly (backend app/lib/hand-chat.ts
// HandChatDraft): the server describes it to the model as it is.

import { callBackend } from '@/lib/backend';
import type { CreatorProfile } from '@/lib/data/profile';
import type { CardCode, ReadResult, ReelDoc, ReelLayer, Street } from './types';
import { face, layerId, seats } from './hand';
import { canonical, equityOf } from './equity';
import type { KitDef } from './kit';
import { applyKit } from './kit-layout';
import { kitLook } from './replay-doc';
import { PRESETS, type ReelStyle } from './style';
import { densityOf } from './density';
import { soundLevelOf } from './autosound';

/** One edit, as the backend sends it: only the fields its `op` uses are set. */
export interface ChatOp {
    op: 'blinds' | 'add-player' | 'player' | 'remove-player' | 'action' | 'clear-actions' | 'board' | 'flop-start'
        | 'text' | 'edit-text' | 'remove-layer' | 'image' | 'look' | 'auto-edit' | 'create-kit' | 'end-card';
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
    type?: string;
    to?: number;
    t?: number;
    index?: number;
    card?: CardCode;
    value?: boolean;
    flopPot?: number;
    layer?: string;
    text?: string;
    from?: number;
    until?: number;
    position?: 'top' | 'middle' | 'bottom';
    prompt?: string;
    styleId?: string;
    kitId?: string;
    density?: number;
    soundLevel?: number;
    stamp?: string;
    outro?: boolean;
    watermark?: boolean;
    clipVolume?: number;
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string }

/** The backend's answer. */
interface Reply {
    ops: ChatOp[];
    reply: string;
    question: boolean;
    headline?: string;
    choices?: string[];
    suggestions?: string[];
}

/** What a message comes back as, once its operations are checked. */
export interface ChatResult<S> {
    reply: string;
    question: boolean;
    headline?: string;
    choices: string[];
    suggestions: string[];
    /** The state with the operations applied; null when there were none, or they didn't hold. */
    next: S | null;
    /** The operations that held, to apply again to the state as it is when the answer lands. */
    ops: ChatOp[] | null;
    /** Why the operations didn't hold, when even the corrected ones were refused. */
    problems: string[];
}

// ── The summary ───────────────────────────────────────────────────────

/** The draft as the server reads it (backend HandChatDraft). */
export interface HandSummary {
    players: { name: string; stack: number | null; cards: (string | null)[]; me: boolean; unknown: boolean }[];
    blinds: { smallBlind: number | null; bigBlind: number | null; ante: number | null; level: number | null };
    clipStartsOnFlop: boolean;
    flopPot: number | null;
    board: (string | null)[];
    reveals: { flop: number | null; turn: number | null; river: number | null };
    duration: number;
    actions: { street: string; seat: number; type: string; to?: number; t?: number }[];
    reel?: Record<string, unknown>;
}

const NO_BLINDS = { smallBlind: null, bigBlind: null, ante: null, level: null };

/** What the chat is told about the creator's end card. */
export type ChatProfile = Pick<CreatorProfile, 'handle' | 'endCard' | 'cta' | 'platforms' | 'primary' | 'secondary'>;

export interface ReelState { doc: ReelDoc; read: ReadResult | null }

/**
 * What the chat's look operations can reach: the creator's ready style kits,
 * the creator's saved styles (the presets are always there), and the
 * creator's default How busy and Sounds level.
 */
export interface ReelLooks {
    kits: KitDef[];
    styles: ReelStyle[];
    density?: number;
    sounds?: number;
    /** The Free plan: the watermark stays on, so "remove the watermark" is turned down. */
    watermarkLocked?: boolean;
}

const NO_LOOKS: ReelLooks = { kits: [], styles: [] };
/** The chat's id for "no style of its own": the creator's brand colours. */
const BRAND_STYLE = 'default';
const unit = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
const pct = (v: number) => `${Math.round(v * 100)}%`;

const STAMP_TEXT: Record<string, string> = { win: 'WIN', eliminated: 'ELIMINATED', 'win-eliminated': 'WIN', doubled: 'DOUBLED UP', 'bad-beat': 'BAD BEAT', cooler: 'COOLER' };

function stampOf(doc: ReelDoc): string {
    const text = doc.layers.find((l) => l.kind === 'stamp')?.text?.toUpperCase();
    return Object.entries(STAMP_TEXT).find(([, v]) => v === text)?.[0] ?? (text ? 'win' : 'none');
}

/** The editor's reel as the chat sees it: the hand from the read, and the reel's texts and switches. */
export function reelSummary(s: ReelState, duration: number, profile: ChatProfile, looks: ReelLooks = NO_LOOKS): HandSummary {
    const read = s.read;
    const at = (st: 'flop' | 'turn' | 'river') => read?.reveals[st]?.t ?? null;
    return {
        players: read ? seats(read, s.doc.players).map((p, i) => ({
            name: p.label, stack: null, cards: (i === 0 ? read.near : i === 1 ? read.far : read.others[i - 2].cards).slice(0, 2), me: read.hero && i === 0, unknown: false,
        })) : [],
        blinds: NO_BLINDS,
        clipStartsOnFlop: read?.startStreet === 'flop',
        flopPot: null,
        board: read ? read.board.slice(0, 5) : [null, null, null, null, null],
        reveals: { flop: at('flop'), turn: at('turn'), river: at('river') },
        duration,
        actions: [],
        reel: {
            texts: s.doc.layers.filter((l) => l.kind === 'text').map((l) => ({ id: l.id, text: l.text ?? '', from: l.from, to: Math.min(l.until, duration), hook: l.id === s.doc.hookId })),
            images: [],
            styles: [{ id: BRAND_STYLE, name: 'Your brand' }, ...[...PRESETS, ...looks.styles].map((x) => ({ id: x.id, name: x.name }))],
            styleId: s.doc.style?.id ?? BRAND_STYLE,
            kits: looks.kits.map((k) => ({ id: k.id, name: k.name })),
            kitId: s.doc.kitId ?? null,
            density: densityOf(s.doc, looks.density),
            soundLevel: soundLevelOf(s.doc, looks.sounds),
            stamp: stampOf(s.doc),
            outro: s.doc.endCard,
            watermark: s.doc.watermark,
            clipVolume: s.doc.clipVolume ?? 1,
            endCard: {
                handle: profile.handle || null, template: profile.endCard, cta: profile.cta, line: profile.platforms,
                primary: profile.primary, secondary: profile.secondary, art: false, on: s.doc.endCard,
            },
        },
    };
}

// ── Asking ────────────────────────────────────────────────────────────

async function post(summary: HandSummary, turns: ChatTurn[], problems: string[]): Promise<Reply> {
    const body = await callBackend<Reply>('hand/chat', { draft: summary, turns, lang: 'en', ...(problems.length ? { problems } : {}) });
    return { ...body, ops: Array.isArray(body.ops) ? body.ops : [] };
}

/** One message, its operations applied to a copy with `apply`, and one correction if they don't hold. Throws BackendCallError. */
async function ask<S>(summary: HandSummary, turns: ChatTurn[], state: S, apply: (s: S, ops: ChatOp[]) => { next: S; problems: string[] }): Promise<ChatResult<S>> {
    let answer = await post(summary, turns, []);
    let tried = answer.ops.length ? apply(state, answer.ops) : null;
    if (tried?.problems.length) {
        answer = await post(summary, turns, tried.problems);
        tried = answer.ops.length ? apply(state, answer.ops) : null;
    }
    const clean = !!tried && tried.problems.length === 0;
    return {
        reply: answer.reply,
        question: answer.question,
        headline: answer.headline || undefined,
        choices: answer.question ? answer.choices ?? [] : [],
        suggestions: answer.suggestions ?? [],
        next: clean ? tried!.next : null,
        ops: clean ? answer.ops : null,
        problems: tried?.problems ?? [],
    };
}

// ── Ask: the reel ─────────────────────────────────────────────────────

/** One line of what a message changed, and how to take just that back. */
export interface Change {
    title: string;
    detail: string;
    /** Takes this change back out of the reel as it is now (later edits stay). */
    undo: (s: ReelState) => ReelState;
}

export interface ReelApplied {
    next: ReelState;
    changes: Change[];
    problems: string[];
    /** What the web can't do yet, one line each. */
    skipped: string[];
}

/** Where "top", "middle" and "bottom" put a text's centre: under the plates, mid-frame, above the runout. */
const TEXT_Y = { top: 0.38, middle: 0.46, bottom: 0.56 } as const;
const SHOW_FOR = 3;

const quote = (text: string) => `“${text}”`;
const cardText = (c: CardCode | null | undefined) => face(c) ?? '?';

function timing(duration: number, o: { from?: number; until?: number }): { from: number; until: number } | null {
    const dur = duration || SHOW_FOR;
    const from = Math.max(0, Math.min(o.from ?? 0, dur - 0.3));
    const until = Math.min(dur, o.until ?? from + SHOW_FOR);
    return until - from >= 0.3 ? { from: Math.round(from * 10) / 10, until: Math.round(until * 10) / 10 } : null;
}

/** The read with its equity worked out again from its cards. */
export function withEquity(read: ReadResult): ReadResult {
    return { ...read, equity: equityOf(read) };
}

function handOf(read: ReadResult, seat: number): { cards: (CardCode | null)[]; sure: boolean[] } | null {
    if (seat === 0) return { cards: read.near, sure: read.sure.near };
    if (seat === 1) return { cards: read.far, sure: read.sure.far };
    const o = read.others[seat - 2];
    return o ? { cards: o.cards, sure: o.sure } : null;
}

function setHand(read: ReadResult, seat: number, cards: (CardCode | null)[], sure: boolean[]): ReadResult {
    if (seat === 0) return { ...read, near: cards, sure: { ...read.sure, near: sure } };
    if (seat === 1) return { ...read, far: cards, sure: { ...read.sure, far: sure } };
    return { ...read, others: read.others.map((o, i) => (i === seat - 2 ? { ...o, cards, sure } : o)) };
}

function duplicates(read: ReadResult): string[] {
    const all = [...read.near, ...read.far, ...read.others.flatMap((o) => o.cards), ...read.board].filter((c): c is CardCode => !!c);
    return [...new Set(all.filter((c, i) => all.indexOf(c) !== i))];
}

/** The reel with every operation the web can apply, in order; the rest listed in `skipped`. */
export function applyReelOps(s: ReelState, ops: ChatOp[], duration: number, looks: ReelLooks = NO_LOOKS): ReelApplied {
    let doc = s.doc;
    let read = s.read;
    const problems: string[] = [];
    const skipped = new Set<string>();
    const changes: Change[] = [];
    let cardsChanged = false;

    for (const o of ops) {
        switch (o.op) {
            case 'text': {
                const text = o.text?.trim();
                if (!text) { problems.push('A text needs words.'); break; }
                const at = timing(duration, o);
                if (!at) { problems.push('A text’s "until" has to come after its "from".'); break; }
                const layer: ReelLayer = { id: layerId(), kind: 'text', text, y: TEXT_Y[o.position ?? 'top'], animation: 'pop', ...at };
                doc = { ...doc, layers: [...doc.layers, layer] };
                changes.push({
                    title: 'Text', detail: quote(text),
                    undo: (x) => ({ ...x, doc: { ...x.doc, layers: x.doc.layers.filter((l) => l.id !== layer.id), hookId: x.doc.hookId === layer.id ? null : x.doc.hookId } }),
                });
                break;
            }
            case 'edit-text': {
                const old = doc.layers.find((l) => l.id === o.layer);
                if (!old || old.kind !== 'text') { problems.push(`There is no text ${o.layer}.`); break; }
                const at = o.from !== undefined || o.until !== undefined ? timing(duration, { from: o.from ?? old.from, until: o.until ?? old.until }) : { from: old.from, until: old.until };
                if (!at) { problems.push('A text’s "until" has to come after its "from".'); break; }
                const text = o.text?.trim() || old.text;
                doc = { ...doc, layers: doc.layers.map((l) => (l.id === old.id ? { ...l, text, ...at } : l)) };
                changes.push({
                    title: old.id === doc.hookId ? 'Hook' : 'Text', detail: quote(text ?? ''),
                    undo: (x) => ({ ...x, doc: { ...x.doc, layers: x.doc.layers.map((l) => (l.id === old.id ? { ...l, text: old.text, from: old.from, until: old.until } : l)) } }),
                });
                break;
            }
            case 'remove-layer': {
                const index = doc.layers.findIndex((l) => l.id === o.layer && (l.kind === 'text' || l.kind === 'stamp'));
                if (index < 0) { problems.push(`There is no text ${o.layer}.`); break; }
                const old = doc.layers[index];
                const wasHook = doc.hookId === old.id;
                doc = { ...doc, layers: doc.layers.filter((l) => l.id !== old.id), hookId: wasHook ? null : doc.hookId };
                changes.push({
                    title: 'Removed', detail: old.text ? quote(old.text) : '',
                    undo: (x) => {
                        const layers = [...x.doc.layers];
                        layers.splice(Math.min(index, layers.length), 0, old);
                        return { ...x, doc: { ...x.doc, layers, hookId: wasHook ? old.id : x.doc.hookId } };
                    },
                });
                break;
            }
            case 'board': {
                const card = canonical(o.card);
                if (o.index === undefined || o.index < 0 || o.index > 4 || !card) { problems.push('A board card needs a slot 0-4 and a card.'); break; }
                if (!read) { skipped.add('There’s no hand on this reel to change yet.'); break; }
                const i = o.index;
                const was = { card: read.board[i] ?? null, sure: read.sure.board[i] ?? false };
                const board = [0, 1, 2, 3, 4].map((k) => (k === i ? card : read!.board[k] ?? null));
                const sure = [0, 1, 2, 3, 4].map((k) => (k === i ? true : read!.sure.board[k] ?? false));
                read = { ...read, board, sure: { ...read.sure, board: sure } };
                cardsChanged = true;
                changes.push({
                    title: 'Board', detail: `${['Flop', 'Flop', 'Flop', 'Turn', 'River'][i]} ${cardText(card)}`,
                    undo: (x) => (x.read ? { ...x, read: withEquity({ ...x.read, board: x.read.board.map((c, k) => (k === i ? was.card : c)), sure: { ...x.read.sure, board: x.read.sure.board.map((v, k) => (k === i ? was.sure : v)) } }) } : x),
                });
                break;
            }
            case 'player': {
                if (!o.cards) {
                    if (o.name || o.stack !== undefined || o.me !== undefined) skipped.add('Names and stacks don’t show on web reels yet.');
                    break;
                }
                if (!read) { skipped.add('There’s no hand on this reel to change yet.'); break; }
                const seat = o.seat ?? -1;
                const hand = handOf(read, seat);
                if (!hand) { problems.push(`Change player: there is no seat ${o.seat}.`); break; }
                const stated = o.cards.slice(0, 2).map(canonical);
                // Cards the player states are as good as confirmed; one left out keeps what was read.
                const cards = [stated[0] ?? hand.cards[0] ?? null, stated[1] ?? hand.cards[1] ?? null];
                const sure = [stated[0] ? true : hand.sure[0] ?? false, stated[1] ? true : hand.sure[1] ?? false];
                read = setHand(read, seat, cards, sure);
                cardsChanged = true;
                const label = seats(read)[seat]?.label ?? `Player ${seat + 1}`;
                changes.push({
                    title: 'Cards', detail: `${label} ${cards.map(cardText).join(' ')}`,
                    undo: (x) => (x.read ? { ...x, read: withEquity(setHand(x.read, seat, hand.cards, hand.sure)) } : x),
                });
                break;
            }
            case 'look': {
                if (o.watermark === false && looks.watermarkLocked) skipped.add('Free reels keep the watermark. Go Pro to remove it.');
                else if (o.watermark !== undefined) {
                    const was = doc.watermark;
                    doc = { ...doc, watermark: o.watermark };
                    changes.push({ title: 'Watermark', detail: o.watermark ? 'On' : 'Off', undo: (x) => ({ ...x, doc: { ...x.doc, watermark: was } }) });
                }
                if (o.outro !== undefined) {
                    const was = doc.endCard;
                    doc = { ...doc, endCard: o.outro };
                    changes.push({ title: 'End card', detail: o.outro ? 'On' : 'Off', undo: (x) => ({ ...x, doc: { ...x.doc, endCard: was } }) });
                }
                if (o.stamp !== undefined) {
                    const old = doc.layers.filter((l) => l.kind === 'stamp');
                    const rest = doc.layers.filter((l) => l.kind !== 'stamp');
                    const text = STAMP_TEXT[o.stamp];
                    const from = Math.min(Math.max(0, duration - 1), read?.reveals.river?.t ?? duration * 0.75);
                    const added: ReelLayer[] = text ? [{ id: layerId(), kind: 'stamp', text, from, until: duration, y: 0.56, animation: 'pop' }] : [];
                    doc = { ...doc, layers: [...rest, ...added] };
                    changes.push({
                        title: 'Stamp', detail: text ?? 'None',
                        undo: (x) => ({ ...x, doc: { ...x.doc, layers: [...x.doc.layers.filter((l) => !added.some((a) => a.id === l.id)), ...old.filter((l) => !x.doc.layers.some((k) => k.id === l.id))] } }),
                    });
                }
                if (o.styleId !== undefined) {
                    const style = o.styleId === BRAND_STYLE ? null : [...PRESETS, ...looks.styles].find((x) => x.id === o.styleId);
                    if (style === undefined) problems.push(`There is no style ${o.styleId}.`);
                    else {
                        const was = doc.style;
                        doc = { ...doc, style: style ?? undefined };
                        changes.push({ title: 'Style', detail: style?.name ?? 'Your brand', undo: (x) => ({ ...x, doc: { ...x.doc, style: was } }) });
                    }
                }
                if (o.kitId !== undefined) {
                    const id = o.kitId === 'none' || !o.kitId ? null : o.kitId;
                    const kit = id ? looks.kits.find((k) => k.id === id) : null;
                    if (id && !kit) problems.push(`There is no kit ${o.kitId}.`);
                    else if (doc.replay && (doc.kitId ?? null) !== id) {
                        // A table has no plates or board to lay out: the kit dresses it instead.
                        const was = { kitId: doc.kitId, look: doc.replay.look };
                        doc = { ...doc, kitId: id, replay: { ...doc.replay, look: kit ? { ...doc.replay.look, ...kitLook(kit) } : undefined } };
                        changes.push({
                            title: 'Kit', detail: kit ? `${kit.name} on the table` : 'Back to the brand look',
                            undo: (x) => (x.doc.replay ? { ...x, doc: { ...x.doc, kitId: was.kitId, replay: { ...x.doc.replay, look: was.look } } } : x),
                        });
                    } else if ((doc.kitId ?? null) !== id) {
                        const was = doc.kitId ? looks.kits.find((k) => k.id === doc.kitId) ?? null : null;
                        doc = applyKit(doc, kit ?? null, read, duration);
                        changes.push({ title: 'Kit', detail: kit?.name ?? 'No kit', undo: (x) => ({ ...x, doc: applyKit(x.doc, was, x.read, duration) }) });
                    }
                }
                if (o.density !== undefined && Number.isFinite(o.density)) {
                    const was = doc.density;
                    doc = { ...doc, density: unit(o.density) };
                    changes.push({ title: 'How busy', detail: pct(unit(o.density)), undo: (x) => ({ ...x, doc: { ...x.doc, density: was } }) });
                }
                if (o.soundLevel !== undefined && Number.isFinite(o.soundLevel)) {
                    const was = doc.sounds;
                    doc = { ...doc, sounds: unit(o.soundLevel) };
                    changes.push({ title: 'Sound effects', detail: pct(unit(o.soundLevel)), undo: (x) => ({ ...x, doc: { ...x.doc, sounds: was } }) });
                }
                if (o.clipVolume !== undefined && Number.isFinite(o.clipVolume)) {
                    const was = doc.clipVolume;
                    doc = { ...doc, clipVolume: unit(o.clipVolume) };
                    changes.push({ title: 'Clip sound', detail: o.clipVolume <= 0 ? 'Muted' : pct(unit(o.clipVolume)), undo: (x) => ({ ...x, doc: { ...x.doc, clipVolume: was } }) });
                }
                break;
            }
            case 'image':
                skipped.add('Drawing stickers and pictures isn’t on the web yet.');
                break;
            case 'create-kit':
                // Started by Ask itself (AskPanel useAsk); it lands as a "look" once drawn.
                break;
            case 'end-card':
                // The design is saved to the brand by Ask itself (AskPanel useAsk); a designed card is one this reel ends on.
                if (!doc.endCard) {
                    doc = { ...doc, endCard: true };
                    changes.push({ title: 'End card', detail: 'On', undo: (x) => ({ ...x, doc: { ...x.doc, endCard: false } }) });
                }
                break;
            case 'auto-edit':
                skipped.add('Auto edit isn’t on the web yet.');
                break;
            case 'blinds':
            case 'action':
            case 'clear-actions':
            case 'flop-start':
                skipped.add('Blinds and betting don’t show on web reels yet.');
                break;
            case 'add-player':
            case 'remove-player':
                skipped.add('Adding or removing players isn’t on the web yet.');
                break;
        }
    }
    if (read && cardsChanged) {
        const twice = duplicates(read);
        if (twice.length) problems.push(`The same card twice: ${twice.join(', ')}.`);
        read = withEquity(read);
    }
    return { next: { doc, read }, changes, problems, skipped: [...skipped] };
}

export interface AskResult extends ChatResult<ReelState> {
    changes: Change[];
    skipped: string[];
}

/** Ask, in the editor. Throws BackendCallError (its message is the one to show, 429 included). */
export async function askReel(s: ReelState, turns: ChatTurn[], duration: number, profile: ChatProfile, looks: ReelLooks = NO_LOOKS): Promise<AskResult> {
    let last: ReelApplied | null = null;
    const res = await ask(reelSummary(s, duration, profile, looks), turns, s, (state, ops) => {
        last = applyReelOps(state, ops, duration, looks);
        return { next: last.next, problems: last.problems };
    });
    const applied = last as ReelApplied | null;
    return { ...res, changes: res.next && applied ? applied.changes : [], skipped: applied?.skipped ?? [] };
}

// ── Tell us the hand ──────────────────────────────────────────────────

export interface SketchPlayer { name: string; stack: number | null; cards: (CardCode | null)[]; me: boolean; unknown: boolean }

/** A hand as the player tells it, before there is a read. */
export interface HandSketch {
    players: SketchPlayer[];
    board: (CardCode | null)[];
    blinds: HandSummary['blinds'];
    actions: HandSummary['actions'];
}

export const EMPTY_SKETCH: HandSketch = { players: [], board: [null, null, null, null, null], blinds: NO_BLINDS, actions: [] };

export function handSummary(sk: HandSketch, duration: number): HandSummary {
    return {
        players: sk.players, blinds: sk.blinds, clipStartsOnFlop: false, flopPot: null, board: sk.board,
        reveals: { flop: null, turn: null, river: null }, duration, actions: sk.actions,
    };
}

/** The sketch with every operation applied; seats, cards and board matter, the rest is kept for the chat's sake. */
export function applyHandOps(sk: HandSketch, ops: ChatOp[]): { next: HandSketch; problems: string[] } {
    const problems: string[] = [];
    let x = sk;
    const seatOk = (seat: number | undefined, what: string): seat is number => {
        if (seat !== undefined && seat >= 0 && seat < x.players.length) return true;
        problems.push(`${what}: there is no seat ${seat}.`);
        return false;
    };
    for (const o of ops) {
        switch (o.op) {
            case 'add-player': {
                const cards = (o.cards ?? [null, null]).slice(0, 2).map(canonical);
                x = { ...x, players: [...x.players, { name: o.name || `Player ${x.players.length + 1}`, stack: o.stack ?? null, cards: [cards[0] ?? null, cards[1] ?? null], me: !!o.me, unknown: !!o.unknown }] };
                if (o.me) x = { ...x, players: x.players.map((p, i) => ({ ...p, me: i === x.players.length - 1 })) };
                break;
            }
            case 'player': {
                if (!seatOk(o.seat, 'Change player')) break;
                const seat = o.seat;
                const old = x.players[seat];
                const patch: Partial<SketchPlayer> = {};
                if (o.name) patch.name = o.name;
                if (o.stack !== undefined) patch.stack = o.stack || null;
                if (o.cards) {
                    const cards = o.cards.slice(0, 2).map(canonical);
                    patch.cards = [cards[0] ?? old.cards[0] ?? null, cards[1] ?? old.cards[1] ?? null];
                    patch.unknown = false;
                }
                if (o.unknown !== undefined) patch.unknown = o.unknown;
                if (o.me) x = { ...x, players: x.players.map((p) => ({ ...p, me: false })) };
                if (o.me !== undefined) patch.me = o.me;
                x = { ...x, players: x.players.map((p, i) => (i === seat ? { ...p, ...patch } : p)) };
                break;
            }
            case 'remove-player': {
                if (!seatOk(o.seat, 'Remove player')) break;
                const seat = o.seat;
                x = { ...x, players: x.players.filter((_, i) => i !== seat), actions: x.actions.filter((a) => a.seat !== seat).map((a) => (a.seat > seat ? { ...a, seat: a.seat - 1 } : a)) };
                break;
            }
            case 'board': {
                const card = canonical(o.card);
                if (o.index === undefined || o.index < 0 || o.index > 4 || !card) { problems.push('A board card needs a slot 0-4 and a card.'); break; }
                const i = o.index;
                x = { ...x, board: x.board.map((c, k) => (k === i ? card : c)) };
                break;
            }
            case 'blinds':
                x = { ...x, blinds: { smallBlind: o.smallBlind ?? x.blinds.smallBlind, bigBlind: o.bigBlind ?? x.blinds.bigBlind, ante: o.ante ?? x.blinds.ante, level: o.level ?? x.blinds.level } };
                break;
            case 'action':
                if (o.street && o.type && o.seat !== undefined) x = { ...x, actions: [...x.actions, { street: o.street, seat: o.seat, type: o.type, ...(o.to ? { to: o.to } : {}), ...(o.t !== undefined ? { t: o.t } : {}) }] };
                break;
            case 'clear-actions':
                x = { ...x, actions: o.street ? x.actions.filter((a) => a.street !== o.street) : [] };
                break;
            default:
                break;
        }
    }
    const all = [...x.players.flatMap((p) => p.cards), ...x.board].filter((c): c is CardCode => !!c);
    const twice = [...new Set(all.filter((c, i) => all.indexOf(c) !== i))];
    if (twice.length) problems.push(`The same card twice: ${twice.join(', ')}.`);
    return { next: x, problems };
}

/** The hands a reel can show: every player whose two cards are known. */
function shownHands(sk: HandSketch): SketchPlayer[] {
    const known = sk.players.filter((p) => !p.unknown && p.cards.length === 2 && p.cards.every(Boolean));
    // The filmer's hand first: the read calls it near.
    return [...known.filter((p) => p.me), ...known.filter((p) => !p.me)];
}

/** Both hands and all five board cards known: enough for a reel. */
export function sketchReady(sk: HandSketch): boolean {
    return shownHands(sk).length >= 2 && sk.board.length === 5 && sk.board.every(Boolean);
}

/** A read built from what the player told us: every card sure, the streets spread over the clip, equity worked out here. */
export function readFromSketch(sk: HandSketch, duration: number): ReadResult {
    const hands = shownHands(sk);
    const seen = (f: number) => ({ frame: Math.round(duration * f * 30), t: Math.round(duration * f * 10) / 10 });
    const read: ReadResult = {
        near: hands[0].cards, far: hands[1].cards, board: sk.board.slice(0, 5),
        sure: { near: [true, true], far: [true, true], board: [true, true, true, true, true] },
        reveals: { flop: seen(0.3), turn: seen(0.55), river: seen(0.8) },
        startStreet: 'preflop',
        shown: { near: { frame: 0, t: 0 }, far: { frame: 0, t: 0 } },
        others: hands.slice(2).map((p) => ({ cards: p.cards, sure: [true, true], shown: { frame: 0, t: 0 } })),
        hero: hands[0].me,
        flags: ['told'],
        equity: null,
    };
    return withEquity(read);
}

/** One message of "Tell us the hand". Throws BackendCallError. */
export async function askHand(sk: HandSketch, turns: ChatTurn[], duration: number): Promise<ChatResult<HandSketch>> {
    return ask(handSummary(sk, duration), turns, sk, applyHandOps);
}
