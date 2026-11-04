// lib/hand/store.ts
//
// The hand reel being made, kept in a module-level store rather than in route
// params: the read keeps running after "Leave it running" closes the reading
// screen, and every step of the flow (fix, players, betting, editor) edits the
// same draft. One draft at a time; starting a new clip replaces it.
//
// Seat 0 is always "me" — the reader's near hand, since the person filming is
// almost always the near player — and seat 1 the far hand. Players added for a
// multiway pot follow.

import { useSyncExternalStore } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import { normalizeStyle, preferredStyle, type ReelStyle } from '@/lib/hand/style';
import type { CardCode } from '@/lib/hand/equity';
import type { Action, Street } from '@/lib/hand/hand';

export interface Clip {
    /** file:// URI ffmpeg can read. */
    uri: string;
    duration: number;
    /** Photo-library URI for a thumbnail before frames exist (ph:// on iOS). */
    thumbUri?: string;
    /** When the clip was filmed, ms since epoch. */
    createdAt?: number;
}

/** The sampled frames, kept on disk for the editor's preview and timeline. */
export interface FrameSet {
    /** Directory with a trailing slash; files are f0001.jpg … */
    dir: string;
    fps: number;
    count: number;
}

export type ReadStep = 'sampling' | 'uploading' | 'overview' | 'board' | 'done' | 'error';

/** What /api/runout/read sends in its result line (see the backend route). */
export interface RunoutResult {
    near: (CardCode | null)[];
    far: (CardCode | null)[];
    board: (CardCode | null)[];
    sure: { near: boolean[]; far: boolean[]; board: boolean[] };
    reveals: Record<'flop' | 'turn' | 'river', { frame: number; t: number } | null>;
    startStreet: Street;
    shown: { near: { frame: number; t: number } | null; far: { frame: number; t: number } | null };
    flags: string[];
    notes: string[];
    equity: {
        streets: { street: Street; near: number; far: number }[];
        winner: 'near' | 'far' | 'split';
        nearHand: string;
        farHand: string;
    } | null;
}

export interface ReadState {
    step: ReadStep;
    /** When the read reached the server: from then on it finishes there even if the app is suspended. */
    requestedAt?: number;
    frameCount?: number;
    error?: string;
    result?: RunoutResult;
}

export interface HandPlayer {
    name: string;
    /** Chips at the start of the hand; null until known. */
    stack: number | null;
    cards: [CardCode | null, CardCode | null];
    /** Per card: false when the reader flagged it, until the user confirms it. */
    sure: [boolean, boolean];
    /** Mucked / never shown: the reel shows the hand face down and no equity. */
    unknown: boolean;
    me: boolean;
}

export type StampKind = 'none' | 'win' | 'eliminated' | 'win-eliminated' | 'doubled' | 'bad-beat' | 'cooler';

/** How the runout shows on the reel: the full card, a one-row strip, or nothing. */
export type OverlayStyle = 'card' | 'strip' | 'none';

/**
 * Top-left corner as a fraction of the 360×640 reel canvas, a scale from that
 * corner, and a rotation in degrees about the box's centre.
 */
export interface Placement { x: number; y: number; scale: number; rotation?: number }

export interface ReelLayout {
    overlay: OverlayStyle;
    /** Each style keeps its own spot, so switching back and forth doesn't lose a placement. */
    card: Placement;
    strip: Placement;
    hook: Placement;
}

export const DEFAULT_LAYOUT: ReelLayout = {
    overlay: 'card',
    card: { x: 14 / 360, y: 0.47, scale: 1 },
    strip: { x: 10 / 360, y: 0.77, scale: 1 },
    hook: { x: 24 / 360, y: 0.1, scale: 1 },
};

// ── Layers ────────────────────────────────────────────────────────────
//
// Everything placed on the reel is a layer with its own time span, as in
// CapCut: any number of texts, runout overlays (card or strip), photos, GIFs
// and extra sounds. Later layers draw on top. A runout overlay that should
// leave and come back is two runout layers (Split does that).

/** Seconds into the clip; `to` is exclusive. */
interface Span { id: string; from: number; to: number }

export type TextLook = ReelStyle['hook'];
export type TextLayer = Span & { kind: 'text'; text: string; place: Placement; /** Own look; unset follows the reel style. */ look?: TextLook };
export type RunoutLayer = Span & { kind: 'runout'; variant: 'card' | 'strip'; place: Placement };
type Media = Span & { uri: string; /** Width ÷ height. */ aspect: number; place: Placement };
export type ImageLayer = Media & { kind: 'image' };
export type GifLayer = Media & { kind: 'gif' };
export type AudioLayer = Span & {
    kind: 'audio';
    /** file:// URI of the extracted sound (m4a). */
    uri: string;
    name: string;
    /** Where in the sound the span starts, seconds. */
    offset: number;
    /** The sound's full length, which bounds trimming. */
    length: number;
    volume: number;
};
export type ReelLayer = TextLayer | RunoutLayer | ImageLayer | GifLayer | AudioLayer;
export type VisualLayer = Exclude<ReelLayer, AudioLayer>;

/** Shortest span a layer can be trimmed to. */
export const MIN_SPAN = 0.3;
/** A span's end before the clip's length is known: "to the end". Spans are read clamped to the clip. */
export const OPEN_END = 1e5;
/** Width of a photo or GIF before scaling, on the 360-wide canvas. */
export const MEDIA_W = 150;

export function newLayerId(): string {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * The draft's layers. Drafts made before layers existed had one hook and one
 * overlay style; they become a text and a runout layer over the whole clip.
 */
export function layersOf(d: HandDraft): ReelLayer[] {
    if (d.layers) return d.layers;
    const l = d.layout ?? DEFAULT_LAYOUT;
    const end = d.clip.duration > 0 ? d.clip.duration : OPEN_END;
    return [
        ...(d.hook ? [{ id: 'hook', kind: 'text' as const, text: d.hook, place: l.hook, from: 0, to: end }] : []),
        ...(l.overlay !== 'none' ? [{ id: 'runout', kind: 'runout' as const, variant: l.overlay, place: l[l.overlay], from: 0, to: end }] : []),
    ];
}

export function isVisual(l: ReelLayer): l is VisualLayer {
    return l.kind !== 'audio';
}

export const shownAt = (l: { from: number; to: number }, t: number) => t >= l.from - 0.001 && t < l.to;

/** Picks the first hook suggestion once, as a text layer at the top. */
export function withAutoHook(d: HandDraft, text: string): HandDraft {
    if (d.hook !== null) return d;
    if (!d.layers) return { ...d, hook: text };
    const layer: TextLayer = { id: newLayerId(), kind: 'text', text, place: DEFAULT_LAYOUT.hook, from: 0, to: d.clip.duration > 0 ? d.clip.duration : OPEN_END };
    return { ...d, hook: text, layers: [layer, ...d.layers] };
}

/** The stamp's span: from when the hand is decided (or `fallback`) to the end, unless moved. */
export function stampSpanOf(d: HandDraft, fallback: number): { from: number; to: number } {
    return d.stampSpan ?? { from: fallback, to: d.clip.duration || 1 };
}

/** The draft's style; drafts without one use the style picked last. */
export function styleOf(d: HandDraft): ReelStyle {
    return d.style ? normalizeStyle(d.style) : preferredStyle();
}

/** The draft's layout; drafts made before layouts existed get the defaults. */
export function layoutOf(d: HandDraft): ReelLayout {
    return d.layout ?? DEFAULT_LAYOUT;
}

export interface HandDraft {
    id: string;
    clip: Clip;
    frames: FrameSet | null;
    read: ReadState;
    players: HandPlayer[];
    board: (CardCode | null)[];
    boardSure: boolean[];
    /** Seconds into the clip when each street is face up. */
    reveals: { flop: number | null; turn: number | null; river: number | null };
    /** When the opponent's hand is first face up, if ever. */
    farShownAt: number | null;
    /** A face-up all-in runout, or a hand bet street by street. */
    kind: 'allin' | 'betting';
    blinds: { bigBlind: number | null; smallBlind: number | null; ante: number | null; level: number | null; fromLive: boolean };
    clipStartsOnFlop: boolean;
    /** Pot already in the middle when the clip starts on the flop with no preflop action entered. */
    flopPot: number | null;
    actions: Action[];
    /** False from the start of a read until its result has been looked at; the in-app banner shows until then. */
    readSeen?: boolean;
    /** The auto-picked hook; null until one is picked, so it is picked once. */
    hook: string | null;
    stamp: StampKind;
    /** When the stamp shows; unset, from the moment the hand is decided to the end. */
    stampSpan?: { from: number; to: number };
    watermark: boolean;
    /** Unset on drafts made before layers; see layersOf. */
    layers?: ReelLayer[];
    /** The clip's own sound, 0..1 (0 mutes it). */
    soundVolume?: number;
    /** Placements before layers; read only to migrate. */
    layout?: ReelLayout;
    /** A copy of the style the reel was made with; edits never change a saved style. */
    style?: ReelStyle;
    event: { name: string; location: string | null; meStackAt: string | null } | null;
}

// Kept on the global object in development, so a code reload doesn't throw away
// the hand being edited (and the read that produced it), and in a file, so it
// survives the app being closed while a read finishes on the server.
const g = globalThis as { __handDraft?: HandDraft | null };
let draft: HandDraft | null = __DEV__ ? g.__handDraft ?? null : null;
const listeners = new Set<() => void>();
const DRAFT_FILE = `${FileSystem.documentDirectory}hand-draft.json`;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = null;
        const write = draft
            ? FileSystem.writeAsStringAsync(DRAFT_FILE, JSON.stringify(draft))
            : FileSystem.deleteAsync(DRAFT_FILE, { idempotent: true });
        void write.catch(() => {});
    }, 400);
}

/** The draft saved by the last run, loaded once at start-up; a draft already in memory wins. */
export const draftRestored: Promise<void> = FileSystem.readAsStringAsync(DRAFT_FILE)
    .then((s) => {
        if (draft) return;
        draft = JSON.parse(s) as HandDraft;
        if (__DEV__) g.__handDraft = draft;
        emit();
    })
    .catch(() => {});

function emit() {
    listeners.forEach((l) => l());
}

export function getHandDraft(): HandDraft | null {
    return draft;
}

export function setHandDraft(next: HandDraft | null) {
    draft = next;
    if (__DEV__) g.__handDraft = next;
    save();
    emit();
}

/** Immutable update of the current draft; ignored when `id` is stale. */
export function updateHandDraft(fn: (d: HandDraft) => HandDraft, id?: string) {
    if (!draft || (id && draft.id !== id)) return;
    draft = fn(draft);
    if (__DEV__) g.__handDraft = draft;
    save();
    emit();
}

function subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
}

/** The current draft, re-rendering on every change. */
export function useHandDraft(): HandDraft | null {
    return useSyncExternalStore(subscribe, getHandDraft, getHandDraft);
}

export function newDraft(id: string, clip: Clip): HandDraft {
    return {
        id,
        clip,
        frames: null,
        read: { step: 'sampling' },
        players: [
            { name: 'You', stack: null, cards: [null, null], sure: [false, false], unknown: false, me: true },
            { name: 'Opponent', stack: null, cards: [null, null], sure: [false, false], unknown: false, me: false },
        ],
        board: [null, null, null, null, null],
        boardSure: [false, false, false, false, false],
        reveals: { flop: null, turn: null, river: null },
        farShownAt: null,
        kind: 'allin',
        blinds: { bigBlind: null, smallBlind: null, ante: null, level: null, fromLive: false },
        clipStartsOnFlop: false,
        flopPot: null,
        actions: [],
        hook: null,
        stamp: 'none',
        watermark: true,
        layout: DEFAULT_LAYOUT,
        style: preferredStyle(),
        event: null,
    };
}

/** Fold the reader's result into the draft. */
export function applyResult(d: HandDraft, r: RunoutResult): HandDraft {
    // A far hand that is never turned over can't be read; the reader has been seen
    // to fill it from board cards and call it sure. Leave it for the user instead.
    const farNeverShown = r.shown.far === null;
    const untimed = !r.reveals.flop && !r.reveals.turn && !r.reveals.river;
    const players = d.players.map((p, i) => {
        if (i > 1) return p;
        if (i === 1 && farNeverShown) return { ...p, cards: [null, null] as [CardCode | null, CardCode | null], sure: [false, false] as [boolean, boolean] };
        const cards = (i === 0 ? r.near : r.far).slice(0, 2) as [CardCode | null, CardCode | null];
        const sure = (i === 0 ? r.sure.near : r.sure.far).slice(0, 2).map((s, k) => s && !!cards[k]) as [boolean, boolean];
        return { ...p, cards, sure };
    });
    const farShownAt = r.shown.far?.t ?? null;
    const firstReveal = r.reveals.flop?.t ?? r.reveals.turn?.t ?? null;
    // Both hands face up before the flop lands (or from the first frame): an
    // all-in runout. A far hand shown only later was bet down to a showdown.
    const allin = farShownAt !== null && (firstReveal === null || farShownAt <= firstReveal + 0.5);
    return {
        ...d,
        players,
        board: r.board.slice(0, 5),
        // Cards read with no street timed: the reader could not see them dealt, so
        // their order is a guess (it has come back reversed). Have the user check it.
        boardSure: r.board.slice(0, 5).map((c, i) => !!c && !!r.sure.board[i] && !untimed),
        reveals: { flop: r.reveals.flop?.t ?? null, turn: r.reveals.turn?.t ?? null, river: r.reveals.river?.t ?? null },
        farShownAt,
        kind: allin ? 'allin' : 'betting',
        clipStartsOnFlop: r.startStreet !== 'preflop',
    };
}

/** Every card currently placed, for greying out in the picker. */
export function usedCards(d: HandDraft): Set<CardCode> {
    return new Set([...d.players.flatMap((p) => p.cards), ...d.board].filter((c): c is CardCode => !!c));
}

export type Slot = { kind: 'player'; seat: number; index: number } | { kind: 'board'; index: number };

export function slotCard(d: HandDraft, s: Slot): CardCode | null {
    return s.kind === 'board' ? d.board[s.index] : d.players[s.seat]?.cards[s.index] ?? null;
}

export function slotSure(d: HandDraft, s: Slot): boolean {
    return s.kind === 'board' ? d.boardSure[s.index] : d.players[s.seat]?.sure[s.index] ?? false;
}

/** Put `card` in a slot (confirming it). A card already elsewhere moves here. */
export function setSlot(d: HandDraft, s: Slot, card: CardCode | null): HandDraft {
    const strip = (c: CardCode | null) => (card && c === card ? null : c);
    let players = d.players.map((p) => ({ ...p, cards: p.cards.map(strip) as [CardCode | null, CardCode | null] }));
    let board = d.board.map(strip);
    const boardSure = [...d.boardSure];
    if (s.kind === 'board') {
        board = board.map((c, i) => (i === s.index ? card : c));
        boardSure[s.index] = !!card;
    } else {
        players = players.map((p, i) => {
            if (i !== s.seat) return p;
            const cards = [...p.cards] as [CardCode | null, CardCode | null];
            const sure = [...p.sure] as [boolean, boolean];
            cards[s.index] = card;
            sure[s.index] = !!card;
            return { ...p, cards, sure, unknown: false };
        });
    }
    return { ...d, players, board, boardSure };
}

/** Slots that still need the user: empty, or read but flagged. Unknown hands are skipped. */
export function problemSlots(d: HandDraft): Slot[] {
    const out: Slot[] = [];
    d.players.forEach((p, seat) => {
        if (p.unknown) return;
        p.cards.forEach((c, index) => { if (!c || !p.sure[index]) out.push({ kind: 'player', seat, index }); });
    });
    d.board.forEach((c, index) => { if (!c || !d.boardSure[index]) out.push({ kind: 'board', index }); });
    return out;
}

/** Initials for the avatar: "Kai V." → "KV". */
export function initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

const BOARD_NAME = ['flop card 1', 'flop card 2', 'flop card 3', 'turn', 'river'];

/** "Opponent · card 1", "Board · turn": the picker's title for a slot. */
export function slotTitle(d: HandDraft, s: Slot): string {
    if (s.kind === 'board') return `Board · ${BOARD_NAME[s.index]}`;
    const p = d.players[s.seat];
    return `${p.me ? 'You' : s.seat === 1 && p.name === 'Opponent' ? 'Opponent' : p.name} · card ${s.index + 1}`;
}

/**
 * Reveal times for board cards that are known but were never timed (a failed
 * read filled in by hand, or a street the reader missed), spread over the clip
 * in deal order so the user can drag them into place.
 */
export function withDefaultReveals(d: HandDraft): HandDraft {
    const dur = d.clip.duration;
    if (!(dur > 0)) return d;
    const r = { ...d.reveals };
    const want = { flop: d.board.slice(0, 3).some(Boolean), turn: !!d.board[3], river: !!d.board[4] };
    const guess = { flop: d.clipStartsOnFlop ? 0 : dur * 0.3, turn: dur * 0.55, river: dur * 0.8 };
    let changed = false;
    let floor = 0;
    for (const k of ['flop', 'turn', 'river'] as const) {
        if (r[k] === null && want[k]) { r[k] = Math.max(guess[k], floor); changed = true; }
        if (r[k] !== null) floor = r[k]! + 0.5;
    }
    return changed ? { ...d, reveals: r } : d;
}
