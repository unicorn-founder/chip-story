// lib/hand/chat.ts
//
// The hand chat: the player types or dictates what happened ("blinds 25k/50k,
// I had 2.1M, the BB shoved and I called") and /api/hand/chat answers with
// edit operations on the draft — players, stacks, blinds, cards, betting — and,
// in the editor, on the reel: texts, images, style, kit, stamp and sounds. An
// image is drawn by /api/hand/image before its operation is applied.
//
// Nothing the server sends is applied blind. The operations are applied to a
// copy and its betting replayed with hand.ts; when the replay refuses them the
// server is asked once to correct itself, and only a clean result goes into
// the draft, listed as change rows the player can undo in one tap.

import * as FileSystem from 'expo-file-system/legacy';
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
import { BOX, MEDIA_W, centredInSafe, fitSafe, layersOf, newLayerId, workDir, type HandDraft, type HandPlayer, type ReelLayer, type StampKind } from '@/lib/hand/store';
import { SAFE } from '@/lib/hand/platforms';
import { TEXT_FADES } from '@/lib/hand/autoedit';
import { densityOf } from '@/lib/hand/density';
import { soundsOf } from '@/lib/hand/autosound';
import { allKits, kitById } from '@/lib/hand/kits';
import { PRESETS, myStyles, preferredStyle } from '@/lib/hand/style';
import { endsOnCard, getCreator } from '@/lib/hand/creator';
import { endCardNow, type EndCardChange } from '@/lib/hand/end-card-chat';
import { withKit, withStyle } from '@/lib/replay/draft';

const CHAT_PATH = '/api/hand/chat';

/** One edit, as app/lib/hand-chat.ts on the server sends it: only the fields its `op` uses are set. */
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
    type?: ActionType;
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
    imageLook?: 'sticker' | 'picture';
    styleId?: string;
    kitId?: string;
    density?: number;
    soundLevel?: number;
    stamp?: StampKind;
    outro?: boolean;
    watermark?: boolean;
    clipVolume?: number;
    /** end-card: the change to the creator's end card (lib/hand/end-card-chat), applied to the profile by the sheet. */
    template?: EndCardChange['template'];
    cta?: string;
    line?: string;
    primary?: string;
    secondary?: string;
    art?: string;
    noArt?: boolean;
    handle?: string;
    duration?: number;
    anims?: EndCardChange['anims'];
    music?: string;
    musicVolume?: number;
    sounds?: EndCardChange['sounds'];
    clearSounds?: boolean;
    texts?: EndCardChange['texts'];
    clearTexts?: boolean;
    kit?: string;
    kitPieces?: string[];
    /** image: the drawing, saved on the phone, and its width ÷ height; set by drawImages, not the server. */
    uri?: string;
    aspect?: number;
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

/** The styles the chat may pick from: the built-in ones and the creator's own. */
const stylesForChat = () => [...PRESETS, ...myStyles()];

/** The reel as the chat sees it in the editor: its texts and images, and the look's settings. */
function reelSummary(d: HandDraft) {
    const dur = d.clip.duration || 1;
    const layers = layersOf(d);
    const span = (l: { from: number; to: number }) => ({ from: l.from, to: Math.min(l.to, dur) });
    return {
        texts: layers.flatMap((l) => (l.kind === 'text' ? [{ id: l.id, text: l.text, ...span(l), hook: !!d.hook && l.text === d.hook }] : [])),
        images: layers.flatMap((l) => (l.kind === 'image' || l.kind === 'gif'
            ? [{ id: l.id, label: l.label ?? (l.sticker ? `the style's ${l.sticker} sticker` : l.kind === 'gif' ? 'a GIF' : 'a photo'), ...span(l) }] : [])),
        styles: stylesForChat().map((x) => ({ id: x.id, name: x.name })),
        styleId: (d.style ?? preferredStyle()).id,
        kits: allKits().filter((k) => k.status === 'ready').map((k) => ({ id: k.id, name: k.name })),
        kitId: d.kitId ?? null,
        density: densityOf(d),
        soundLevel: soundsOf(d),
        stamp: d.stamp,
        outro: endsOnCard(d.outro, getCreator()),
        watermark: d.watermark,
        clipVolume: d.soundVolume ?? 1,
        endCard: endCardNow(getCreator(), endsOnCard(d.outro, getCreator())),
    };
}

/** What the server is told about the draft: the parts the chat may read or change. */
function summary(d: HandDraft, reel: boolean) {
    return {
        players: d.players.map((p) => ({ name: p.name, stack: p.stack, cards: p.cards, me: p.me, unknown: p.unknown })),
        blinds: { smallBlind: d.blinds.smallBlind, bigBlind: d.blinds.bigBlind, ante: d.blinds.ante, level: d.blinds.level },
        clipStartsOnFlop: d.clipStartsOnFlop,
        flopPot: d.flopPot,
        board: d.board,
        reveals: d.reveals,
        duration: d.clip.duration,
        actions: d.actions,
        ...(reel ? { reel: reelSummary(d) } : {}),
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

/** Where "top", "middle" and "bottom" put a text's or an image's top edge, as a fraction of the canvas. */
const TEXT_Y = { top: SAFE.top + 0.08, middle: 0.42, bottom: SAFE.bottom - 0.24 } as const;
const IMAGE_Y = { top: SAFE.top + 0.04, middle: 0.3, bottom: SAFE.bottom - 0.42 } as const;
/** How long a text or image the chat adds stays up when the player gives no time. */
const SHOW_FOR = 3;

/**
 * The draft with every operation applied in order, and what was wrong with any
 * of them. `relayout`: a kit change or "auto-edit" asks for the reel to be laid
 * out again (lib/hand/autoedit withAutoEdit), which the editor does.
 */
export function applyOps(d: HandDraft, ops: ChatOp[]): { next: HandDraft; problems: string[]; relayout: boolean } {
    const problems: string[] = [];
    let relayout = false;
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
            case 'text': {
                const text = o.text?.trim();
                if (!text) { problems.push('A text needs words.'); break; }
                const at = timing(x, o);
                if (!at) { problems.push(`A text's "until" has to come after its "from".`); break; }
                const layer: ReelLayer = { id: newLayerId(), kind: 'text', text, place: centredInSafe(BOX.hook, TEXT_Y[o.position ?? 'top'], fitSafe(BOX.hook)), ...at, ...TEXT_FADES };
                x = { ...x, layers: [...layersOf(x), layer] };
                break;
            }
            case 'edit-text': {
                const old = layersOf(x).find((l) => l.id === o.layer);
                if (!old || old.kind !== 'text') { problems.push(`There is no text ${o.layer}.`); break; }
                const at = o.from !== undefined || o.until !== undefined ? timing(x, { from: o.from ?? old.from, until: o.until ?? old.to }) : { from: old.from, to: old.to };
                if (!at) { problems.push(`A text's "until" has to come after its "from".`); break; }
                const text = o.text?.trim() || old.text;
                x = {
                    ...x,
                    layers: layersOf(x).map((l) => (l.id === old.id ? { ...old, text, ...at } : l)),
                    // The hook is the text that matches it: keep them matched.
                    ...(x.hook && old.text === x.hook ? { hook: text } : {}),
                };
                break;
            }
            case 'remove-layer':
                if (!layersOf(x).some((l) => l.id === o.layer && l.kind !== 'audio')) { problems.push(`There is no text or image ${o.layer}.`); break; }
                x = { ...x, layers: layersOf(x).filter((l) => l.id !== o.layer) };
                break;
            case 'image': {
                if (!o.prompt?.trim()) { problems.push('An image needs a prompt.'); break; }
                const at = timing(x, o);
                if (!at) { problems.push(`An image's "until" has to come after its "from".`); break; }
                // Checked before it is drawn; placed once drawImages has it on the phone.
                if (!o.uri) break;
                const w = MEDIA_W / 360;
                const layer: ReelLayer = {
                    id: newLayerId(), kind: 'image', uri: o.uri, aspect: o.aspect && o.aspect > 0 ? o.aspect : 1, label: o.prompt,
                    place: { x: (1 - w) / 2, y: IMAGE_Y[o.position ?? 'middle'], scale: 1 }, ...at,
                };
                x = { ...x, layers: [...layersOf(x), layer] };
                break;
            }
            case 'look': {
                if (o.styleId !== undefined) {
                    const style = stylesForChat().find((st) => st.id === o.styleId);
                    // On a table replay the style dresses the table too, not just the texts.
                    if (style) x = x.replay ? withStyle({ ...x, style }, style) : { ...x, style };
                    else problems.push(`There is no style ${o.styleId}.`);
                }
                if (o.kitId !== undefined) {
                    const kitId = o.kitId === 'none' ? null : o.kitId;
                    if (kitId && !kitById(kitId)) problems.push(`There is no kit ${o.kitId}.`);
                    // A replay has no plates or board to lay out again: the kit dresses its table.
                    else if (kitId !== (x.kitId ?? null)) {
                        if (x.replay) x = withKit(x, kitById(kitId));
                        else { x = { ...x, kitId }; relayout = true; }
                    }
                }
                const unit = (v: number) => Math.max(0, Math.min(1, v));
                if (o.density !== undefined) x = { ...x, density: unit(o.density) };
                if (o.soundLevel !== undefined) x = { ...x, sounds: unit(o.soundLevel) };
                if (o.stamp !== undefined) x = { ...x, stamp: o.stamp };
                if (o.outro !== undefined) x = { ...x, outro: o.outro };
                if (o.watermark !== undefined) x = { ...x, watermark: o.watermark };
                if (o.clipVolume !== undefined) x = { ...x, soundVolume: unit(o.clipVolume) };
                break;
            }
            case 'auto-edit':
                relayout = true;
                break;
            case 'end-card':
                // The card itself is the creator's profile, changed by the sheet; designing it turns it on here.
                x = { ...x, outro: true };
                break;
            case 'create-kit':
                // Started by the sheet (lib/hand/kits createKit); the kit goes on the reel once drawn.
                if (!o.prompt?.trim()) problems.push('A new style needs a description.');
                break;
        }
    }
    // The same card twice means one of them is wrong.
    const all = [...x.players.flatMap((p) => p.cards), ...x.board].filter((c): c is CardCode => !!c);
    const twice = all.filter((c, i) => all.indexOf(c) !== i);
    if (twice.length) problems.push(`The same card twice: ${[...new Set(twice)].join(', ')}.`);
    // Replay the betting exactly as the reel will.
    if (x.actions.length) problems.push(...playHand(setupOf(x), effectiveActions(x)).errors);
    return { next: x, problems, relayout };
}

/** A text's or image's span from the chat's from/until, inside the clip; null when it would end before it starts. */
function timing(d: HandDraft, o: { from?: number; until?: number }): { from: number; to: number } | null {
    const dur = d.clip.duration || SHOW_FOR;
    const from = Math.max(0, Math.min(o.from ?? 0, dur - 0.3));
    const to = Math.min(dur, o.until ?? from + SHOW_FOR);
    return to - from >= 0.3 ? { from: Math.round(from * 100) / 100, to: Math.round(to * 100) / 100 } : null;
}

type Reply = { ops: ChatOp[]; reply: string; question: boolean; headline?: string; choices?: string[]; suggestions?: string[] };

async function ask(d: HandDraft, turns: ChatTurn[], problems: string[], reel: boolean): Promise<Reply> {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${API_BASE_URL}${CHAT_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ draft: summary(d, reel), turns, lang, problems }),
    });
    if (res.status === 401) throw new Error(t.reel.read.signInAgain);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error(body?.error ?? t.hand.chat.failed);
    return body;
}

/**
 * One message: the server's answer, applied to a copy and checked, with one
 * correction if the replay refuses it. `reel`: opened in the editor, where the
 * chat may edit the reel too.
 */
export async function sendChat(d: HandDraft, turns: ChatTurn[], reel = false): Promise<ChatAnswer> {
    let answer = await ask(d, turns, [], reel);
    let tried = answer.ops.length ? applyOps(d, answer.ops) : null;
    if (tried?.problems.length) {
        answer = await ask(d, turns, tried.problems, reel);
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

const IMAGE_PATH = '/api/hand/image';

/**
 * Draws every image the answer asked for (Nano Banana, about fifteen seconds
 * each) and saves it with the draft, so its operation can be applied. An image
 * that can't be drawn is left out, and its reason given.
 */
export async function drawImages(d: HandDraft, ops: ChatOp[]): Promise<{ ops: ChatOp[]; failed: string[] }> {
    const failed: string[] = [];
    const out: ChatOp[] = [];
    const { data: { session } } = await supabase.auth.getSession();
    for (const o of ops) {
        if (o.op !== 'image' || o.uri) { out.push(o); continue; }
        try {
            const res = await fetch(`${API_BASE_URL}${IMAGE_PATH}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
                body: JSON.stringify({ description: o.prompt, look: o.imageLook ?? 'sticker', kitId: d.kitId ?? undefined }),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok || !body?.url) throw new Error(body?.error ?? t.hand.chat.drawFailed);
            const dir = `${workDir(d.id)}images/`;
            await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
            const uri = `${dir}${newLayerId()}.png`;
            await FileSystem.downloadAsync(body.url, uri);
            out.push({ ...o, uri, aspect: body.w && body.h ? body.w / body.h : 1 });
        } catch (e) {
            failed.push(e instanceof Error ? e.message : t.hand.chat.drawFailed);
        }
    }
    return { ops: out, failed };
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
    // The reel.
    const quote = (text: string) => `“${text}”`;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const onOff = (v: boolean) => (v ? w.on : w.off);
    for (const o of ops) {
        switch (o.op) {
            case 'text': if (o.text) rows.push({ title: w.text, detail: quote(o.text) }); break;
            case 'edit-text': {
                const was = layersOf(before).find((l) => l.id === o.layer);
                rows.push({ title: was?.kind === 'text' && before.hook && was.text === before.hook ? w.hook : w.text, detail: quote(o.text ?? (was?.kind === 'text' ? was.text : '')) });
                break;
            }
            case 'remove-layer': {
                const was = layersOf(before).find((l) => l.id === o.layer);
                rows.push({ title: w.removedLayer, detail: was?.kind === 'text' ? quote(was.text) : was && 'label' in was && was.label ? was.label : '' });
                break;
            }
            case 'image': if (o.uri) rows.push({ title: o.imageLook === 'picture' ? w.picture : w.sticker, detail: o.prompt ?? '' }); break;
            case 'look':
                if (o.styleId !== undefined) rows.push({ title: w.style, detail: after.style?.name ?? o.styleId });
                if (o.kitId !== undefined) rows.push({ title: w.kit, detail: o.kitId === 'none' ? w.noKit : kitById(o.kitId)?.name ?? o.kitId });
                if (o.density !== undefined) rows.push({ title: w.density, detail: pct(after.density ?? o.density) });
                if (o.soundLevel !== undefined) rows.push({ title: w.soundEffects, detail: pct(after.sounds ?? o.soundLevel) });
                if (o.stamp !== undefined) rows.push({ title: w.stamp, detail: poker.stamps[o.stamp] });
                if (o.outro !== undefined) rows.push({ title: w.endCard, detail: onOff(o.outro) });
                if (o.watermark !== undefined) rows.push({ title: w.watermark, detail: onOff(o.watermark) });
                if (o.clipVolume !== undefined) rows.push({ title: w.clipSound, detail: pct(after.soundVolume ?? o.clipVolume) });
                break;
            case 'auto-edit': rows.push({ title: w.autoEdit, detail: '' }); break;
        }
    }
    return rows;
}
