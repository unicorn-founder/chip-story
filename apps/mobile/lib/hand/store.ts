// lib/hand/store.ts
//
// The hand reels being made, kept in a module-level store rather than in route
// params: the read keeps running after "Leave it running" closes the reading
// screen, and every step of the flow (fix, players, betting, editor) edits the
// current draft. Every hand is a saved draft until it is deleted; Events lists
// them.
//
// Seat 0 is always "me" — the reader's near hand, since the person filming is
// almost always the near player — and seat 1 the far hand. Players added for a
// multiway pot follow.

import { useSyncExternalStore } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import { normalizeStyle, preferredStyle, type ReelStyle } from '@/lib/hand/style';
import { SAFE } from '@/lib/hand/platforms';
import type { CardCode } from '@/lib/hand/equity';
import type { Action, Street } from '@/lib/hand/hand';
import { t } from '@/lib/i18n';
import type { ReplayDoc } from '@/lib/replay/web/replay';
import { poker } from '@/lib/i18n/poker';

export interface Clip {
    /** file:// URI ffmpeg can read. */
    uri: string;
    duration: number;
    /** Photo-library URI for a thumbnail before frames exist (ph:// on iOS). */
    thumbUri?: string;
    /** When the clip was filmed, ms since epoch. */
    createdAt?: number;
    /** Its copy in Storage (lib/hand/clip-upload.ts); unset until that starts. */
    upload?: ClipUpload;
}

export interface ClipUpload {
    state: 'encoding' | 'uploading' | 'done' | 'failed';
    /** Tries so far, interrupted ones included; it stops after a few. */
    attempts: number;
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
    /** Further face-up hands (a three-way all-in), seats 2 and up. Unset from a backend before multiway. */
    others?: { cards: (CardCode | null)[]; sure: boolean[]; shown: { frame: number; t: number } | null }[];
    /** False when none of the hands is the filmer's (filmed from the rail or by the dealer): near and far
     *  are then just the first two hands found. Unset from a backend before this, which means true. */
    hero?: boolean;
    flags: string[];
    notes: string[];
    equity: {
        streets: { street: Street; near: number; far: number; others?: number[] }[];
        winner: 'near' | 'far' | 'split' | 'other';
        nearHand: string;
        farHand: string;
    } | null;
}

export interface ReadState {
    step: ReadStep;
    /** Set once a read has been started again by itself after a dropped connection: it only does that once. */
    retried?: boolean;
    /** When the read began, ms since epoch: the reading screen shows the time since. */
    startedAt?: number;
    /** When the read was sent. With no answer yet it may still have reached the server (the app was suspended waiting). */
    sentAt?: number;
    /** When the read reached the server: from then on it finishes there even if the app is suspended. */
    requestedAt?: number;
    /** The server was asked to push when it's done (lib/push.ts); then no local notification. */
    push?: boolean;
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

/**
 * Box widths before scaling on the 360-wide canvas (components/hand/reel-overlay's PART_W), and
 * the strip's height. The separate style's plates and board are the web studio's at a third of its
 * 1080-wide frame (apps/web lib/reel/render.ts PLATE, RUNOUT): one plate per seat, stacked.
 */
export const BOX = {
    hook: 312, card: 332, strip: 340, stripH: 64,
    plates: 804 / 3, plateH: 148 / 3, plateGap: 18 / 3, board: 624 / 3, boardH: 194 / 3,
} as const;
const CW = 360, CH = 640;

/** The separate style's plates stacked from this height, its board centred on that one: where the web draws them. */
const PLATES_TOP = 250 / 1920, BOARD_CY = 0.675;
/** Where the separate style's plates and board go until moved, as on the web. */
export const PLATES_AT: Placement = { x: (CW - BOX.plates) / 2 / CW, y: PLATES_TOP, scale: 1 };
export const BOARD_AT: Placement = { x: (CW - BOX.board) / 2 / CW, y: BOARD_CY - BOX.boardH / 2 / CH, scale: 1 };

/** The scale at which a box `w` wide fits across the safe area (lib/hand/platforms). */
export const fitSafe = (w: number, want = 1) => Math.min(want, ((SAFE.right - SAFE.left) * CW) / w);
/** A box `w` wide at `scale`, centred across the safe area. */
export const centredInSafe = (w: number, y: number, scale: number): Placement => ({ x: (SAFE.left + SAFE.right) / 2 - (w * scale) / CW / 2, y, scale });

/**
 * Where each part goes until moved: inside the area every platform's UI leaves
 * clear — the strip on its lower edge, the card above it, new text near the top.
 */
export const DEFAULT_LAYOUT: ReelLayout = {
    overlay: 'card',
    card: { x: SAFE.left, y: 0.3, scale: fitSafe(BOX.card) },
    strip: { x: SAFE.left, y: SAFE.bottom - (BOX.stripH * fitSafe(BOX.strip)) / CH, scale: fitSafe(BOX.strip) },
    hook: centredInSafe(BOX.hook, SAFE.top + 0.08, fitSafe(BOX.hook)),
};

// ── Layers ────────────────────────────────────────────────────────────
//
// Everything placed on the reel is a layer with its own time span, as in
// CapCut: any number of texts, runout overlays (card or strip), photos, GIFs
// and extra sounds. Later layers draw on top. A runout overlay that should
// leave and come back is two runout layers (Split does that).

/**
 * How a layer grows and shrinks with How busy (lib/hand/density.ts): its box at
 * scale 1 on the canvas, and the point of it that stays put, as fractions.
 */
export interface Grow { w: number; h: number; ax: number; ay: number }

/** Seconds into the clip; `to` is exclusive. */
interface Span {
    id: string; from: number; to: number;
    /** 0..1: shown while How busy is at least 1 − priority. Unset always shows. */
    priority?: number;
    /** A one-off callout: on screen for less of its span the calmer the reel. */
    callout?: boolean;
    grow?: Grow;
    /** The part of a style kit's layout this layer is (lib/hand/autoedit.ts); switching kits replaces these. */
    kitPart?: string;
    /**
     * Made from a web studio layer (lib/sync/from-web.ts): which one (and any it
     * absorbed, `with`), and this layer's fingerprint as made, so the web gets its
     * own layer back when this one wasn't edited here.
     */
    peer?: { id: string; sig: string; with?: string[] };
}

export type TextLook = ReelStyle['hook'];
/** Seconds a layer takes to fade in after it appears and out before it goes; unset or 0 is no fade. */
export interface Fades { fadeIn?: number; fadeOut?: number }
export type TextLayer = Span & Fades & {
    kind: 'text'; text: string; place: Placement; /** Own look; unset follows the reel style. */ look?: TextLook;
    /** With a style kit, drawn in the kit's callout bubble instead of a box. */
    bubble?: 'check' | 'bet' | 'allin';
};
/** `board` is a style kit's board plate; without a kit it draws as the strip. */
export type RunoutLayer = Span & Fades & { kind: 'runout'; variant: 'card' | 'strip' | 'board'; place: Placement };
/** A style kit's player plates, one per player, stacked. */
export type PlayersLayer = Span & Fades & { kind: 'players'; place: Placement };
type Media = Span & Fades & {
    uri: string; /** Width ÷ height. */ aspect: number; place: Placement;
    /** A style kit's sticker by name, drawn from the reel's kit instead of `uri`. */
    sticker?: string;
    /** What a drawing the hand chat made shows, so the chat can refer to it later. */
    label?: string;
};
export type ImageLayer = Media & { kind: 'image' };
export type GifLayer = Media & { kind: 'gif' };
/** The creator's avatar and @handle, with their platforms under it; a copy of the profile when it was placed. */
export type BadgeLayer = Span & Fades & {
    kind: 'badge'; handle: string; avatar: string | null; platforms: string; place: Placement;
    /** The line under the handle: the creator's secondary colour. */
    accent?: string;
};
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
    /**
     * Placed by auto edit for this moment of the hand (lib/hand/autosound.ts):
     * 'flop', 'swing', 'result'… Laid out again whenever the hand changes, and
     * played as the reel's Sounds level allows (its `priority`).
     */
    auto?: string;
    /**
     * How the export mixes it (lib/hand/video composite): an effect backs off
     * under the clip's voices, a voice-over is a voice, music sits underneath.
     * Unset on sounds added before roles; see roleOf.
     */
    role?: 'fx' | 'voice' | 'music';
    /**
     * A voice-over's words as heard, seconds into the sound (backend
     * app/lib/voice.ts): drawn as subtitles while the layer plays
     * (lib/hand/captions.ts). They move and trim with the sound, since they're
     * part of it. The web's sound.words.
     */
    words?: { text: string; from: number; to: number }[];
    /** Subtitles off for these words; unset or true shows them. */
    captions?: boolean;
    /** The subtitles' centre as fractions of the canvas once moved (the web's layer x and y); unset, where they go by default. */
    captionAt?: { x: number; y: number };
};
export type ReelLayer = TextLayer | RunoutLayer | PlayersLayer | ImageLayer | GifLayer | BadgeLayer | AudioLayer;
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

/** Longest fade either way, in seconds. */
export const MAX_FADE = 2;

/** A layer's fades, each held to half its span so a fade in and out never overlap. */
export function fadesOf(l: { from: number; to: number } & Fades, end: number): { fadeIn: number; fadeOut: number } {
    const half = Math.max(0, (Math.min(l.to, end) - l.from) / 2);
    return { fadeIn: Math.min(l.fadeIn ?? 0, half), fadeOut: Math.min(l.fadeOut ?? 0, half) };
}

/** How faded-in a layer is at `t`, 0..1: 1 without fades and between them. */
export function fadeAlpha(l: { from: number; to: number } & Fades, t: number, end: number): number {
    const { fadeIn, fadeOut } = fadesOf(l, end);
    const to = Math.min(l.to, end);
    const a = fadeIn > 0 ? (t - l.from) / fadeIn : 1;
    const b = fadeOut > 0 ? (to - t) / fadeOut : 1;
    return Math.max(0, Math.min(1, a, b));
}

export const hasFade = (l: Fades) => (l.fadeIn ?? 0) > 0 || (l.fadeOut ?? 0) > 0;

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
    /** Last change, ms since epoch: Events lists drafts by it. Set by the store. */
    updatedAt?: number;
    /** False from the start of a read until its result has been looked at; the in-app banner shows until then. */
    readSeen?: boolean;
    /** The auto-picked hook; null until one is picked, so it is picked once. */
    hook: string | null;
    /** Set once auto edit has laid the reel out (lib/hand/autoedit.ts): it never runs by itself again. */
    autoEdited?: boolean;
    /** The end card after the clip; unset, shown whenever there is a creator profile. */
    outro?: boolean;
    stamp: StampKind;
    /** When the stamp shows; unset, from the moment the hand is decided to the end. */
    stampSpan?: { from: number; to: number };
    watermark: boolean;
    /**
     * The Ready sheet's "Let Poker Creator feature this hand" switch, and when it
     * was last set; unset until the sheet has shown (lib/hand/clip-upload.ts).
     */
    feature?: { ok: boolean; at: number };
    /** Unset on drafts made before layers; see layersOf. */
    layers?: ReelLayer[];
    /** The clip's own sound, 0..1 (0 mutes it). */
    soundVolume?: number;
    /** Placements before layers; read only to migrate. */
    layout?: ReelLayout;
    /** A copy of the style the reel was made with; edits never change a saved style. */
    style?: ReelStyle;
    /** The style kit the reel is drawn in (lib/hand/kits.ts); unset or null uses the style above. */
    kitId?: string | null;
    /** How busy, 0..1 (lib/hand/density.ts); unset uses the creator's default. */
    density?: number;
    /** How many sound effects play, 0..1 (lib/hand/autosound.ts); unset uses the creator's default. */
    sounds?: number;
    /**
     * The clip's loudness every 0.1 s, in dB (lib/hand/video analyzeLoudness):
     * where the players shout or cheer, which auto sounds keep clear of. Empty
     * for a clip without sound; unset until measured.
     */
    loudness?: number[];
    /** The live event the hand was filmed at; `id` is unset on drafts made before the timeline (matched by name then). */
    event: { id?: string; name: string; location: string | null; meStackAt: string | null } | null;
    /** The reel's name in the web studio's library; unset, the web names it from the hook (lib/sync/reels.ts). */
    title?: string;
    /** The export in Storage (reel-exports), once uploaded (lib/sync/reels.ts uploadExport). */
    export?: { path: string; at: number };
    /**
     * Pulled from the account (lib/sync/reels.ts): the clip in hand-clips this
     * draft's clip is downloaded from when its file isn't on this phone yet.
     */
    remoteClip?: string;
    /**
     * A still of the clip in chip-photos (a public URL), for the reel's preview in
     * both apps' lists: the web makes one when it uploads, this phone when it first
     * pushes a draft it read (lib/sync/reels.ts).
     */
    poster?: string;
    /**
     * A reel made in the web studio, listed here as it is there. The phone
     * can't edit it yet; its export can be watched (lib/sync/reels.ts).
     */
    origin?: 'web';
    web?: { exportPath: string | null };
    /** Made from a web reel (lib/sync/from-web.ts): what only the web has, kept for the way back (WebBase). */
    webBase?: unknown;
    /**
     * A table replay in place of a clip (lib/replay/draft.ts): the hand told in
     * words, drawn as a table by the web's renderer under the reel's layers.
     * The clip is then virtual (no file, the replay's length).
     */
    replay?: ReplayDoc;
    /**
     * The reel's sound effects all together (lib/hand/sound-levels): 1 as made,
     * up to 1.5, 0 silent. A replay keeps its own in `replay.volume`, which the
     * web reads too.
     */
    fxVolume?: number;
    /** Auto sounds made louder or quieter one by one, by id (they're laid out again often; this stays). */
    soundGains?: Record<string, number>;
}

// Every hand reel is a draft, kept until it's deleted: in memory, on the global
// object in development (so a code reload doesn't throw it away), and one JSON
// file each, so drafts survive the app being closed — also while a read finishes
// on the server. One draft is "current": the one the flow and the editor work on.
// A read updates its own draft even after another one has been opened.
const g = globalThis as { __handDrafts?: Record<string, HandDraft>; __handCurrent?: string | null };
const drafts: Record<string, HandDraft> = __DEV__ ? g.__handDrafts ?? {} : {};
let currentId: string | null = __DEV__ ? g.__handCurrent ?? null : null;
if (__DEV__) g.__handDrafts = drafts;
const listeners = new Set<() => void>();
/** Told the id of every draft changed or deleted on the phone (lib/sync/reels.ts), not of one pulled from the account. */
const editListeners = new Set<(id: string, deleted: boolean) => void>();
const edited = (id: string, deleted = false) => editListeners.forEach((l) => l(id, deleted));

/** Calls `fn` with each draft changed or deleted on the phone; not after a pull. */
export function onDraftEdited(fn: (id: string, deleted: boolean) => void): () => void {
    editListeners.add(fn);
    return () => { editListeners.delete(fn); };
}

const DRAFT_DIR = `${FileSystem.documentDirectory}hand-drafts/`;
const CURRENT_FILE = `${DRAFT_DIR}current`;
/** Before drafts, the one hand in progress lived here; it is moved into DRAFT_DIR once. */
const LEGACY_FILE = `${FileSystem.documentDirectory}hand-draft.json`;
/** The clips of drafts, copied out of Photos (the app may read a Photos file only right after it was picked). */
export const CLIP_DIR = `${FileSystem.documentDirectory}hand-clips/`;

/** Working directory for one draft: frames, mosaic, overlay PNGs, the export. Caches: iOS may clear it. */
export function workDir(id: string): string {
    return `${FileSystem.cacheDirectory}hand-reel/${id}/`;
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
function save(id: string) {
    clearTimeout(saveTimers.get(id));
    saveTimers.set(id, setTimeout(() => {
        saveTimers.delete(id);
        const d = drafts[id];
        if (!d) return;
        void FileSystem.makeDirectoryAsync(DRAFT_DIR, { intermediates: true })
            .then(() => FileSystem.writeAsStringAsync(`${DRAFT_DIR}${id}.json`, JSON.stringify(d)))
            .catch(() => {});
    }, 400));
}
function saveCurrent() {
    void FileSystem.makeDirectoryAsync(DRAFT_DIR, { intermediates: true })
        .then(() => (currentId ? FileSystem.writeAsStringAsync(CURRENT_FILE, currentId) : FileSystem.deleteAsync(CURRENT_FILE, { idempotent: true })))
        .catch(() => {});
}

/** The drafts saved by earlier runs, loaded once at start-up; drafts already in memory win. */
/**
 * File URIs in saved JSON, moved to this install's container. iOS gives an app a
 * new container path on every update (and on a reinstall), so a draft's clip,
 * frames, sounds and photos — saved as absolute file:// URIs — would point at a
 * folder that no longer exists. The files themselves moved with the app.
 */
export function rebaseFiles(json: string): string {
    const here = (FileSystem.documentDirectory ?? '').replace(/Documents\/$/, '');
    if (!here) return json;
    return json.replace(/file:\/\/[^"]*?\/Data\/Application\/[0-9A-Fa-f-]{36}\//g, here);
}

export const draftRestored: Promise<void> = (async () => {
    try {
        const legacy = await FileSystem.readAsStringAsync(LEGACY_FILE).catch(() => null);
        if (legacy) {
            const d = JSON.parse(legacy) as HandDraft;
            await FileSystem.makeDirectoryAsync(DRAFT_DIR, { intermediates: true });
            await FileSystem.writeAsStringAsync(`${DRAFT_DIR}${d.id}.json`, legacy);
            await FileSystem.writeAsStringAsync(CURRENT_FILE, d.id);
            await FileSystem.deleteAsync(LEGACY_FILE, { idempotent: true });
        }
        const files = await FileSystem.readDirectoryAsync(DRAFT_DIR).catch(() => [] as string[]);
        for (const f of files) {
            if (!f.endsWith('.json')) continue;
            const id = f.slice(0, -5);
            if (drafts[id]) continue;
            try { drafts[id] = JSON.parse(rebaseFiles(await FileSystem.readAsStringAsync(`${DRAFT_DIR}${f}`))) as HandDraft; } catch { /* a broken file is skipped */ }
        }
        if (!currentId) {
            const id = await FileSystem.readAsStringAsync(CURRENT_FILE).catch(() => null);
            if (id && drafts[id]) currentId = id;
        }
        if (__DEV__) g.__handCurrent = currentId;
        emit();
    } catch {
        // Nothing saved yet.
    }
})();

let listCache: HandDraft[] = [];
function emit() {
    listCache = Object.values(drafts).sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0));
    listeners.forEach((l) => l());
}

/** The draft being worked on. */
export function getHandDraft(): HandDraft | null {
    return currentId ? drafts[currentId] ?? null : null;
}

/** Every draft, most recently changed first. */
export function allDrafts(): HandDraft[] {
    return listCache;
}

/** Any draft, current or not. */
export function getDraft(id: string): HandDraft | null {
    return drafts[id] ?? null;
}

/** Makes `next` the current draft (a new hand keeps the others); null leaves none current. */
export function setHandDraft(next: HandDraft | null) {
    if (next) {
        drafts[next.id] = { ...next, updatedAt: Date.now() };
        save(next.id);
    }
    currentId = next?.id ?? null;
    if (__DEV__) g.__handCurrent = currentId;
    saveCurrent();
    emit();
    if (next) edited(next.id);
}

/**
 * Immutable update of a draft: `id`'s, or the current one. An update that
 * returns the draft unchanged (the editor's "only if not yet" checks) is no
 * edit: it isn't saved, and sync doesn't push it.
 */
export function updateHandDraft(fn: (d: HandDraft) => HandDraft, id?: string) {
    const target = id ?? currentId;
    const d = target ? drafts[target] : null;
    if (!d) return;
    const next = fn(d);
    if (next === d) return;
    drafts[d.id] = { ...next, updatedAt: Date.now() };
    save(d.id);
    emit();
    edited(d.id);
}

/** Picks a saved draft up again: it becomes the current one. */
export function openDraft(id: string): HandDraft | null {
    const d = drafts[id];
    if (!d) return null;
    currentId = id;
    if (__DEV__) g.__handCurrent = currentId;
    saveCurrent();
    emit();
    return d;
}

/** Deletes a draft with its file, its copy of the clip and its working files. */
export function deleteDraft(id: string) {
    removeDraft(id);
    edited(id, true);
}

/** A draft as pulled from the account (lib/sync/reels.ts): kept, not pushed back. */
export function putSyncedDraft(d: HandDraft) {
    drafts[d.id] = d;
    save(d.id);
    emit();
}

/** A draft deleted elsewhere (lib/sync/reels.ts): gone here too, not pushed back. */
export function removeSyncedDraft(id: string) {
    if (drafts[id]) removeDraft(id);
}

function removeDraft(id: string) {
    const d = drafts[id];
    delete drafts[id];
    clearTimeout(saveTimers.get(id));
    if (currentId === id) { currentId = null; if (__DEV__) g.__handCurrent = null; saveCurrent(); }
    void FileSystem.deleteAsync(`${DRAFT_DIR}${id}.json`, { idempotent: true }).catch(() => {});
    void FileSystem.deleteAsync(workDir(id), { idempotent: true }).catch(() => {});
    if (d?.clip.uri.startsWith(CLIP_DIR)) void FileSystem.deleteAsync(d.clip.uri, { idempotent: true }).catch(() => {});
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

/** One draft by id, re-rendering on every change. */
export function useDraft(id: string): HandDraft | null {
    return useSyncExternalStore(subscribe, () => getDraft(id), () => getDraft(id));
}

/** Every saved draft, most recently changed first. */
export function useHandDrafts(): HandDraft[] {
    return useSyncExternalStore(subscribe, () => listCache, () => listCache);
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
    // Seats 2 and up are the further hands the reader found, in its order; a
    // seat it found no hand for keeps what the user gave it.
    const read = [
        { cards: r.near, sure: r.sure.near },
        farNeverShown ? { cards: [null, null], sure: [false, false] } : { cards: r.far, sure: r.sure.far },
        ...(r.others ?? []),
    ];
    const seats = Math.max(d.players.length, read.length);
    // Filmed from the rail: seat 0 holds the first hand found, not the user's,
    // so it is no longer "You" and the default "Opponent" becomes a plain seat.
    const rail = r.hero === false;
    const players = Array.from({ length: seats }, (_, i): HandPlayer => {
        let p = d.players[i] ?? { name: `Player ${i + 1}`, stack: null, cards: [null, null], sure: [false, false], unknown: false, me: false };
        if (rail && (p.me || (i === 1 && p.name === 'Opponent'))) p = { ...p, name: `Player ${i + 1}`, me: false };
        const got = read[i];
        if (!got) return p;
        const cards = got.cards.slice(0, 2) as [CardCode | null, CardCode | null];
        const sure = got.sure.slice(0, 2).map((s, k) => s && !!cards[k]) as [boolean, boolean];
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

/**
 * A seat's name as the reel and the picker show it: the creator's own seat as
 * "You", and the names a draft starts with ('Opponent', 'Player 3') in the
 * app's language. Those stay English in the draft, since code compares them;
 * a name the user typed shows as typed.
 */
export function seatName(p: HandPlayer): string {
    if (p.me) return poker.you;
    if (p.name === 'Opponent') return t.reel.overlay.opponent;
    const n = /^Player (\d+)$/.exec(p.name);
    return n ? t.reel.overlay.player(Number(n[1])) : p.name;
}

/** "Opponent · card 1", "Board · turn": the picker's title for a slot, in the app's language. */
export function slotTitle(d: HandDraft, s: Slot): string {
    const w = t.reel.slot;
    if (s.kind === 'board') return w.title(w.board, s.index < 3 ? w.flopCard(s.index + 1) : s.index === 3 ? w.turn : w.river);
    return w.title(seatName(d.players[s.seat]), w.card(s.index + 1));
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
