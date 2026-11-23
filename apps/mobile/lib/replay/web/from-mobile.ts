// GENERATED from apps/web/src/lib/reel/from-mobile.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/from-mobile.ts
//
// A hand reel saved by the phone, made editable on the web. The phone keeps
// its drafts in reel_drafts in its own model (doc_format 'mobile-1': apps/mobile
// lib/hand/store.ts HandDraft, pushed by lib/sync/reels.ts): the hand as the
// creator corrected it (players, board, reveal times, actions, the stamp) and
// layers placed the phone's way, top-left on a 360×640 canvas with a scale.
// This turns that into the web's read and ReelDoc; when the web saves, the row
// becomes 'web-1', and the phone turns it back (apps/mobile lib/sync/from-web.ts).
//
// The overlays match one to one where both apps have them: the phone's strip
// is the web's strip, its separate style (a players layer and the board alone)
// is the web's plates and board, each where it was or, unmoved, where the web
// puts it. The phone's card, which only it has, is the web's plates and board.
// Its stamp and actions are the web's stamp and action layers, its handle badge
// is the web profile's. To keep round trips from wearing a reel down:
//
//   - Each layer made here carries `peer`: the id of the phone layer it came
//     from and a fingerprint of the layer as made (layerSig). Going back, a
//     layer whose fingerprint still matches wasn't touched, and the phone gets
//     its own layer back exactly; only edited layers are converted.
//   - What only the phone has (blinds, stacks, the feature switch, its layers
//     the web can't show) rides along in `doc.phone`, and what only the web has
//     rides along in the phone's `webBase` the same way.
//
// Positions: the phone's canvas is the web's frame at a third of the size.
// Pure: no React, no DOM. layerSig must stay byte-for-byte the phone's.

import { firstDoc } from './hand';
import type { ActionMove, AutoCue, CardCode, KitPart, ReadResult, ReelDoc, ReelLayer, Street } from './types';
import { replaySounds, type ReplayDoc } from './replay';

// ── The phone's model (the parts read here) ───────────────────────────

interface Placement { x: number; y: number; scale: number; rotation?: number }
interface PhoneLayer {
    id: string; kind: 'text' | 'runout' | 'players' | 'image' | 'gif' | 'badge' | 'audio';
    from: number; to: number; priority?: number; callout?: boolean; kitPart?: string; fadeIn?: number; fadeOut?: number;
    text?: string; place?: Placement; look?: { bg?: string }; bubble?: 'check' | 'bet' | 'allin';
    variant?: 'card' | 'strip' | 'board';
    uri?: string; aspect?: number; sticker?: string; label?: string;
    name?: string; offset?: number; length?: number; volume?: number; auto?: string; role?: 'fx' | 'voice' | 'music';
    words?: { text: string; from: number; to: number }[]; captions?: boolean; captionAt?: { x: number; y: number };
    peer?: Peer;
}
interface PhoneAction { street: Street; seat: number; type: 'post' | 'check' | 'bet' | 'call' | 'raise' | 'allin' | 'fold'; to?: number; t?: number }
export interface PhoneDraft {
    players?: { name: string; cards: (CardCode | null)[]; sure?: boolean[]; unknown?: boolean; me?: boolean; stack?: number | null }[];
    board?: (CardCode | null)[];
    boardSure?: boolean[];
    reveals?: { flop: number | null; turn: number | null; river: number | null };
    farShownAt?: number | null;
    clipStartsOnFlop?: boolean;
    hook?: string | null;
    layers?: PhoneLayer[];
    actions?: PhoneAction[];
    stamp?: string;
    stampSpan?: { from: number; to: number };
    outro?: boolean;
    watermark?: boolean;
    feature?: { ok: boolean; at: number };
    style?: ReelDoc['style'];
    kitId?: string | null;
    density?: number;
    sounds?: number;
    soundVolume?: number;
    loudness?: number[];
    poster?: string;
    clip?: { duration?: number };
    /**
     * A table replay told on the phone: the web's own model, drawn where a clip
     * would be. Its sounds aren't in `layers` (the phone lays them out from it);
     * they're laid out here the web's way, as replay-doc.ts withReplay does.
     */
    replay?: ReplayDoc;
    /** The web reel this draft was made from on the phone, kept for the way back (WebBase). */
    webBase?: unknown;
}

/** Which layer of the other app's a converted layer came from (and any it absorbed, `with`), and its fingerprint as made. */
export interface Peer { id: string; sig: string; with?: string[] }

// ── Fingerprints (the same function on the phone) ─────────────────────

function stable(v: unknown): string {
    if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
    if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
    }
    return JSON.stringify(v) ?? 'null';
}

/** A layer's fingerprint, without its `peer`: FNV-1a over its sorted JSON. */
export function layerSig(layer: object): string {
    const rest: Record<string, unknown> = { ...layer };
    delete rest.peer;
    const s = stable(rest);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
}

const withPeer = <T extends object>(l: T, id: string): T & { peer: Peer } => ({ ...l, peer: { id, sig: layerSig(l) } });

// ── Geometry ──────────────────────────────────────────────────────────

const CW = 360, CH = 640;
/**
 * Box widths on the phone's canvas at scale 1 (apps/mobile components/hand/reel-overlay PART_W, store MEDIA_W).
 * `plates` and `runout` are the separate style's, the web's own at a third (render.ts PLATE, RUNOUT).
 */
const PHONE_W = { hook: 312, card: 332, strip: 340, board: 848 / 3, players: 560 / 3, bubble: 540 / 3, media: 150, plates: 804 / 3, runout: 624 / 3 } as const;
/** Heights at scale 1, for finding a box's centre (rough for the hook, card and kit pieces). */
const PHONE_H = { hook: 56, card: 200, strip: 64, board: 110, players: 150, bubble: 70, plate: 148 / 3, plateGap: 18 / 3, runout: 194 / 3 } as const;
/** The multiway strip's extra row of hands (apps/mobile lib/hand/autoedit.ts STRIP_HANDS_ROW). */
const STRIP_HANDS_ROW = 28;
/** Where the phone puts the separate style's plates and board (apps/mobile lib/hand/store.ts PLATES_AT, BOARD_AT): the web's own spots. */
const PHONE_AT = {
    plates: { x: (CW - PHONE_W.plates) / 2 / CW, y: 250 / 1920 },
    runout: { x: (CW - PHONE_W.runout) / 2 / CW, y: 0.675 - PHONE_H.runout / 2 / CH },
};
const unmoved = (p: Placement, at: { x: number; y: number }) => Math.abs(p.x - at.x) < 1e-3 && Math.abs(p.y - at.y) < 1e-3;
const platesH = (seats: number) => seats * PHONE_H.plate + (seats - 1) * PHONE_H.plateGap;
/** The phone's hook type: 28 px on its canvas, so 84 px on the web's frame at scale 1. */
const HOOK_PX = 84;

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const centre = (p: Placement, w: number, h: number) => ({ x: r4(p.x + (w * p.scale) / CW / 2), y: r4(p.y + (h * p.scale) / CH / 2) });

const STAMP_TEXT: Record<string, string> = {
    win: 'WIN', eliminated: 'ELIMINATED', 'win-eliminated': 'WIN + ELIMINATED', doubled: 'DOUBLED UP', 'bad-beat': 'BAD BEAT', cooler: 'COOLER',
};
const MOVE: Record<PhoneAction['type'], ActionMove | null> = { post: null, check: 'check', bet: 'bet', call: 'call', raise: 'raise', allin: 'all-in', fold: 'fold' };
const CUES: AutoCue[] = ['hook', 'shown', 'flop', 'turn', 'river', 'sweat', 'swing', 'result', 'outro'];
const KIT_PARTS: KitPart[] = ['board', 'nameplate', 'check', 'bet', 'allin', 'mascot', 'cardBack', 'cutaway', 'sticker'];
/** How long an action callout shows when the phone gave only its moment. */
const ACTION_SECONDS = 2.5;

// ── The hand ──────────────────────────────────────────────────────────

/** The phone's corrected hand as a read, with the backend's equity when there was one. */
export function phoneRead(doc: PhoneDraft, read: Partial<ReadResult> | null): ReadResult {
    const players = doc.players ?? [];
    const cards = (i: number) => (players[i] && !players[i].unknown ? players[i].cards.slice(0, 2) : [null, null]);
    const sure = (i: number) => players[i]?.sure?.slice(0, 2) ?? [true, true];
    const seen = (t: number | null | undefined) => (t == null ? null : { frame: 0, t });
    const board = (doc.board ?? []).concat([null, null, null, null, null]).slice(0, 5);
    return {
        near: cards(0),
        far: cards(1),
        board,
        sure: { near: sure(0), far: sure(1), board: board.map((c, i) => doc.boardSure?.[i] ?? !!c) },
        reveals: { flop: seen(doc.reveals?.flop), turn: seen(doc.reveals?.turn), river: seen(doc.reveals?.river) },
        startStreet: doc.clipStartsOnFlop ? 'flop' : 'preflop',
        shown: { near: seen(0), far: seen(doc.farShownAt) },
        others: players.slice(2).map((_, i) => ({ cards: cards(i + 2), sure: sure(i + 2), shown: null })),
        hero: !!players[0]?.me,
        flags: [],
        equity: read?.equity ?? null,
    };
}

/** The names a phone draft starts its seats with; anything else the creator typed. */
const DEFAULT_NAME = /^(You|Opponent|Player \d+)$/;

// ── Layers ────────────────────────────────────────────────────────────

/** One phone layer as the web's: none (the badge), one, or two (the card is plates and a board). `seats`: how many plates. */
function convertLayer(l: PhoneLayer, seats: number): ReelLayer[] {
    const span = { from: l.from, until: l.to, ...(l.priority != null ? { priority: l.priority } : {}), ...(l.callout ? { callout: true } : {}) };
    const p = l.place ?? { x: 0, y: 0, scale: 1 };
    switch (l.kind) {
        case 'text': {
            if (l.bubble) return [{ id: l.id, kind: 'text', text: l.text ?? '', ...span, ...centre(p, PHONE_W.bubble, PHONE_H.bubble), width: r4((PHONE_W.bubble * p.scale) / CW), kitPart: l.bubble }];
            return [{
                id: l.id, kind: 'text', text: l.text ?? '', ...span, ...centre(p, PHONE_W.hook, PHONE_H.hook),
                size: Math.round(Math.min(140, Math.max(24, HOOK_PX * p.scale))),
                ...(l.look?.bg ? { color: l.look.bg } : {}),
                animation: l.fadeIn ? 'fade' : 'pop',
            }];
        }
        case 'runout':
            if (l.variant === 'board') {
                if (l.kitPart) return [{ id: l.id, kind: 'runout', ...span, ...centre(p, PHONE_W.board, PHONE_H.board), width: r4((PHONE_W.board * p.scale) / CW), kitPart: 'board' }];
                // The separate style's board.
                return [{ id: l.id, kind: 'runout', ...span, ...(unmoved(p, PHONE_AT.runout) ? {} : centre(p, PHONE_W.runout, PHONE_H.runout)) }];
            }
            if (l.variant === 'strip') {
                const h = PHONE_H.strip + (seats > 2 ? STRIP_HANDS_ROW : 0);
                return [{ id: l.id, kind: 'runout', variant: 'strip', ...span, ...centre(p, PHONE_W.strip, h), width: r4((PHONE_W.strip * p.scale) / CW) }];
            }
            // The card shows the hands and the board together: the web's plates and board, where the web puts them.
            return [{ id: `${l.id}~players`, kind: 'players', ...span }, { id: l.id, kind: 'runout', ...span }];
        case 'players':
            if (l.kitPart) return [{ id: l.id, kind: 'players', ...span, ...centre(p, PHONE_W.players, PHONE_H.players), width: r4((PHONE_W.players * p.scale) / CW), kitPart: 'nameplate' }];
            // The separate style's plates.
            return [{ id: l.id, kind: 'players', ...span, ...(unmoved(p, PHONE_AT.plates) ? {} : centre(p, PHONE_W.plates, platesH(seats))) }];
        case 'image':
        case 'gif': {
            const aspect = l.aspect && l.aspect > 0 ? l.aspect : 1;
            return [{
                id: l.id, kind: 'image', ...span, ...centre(p, PHONE_W.media, PHONE_W.media / aspect), src: l.uri ?? '',
                width: r4((PHONE_W.media * p.scale) / CW), aspect: r4(1 / aspect),
                ...(l.sticker ? { sticker: l.sticker, kitPart: 'sticker' as const } : l.kitPart && KIT_PARTS.includes(l.kitPart as KitPart) ? { kitPart: l.kitPart as KitPart } : {}),
            }];
        }
        case 'audio':
            return [{
                id: l.id, kind: 'audio', ...span,
                sound: {
                    src: l.uri ?? '', name: l.name ?? 'Sound', offset: l.offset ?? 0, length: l.length ?? Math.max(0.1, l.to - l.from), volume: l.volume ?? 1,
                    ...(l.auto && CUES.includes(l.auto as AutoCue) ? { auto: l.auto as AutoCue } : {}), ...(l.role ? { role: l.role } : {}),
                    // A voice-over's words, drawn as subtitles.
                    ...(l.words?.length ? { words: l.words } : {}), ...(l.captions !== undefined ? { captions: l.captions } : {}),
                },
                // Subtitles moved on the phone: their centre is the layer's x and y here.
                ...(l.words?.length && l.captionAt ? { x: r4(l.captionAt.x), y: r4(l.captionAt.y) } : {}),
            }];
        default:
            // The handle badge: the web draws it from the profile; it stays aside for the way back.
            return [];
    }
}

/** The phone's stamp, a setting of the draft there, as the web's stamp layer. */
function stampLayer(d: PhoneDraft, end: number): ReelLayer | null {
    const text = d.stamp ? STAMP_TEXT[d.stamp] : null;
    if (!text) return null;
    const span = d.stampSpan ?? { from: Math.max(0, (d.reveals?.river ?? end * 0.8) + 1.2), to: end };
    return { id: '~stamp', kind: 'stamp', text, from: span.from, until: span.to, y: 0.56, animation: 'pop' };
}

/** The phone's timed actions as action callouts. */
function actionLayers(d: PhoneDraft): ReelLayer[] {
    return (d.actions ?? []).flatMap((a, i): ReelLayer[] => {
        const move = MOVE[a.type];
        if (!move || a.t == null) return [];
        const amount = a.to != null && move !== 'check' && move !== 'fold' && move !== 'call' ? a.to.toLocaleString('en-US') : undefined;
        return [{ id: `~action-${i}`, kind: 'action', from: a.t, until: a.t + ACTION_SECONDS, seat: a.seat, move, ...(amount ? { amount } : {}) }];
    });
}

// ── The reel ──────────────────────────────────────────────────────────

/**
 * `list` in the order `reference` had: a layer it knows keeps its place there,
 * a new one stays right after the layer it followed. Layers draw in order.
 */
function keepOrder<T extends { id: string }>(list: T[], reference: { id: string }[]): T[] {
    const at = new Map(reference.map((l, i) => [l.id, i]));
    let last = -1, step = 0;
    const keyed = list.map((l) => {
        const i = at.get(l.id);
        if (i != null) { last = i; step = 0; return { l, k: i }; }
        step += 1e-3;
        return { l, k: last + step };
    });
    return keyed.sort((a, b) => a.k - b.k).map((x) => x.l);
}

/** A group of layers' fingerprint (the stamp layers, the action layers), to tell later whether they were changed. */
export const groupSig = (layers: object[]) => layerSig({ layers });

/**
 * What rides along in a web doc made from a phone draft (written here, read by
 * the phone's from-web.ts): the draft without its layers, its layers as they
 * were, the ones the web can't show (`aside`: the handle badge), and the
 * fingerprints of the stamp and action layers made from the draft's own stamp
 * and actions.
 */
export interface PhoneBase { draft: PhoneDraft; layers: PhoneLayer[]; aside: PhoneLayer[]; sigs: { stamp: string; actions: string } }

/**
 * The same the other way, written by the phone (apps/mobile lib/sync/from-web.ts)
 * into the draft it made from a web reel: the doc without its layers, its layers
 * as they were, the ones the phone can't show, and the fingerprints of the
 * draft's stamp and actions as first made from the web's layers.
 */
export interface WebBase { doc: Partial<ReelDoc>; layers: ReelLayer[]; aside: ReelLayer[]; sigs: { stamp: string; actions: string } }

/**
 * The phone's draft as a web reel: its read (the corrected hand) and doc.
 * Layers that began on the web and weren't changed on the phone come back as
 * they were (their `peer` fingerprint still matches); the rest are converted.
 */
export function phoneToWeb(doc: PhoneDraft, rawRead: Partial<ReadResult> | null, duration: number): { read: ReadResult; doc: ReelDoc } {
    const read = phoneRead(doc, rawRead);
    const end = doc.clip?.duration && doc.clip.duration > 0 ? doc.clip.duration : duration;
    const phoneLayers = doc.layers ?? [];
    const base = doc.webBase as WebBase | undefined;
    const webById = new Map((base?.layers ?? []).map((l) => [l.id, l]));

    const layers: ReelLayer[] = [];
    const aside: PhoneLayer[] = [];
    for (const l of phoneLayers) {
        // Began on the web and untouched on the phone: the web's own layers back (a card was the plates and the board).
        if (l.peer && layerSig(l) === l.peer.sig) {
            const ids = [l.peer.id, ...(l.peer.with ?? [])];
            const originals = ids.map((id) => webById.get(id)).filter((w): w is ReelLayer => !!w);
            if (originals.length) { layers.push(...originals); continue; }
        }
        const made = convertLayer(l, Math.max(2, (doc.players ?? []).length));
        if (!made.length) aside.push(l);
        layers.push(...made.map((w) => withPeer(w, l.id)));
    }

    // The draft's stamp and actions: the web's own layers back if they're as the phone first made them from those.
    const stampSig = layerSig({ stamp: doc.stamp ?? 'none', span: doc.stampSpan ?? null });
    const actionsSig = layerSig({ actions: doc.actions ?? [] });
    const stamps = base && base.sigs.stamp === stampSig ? base.layers.filter((w) => w.kind === 'stamp') : [stampLayer(doc, end)].filter((x): x is ReelLayer => !!x);
    const actions = base && base.sigs.actions === actionsSig ? base.layers.filter((w) => w.kind === 'action') : actionLayers(doc);
    layers.push(...stamps, ...actions, ...(base?.aside ?? []));
    // A reel that began on the web keeps its layers' order.
    const kept = base ? keepOrder(layers, base.layers) : layers;
    // A table replay's sounds, from the replay as the web lays them out (ids `replay-…`).
    const replay = doc.replay ?? base?.doc.replay;
    const ordered = replay ? [...kept.filter((x) => !x.id.startsWith('replay-')), ...replaySounds(replay)] : kept;

    const fallback = firstDoc(read, end);
    const hook = ordered.find((x) => x.kind === 'text' && !x.kitPart);
    const draft: PhoneDraft = { ...doc };
    delete draft.layers;
    delete draft.webBase;
    // The doc's own `replay` is the one: the phone takes it back from there.
    delete draft.replay;
    const phone: PhoneBase = { draft, layers: phoneLayers, aside, sigs: { stamp: groupSig(stamps), actions: groupSig(actions) } };
    return {
        read,
        doc: {
            ...fallback,
            ...(base?.doc ?? {}),
            v: 1,
            hookId: base?.doc.hookId && ordered.some((x) => x.id === base.doc.hookId) ? base.doc.hookId : hook?.id ?? null,
            layers: ordered,
            endCard: doc.outro ?? base?.doc.endCard ?? true,
            watermark: doc.watermark ?? true,
            ...(doc.feature ? { featureOk: doc.feature.ok } : {}),
            players: (doc.players ?? []).map((p) => (DEFAULT_NAME.test(p.name) ? '' : p.name)),
            style: doc.style,
            kitId: doc.kitId ?? null,
            density: doc.density,
            sounds: doc.sounds,
            clipVolume: doc.soundVolume,
            loudness: doc.loudness,
            ...(doc.poster ? { poster: doc.poster } : {}),
            ...(replay ? { replay } : {}),
            phone,
        },
    };
}
