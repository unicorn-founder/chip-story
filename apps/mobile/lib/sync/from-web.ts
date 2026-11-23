// lib/sync/from-web.ts
//
// A hand reel saved by the web studio, made editable on the phone. The web
// keeps its reels in reel_drafts in its own model (doc_format 'web-1': apps/web
// lib/reel/types.ts ReelDoc, with the corrected hand in `read`): layers centred
// on the 1080×1920 frame, sized in its pixels. This turns that into a draft;
// when the phone saves, the row becomes 'mobile-1' and the web turns it back
// (apps/web lib/reel/from-mobile.ts, the mirror of this file).
//
// The overlays match one to one: the web's strip is the phone's strip, its
// plates and board are the phone's separate style (a players layer and the
// board alone), each where it was or, unmoved, where this app puts it. The
// web's stamp and action layers are the draft's stamp and actions. To keep
// round trips from wearing a reel down, each layer made here carries `peer`
// (the web layer it came from and its fingerprint as made): the web gets its
// own layer back when this one wasn't edited. What only the web has rides along
// in `webBase`; what only the phone had, if the reel began here, comes back
// from the web's `doc.phone`.
//
// Positions: the web's frame is the phone's canvas at three times the size.
// layerSig must stay byte-for-byte the web's.

import {
    BOARD_AT, BOX, DEFAULT_LAYOUT, PLATES_AT, applyResult, newDraft, styleOf,
    type HandDraft, type HandPlayer, type ReelLayer, type RunoutResult, type StampKind,
} from '@/lib/hand/store';
import { STRIP_HANDS_ROW } from '@/lib/hand/autoedit';
import { CAPTION_Y } from '@/lib/hand/captions';
import type { Action, ActionType, Street } from '@/lib/hand/hand';
import { STUDIO_BASE_URL } from '@/services/config';

// ── The web's model (the parts read here) ─────────────────────────────

type Peer = { id: string; sig: string; with?: string[] };
interface WebLayer {
    id: string; kind: 'text' | 'players' | 'runout' | 'stamp' | 'action' | 'image' | 'audio';
    from: number; until: number; text?: string; x?: number; y?: number; size?: number; color?: string;
    animation?: 'pop' | 'fade' | 'type' | 'slide'; seat?: number; move?: string; amount?: string; variant?: 'strip';
    src?: string; width?: number; aspect?: number; priority?: number; callout?: boolean; kitPart?: string; sticker?: string;
    sound?: {
        src: string; name: string; offset: number; length: number; volume: number; auto?: string; role?: 'fx' | 'voice' | 'music';
        words?: { text: string; from: number; to: number }[]; captions?: boolean;
    };
    peer?: Peer;
}
interface WebDoc {
    v?: number; hookId?: string | null; layers?: WebLayer[]; endCard?: boolean; watermark?: boolean; featureOk?: boolean; players?: string[];
    style?: HandDraft['style']; kitId?: string | null; density?: number; sounds?: number; clipVolume?: number; loudness?: number[]; poster?: string;
    /** The phone draft this reel was made from on the web (apps/web from-mobile.ts PhoneBase). */
    phone?: { draft: Partial<HandDraft>; layers: ReelLayer[]; aside: ReelLayer[]; sigs: { stamp: string; actions: string } };
}
/** What rides along in a draft made from a web reel, for the way back (apps/web from-mobile.ts WebBase). */
interface WebBase { doc: Partial<WebDoc>; layers: WebLayer[]; aside: WebLayer[]; sigs: { stamp: string; actions: string } }

// ── Fingerprints (the same function on the web) ───────────────────────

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

const groupSig = (layers: object[]) => layerSig({ layers });
const withPeer = <T extends object>(l: T, id: string, also?: string[]): T => ({ ...l, peer: { id, sig: layerSig(l), ...(also?.length ? { with: also } : {}) } });

// ── Geometry ──────────────────────────────────────────────────────────

const CW = 360, CH = 640, FRAME_W = 1080;
/** Box widths on the canvas at scale 1 (components/hand/reel-overlay PART_W, store MEDIA_W), and rough heights. */
const W = { hook: 312, strip: 340, board: 848 / 3, players: 560 / 3, bubble: 540 / 3, media: 150 } as const;
const H = { hook: 56, strip: 64, board: 110, players: 150, bubble: 70 } as const;
/** The phone's hook type on the web's frame at scale 1 (28 px on the canvas); the web's text size when it has none. */
const HOOK_PX = 84, WEB_TEXT_PX = 52;

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const clampScale = (s: number) => Math.min(2, Math.max(0.3, s));
/** A web centre (fractions of the frame) as the top-left of a box `w`×`h` at `scale` on the canvas. */
const topLeft = (cx: number, cy: number, w: number, h: number, scale: number) => ({ x: r4(cx - (w * scale) / CW / 2), y: r4(cy - (h * scale) / CH / 2), scale: r4(scale) });
/** The phone scale for a web width (a fraction of the frame) of a box `w` wide on the canvas. */
const scaleFor = (width: number | undefined, w: number, fallback: number) => clampScale(width ? (width * FRAME_W) / 3 / w : fallback);

const STAMPS: Record<string, StampKind> = {
    WIN: 'win', ELIMINATED: 'eliminated', 'WIN + ELIMINATED': 'win-eliminated', 'DOUBLED UP': 'doubled', 'BAD BEAT': 'bad-beat', COOLER: 'cooler',
};
const MOVES: Record<string, ActionType> = { check: 'check', bet: 'bet', call: 'call', raise: 'raise', 'all-in': 'allin', fold: 'fold' };

// ── Layers ────────────────────────────────────────────────────────────

const spanOf = (l: WebLayer) => ({ from: l.from, to: l.until, ...(l.priority != null ? { priority: l.priority } : {}), ...(l.callout ? { callout: true } : {}) });

/** One web layer as the phone's; null for what the phone draws another way (plates, stamps, actions). */
function convertLayer(l: WebLayer, d: HandDraft): ReelLayer | null {
    const span = spanOf(l);
    switch (l.kind) {
        case 'text': {
            if (l.kitPart === 'check' || l.kitPart === 'bet' || l.kitPart === 'allin') {
                const scale = scaleFor(l.width, W.bubble, 1);
                return { id: l.id, kind: 'text', text: l.text ?? '', bubble: l.kitPart, place: topLeft(l.x ?? 0.5, l.y ?? 0.42, W.bubble, H.bubble, scale), ...span };
            }
            const scale = clampScale((l.size ?? WEB_TEXT_PX) / HOOK_PX);
            return {
                id: l.id, kind: 'text', text: l.text ?? '', place: topLeft(l.x ?? 0.5, l.y ?? 0.42, W.hook, H.hook, scale), ...span,
                ...(l.color ? { look: { ...styleOf(d).hook, bg: l.color } } : {}),
                ...(l.animation === 'fade' ? { fadeIn: 0.3, fadeOut: 0.3 } : {}),
            };
        }
        case 'runout': {
            if (l.kitPart === 'board') {
                const scale = scaleFor(l.width, W.board, 1);
                return { id: l.id, kind: 'runout', variant: 'board', place: topLeft(l.x ?? 0.5, l.y ?? 0.675, W.board, H.board, scale), ...span };
            }
            if (l.variant === 'strip') {
                const base = DEFAULT_LAYOUT.strip;
                const raise = d.players.length > 2 ? STRIP_HANDS_ROW : 0;
                const scale = scaleFor(l.width, W.strip, base.scale);
                const place = l.x == null && l.y == null ? { ...base, y: base.y - (raise * base.scale) / CH }
                    : topLeft(l.x ?? base.x + (W.strip * base.scale) / CW / 2, l.y ?? base.y + (H.strip * base.scale) / CH / 2, W.strip, H.strip + raise, scale);
                return { id: l.id, kind: 'runout', variant: 'strip', place, ...span };
            }
            // The board alone: the separate style's, where the web drew it.
            const place = l.x == null && l.y == null ? BOARD_AT : topLeft(l.x ?? 0.5, l.y ?? 0.675, BOX.board, BOX.boardH, 1);
            return { id: l.id, kind: 'runout', variant: 'board', place, ...span };
        }
        case 'players': {
            if (l.kitPart) {
                const scale = scaleFor(l.width, W.players, 1);
                return { id: l.id, kind: 'players', place: topLeft(l.x ?? 0.5, l.y ?? 0.25, W.players, H.players, scale), ...span };
            }
            // The plates: the separate style's, stacked, where the web drew them.
            const n = Math.max(2, d.players.length);
            const h = n * BOX.plateH + (n - 1) * BOX.plateGap;
            const place = l.x == null && l.y == null ? PLATES_AT : topLeft(l.x ?? 0.5, l.y ?? PLATES_AT.y + h / CH / 2, BOX.plates, h, 1);
            return { id: l.id, kind: 'players', place, ...span };
        }
        case 'image': {
            const aspect = l.aspect && l.aspect > 0 ? 1 / l.aspect : 1;
            const scale = clampScale(((l.width ?? 0.4) * CW) / W.media);
            const gif = /\.gif(?:[?#]|$)/i.test(l.src ?? '');
            return {
                id: l.id, kind: gif ? 'gif' : 'image', uri: l.src ?? '', aspect: r4(aspect), place: topLeft(l.x ?? 0.5, l.y ?? 0.55, W.media, W.media / aspect, scale), ...span,
                ...(l.sticker ? { sticker: l.sticker } : {}), ...(l.kitPart ? { kitPart: l.kitPart } : {}),
            };
        }
        case 'audio': {
            const s = l.sound;
            if (!s) return null;
            return {
                id: l.id, kind: 'audio', ...span, uri: s.src.startsWith('/') ? `${STUDIO_BASE_URL}${s.src}` : s.src,
                name: s.name, offset: s.offset, length: s.length, volume: s.volume, ...(s.auto ? { auto: s.auto } : {}), ...(s.role ? { role: s.role } : {}),
                // A voice-over's words, drawn as subtitles, where the web moved them (its x and y are the subtitles' centre).
                ...(s.words?.length ? { words: s.words } : {}), ...(s.captions !== undefined ? { captions: s.captions } : {}),
                ...(s.words?.length && (l.x != null || l.y != null) ? { captionAt: { x: l.x ?? 0.5, y: l.y ?? CAPTION_Y } } : {}),
            };
        }
        default:
            return null;
    }
}

// ── The draft ─────────────────────────────────────────────────────────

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

/** The read's cards and timings on the draft's own seats. */
function handFromRead(d: HandDraft, read: RunoutResult): HandDraft {
    const seats = [{ cards: read.near, sure: read.sure.near }, { cards: read.far, sure: read.sure.far }, ...(read.others ?? [])];
    const players = Array.from({ length: Math.max(d.players.length, seats.length) }, (_, i): HandPlayer => {
        const p = d.players[i] ?? { name: `Player ${i + 1}`, stack: null, cards: [null, null], sure: [false, false], unknown: false, me: false };
        const s = seats[i];
        if (!s || p.unknown) return p;
        return { ...p, cards: [s.cards[0] ?? null, s.cards[1] ?? null], sure: [!!s.sure[0], !!s.sure[1]] };
    });
    const t = (k: 'flop' | 'turn' | 'river') => read.reveals[k]?.t ?? null;
    return {
        ...d,
        players,
        board: read.board.slice(0, 5),
        boardSure: read.board.slice(0, 5).map((c, i) => !!c && !!read.sure.board[i]),
        reveals: { flop: t('flop'), turn: t('turn'), river: t('river') },
        farShownAt: read.shown.far?.t ?? d.farShownAt,
        clipStartsOnFlop: read.startStreet !== 'preflop',
    };
}

/** The street being played at `t`, by the board's reveal times. */
function streetAt(t: number, r: HandDraft['reveals']): Street {
    if (r.river != null && t >= r.river) return 'river';
    if (r.turn != null && t >= r.turn) return 'turn';
    if (r.flop != null && t >= r.flop) return 'flop';
    return 'preflop';
}

export interface WebRow {
    id: string; title: string; status: string; clip_path: string | null; clip_duration_s: number | null;
    read: unknown; doc: unknown; export_path: string | null; exported_at: string | null; updated_at: string;
}

/**
 * The web reel as a phone draft. `local`: what this phone already has of it
 * (its clip file, frames), kept. Layers that began here and weren't changed
 * on the web come back as they were; the rest are converted.
 */
export function webToPhone(row: WebRow, local: HandDraft | null, clipFile: string): HandDraft {
    const doc = (row.doc ?? {}) as WebDoc;
    const webLayers = doc.layers ?? [];
    const read = (row.read ?? null) as RunoutResult | null;
    const phone = doc.phone;
    const duration = Number(row.clip_duration_s ?? phone?.draft.clip?.duration ?? 0);

    // The hand: the web's corrected read over what the phone had (names, stacks, blinds, its own settings).
    // A reel that began on the web takes its read as a fresh read would; one that began here keeps its own
    // seats and takes only the cards and timings (applyResult's reader rules would undo the creator's fixes).
    const start: HandDraft = phone ? { ...newDraft(row.id, { uri: clipFile, duration }), ...(phone.draft as HandDraft) } : newDraft(row.id, { uri: clipFile, duration });
    const d: HandDraft = !read ? start : phone ? handFromRead(start, read) : applyResult(start, { ...read, others: read.others ?? [], flags: read.flags ?? [], notes: read.notes ?? [] });
    const players: HandPlayer[] = d.players.map((p, i) => (doc.players?.[i]?.trim() ? { ...p, name: doc.players[i].trim() } : p));

    // Layers: the phone's own back where the web left them alone, the rest converted.
    const phoneById = new Map((phone?.layers ?? []).map((l) => [l.id, l]));
    const groups = new Map<string, WebLayer[]>();
    for (const w of webLayers) if (w.peer) groups.set(w.peer.id, [...(groups.get(w.peer.id) ?? []), w]);
    const untouched = (id: string) => (groups.get(id) ?? []).every((w) => layerSig(w) === w.peer!.sig);
    const restored = new Set<string>();
    const layers: ReelLayer[] = [];
    const done = new Set<string>();
    for (const w of webLayers) {
        if (w.peer && phoneById.has(w.peer.id) && untouched(w.peer.id)) {
            if (!restored.has(w.peer.id)) layers.push(phoneById.get(w.peer.id)!);
            restored.add(w.peer.id);
            done.add(w.id);
        }
    }
    const rest = webLayers.filter((w) => !done.has(w.id) && w.kind !== 'stamp' && w.kind !== 'action');
    const aside: WebLayer[] = [];
    for (const w of rest) {
        const made = convertLayer(w, d);
        if (made) layers.push(withPeer(made, w.id));
        else aside.push(w);
    }
    layers.push(...(phone?.aside ?? []));
    // Layers keep their order: a reel that began here its own (the badge the web set aside back where it was),
    // one made on the web the web's.
    const ordered = keepOrder(layers, phone ? phone.layers : webLayers);

    // The stamp and the actions: the phone's own back if the web's layers are as first made from them.
    const stampLayers = webLayers.filter((w) => w.kind === 'stamp');
    const actionLayers = webLayers.filter((w) => w.kind === 'action');
    const s = stampLayers[0];
    const stamp = phone && phone.sigs.stamp === groupSig(stampLayers)
        ? { stamp: phone.draft.stamp ?? 'none', stampSpan: phone.draft.stampSpan }
        : { stamp: s ? STAMPS[(s.text ?? 'WIN').toUpperCase()] ?? 'win' : 'none' as StampKind, stampSpan: s ? { from: s.from, to: s.until } : undefined };
    const actions: Action[] = phone && phone.sigs.actions === groupSig(actionLayers)
        ? phone.draft.actions ?? []
        : actionLayers.flatMap((a): Action[] => {
            const type = MOVES[a.move ?? ''];
            if (!type) return [];
            const to = a.amount ? Number(a.amount.replace(/[^\d.]/g, '')) : NaN;
            return [{ street: streetAt(a.from, d.reveals), seat: a.seat ?? 0, type, ...(Number.isFinite(to) && to > 0 ? { to } : {}), t: a.from }];
        });

    const hook = webLayers.find((w) => w.id === doc.hookId)?.text ?? layers.find((l) => l.kind === 'text')?.text ?? null;
    const base: WebBase = {
        doc: { ...doc, layers: undefined, phone: undefined },
        layers: webLayers,
        aside,
        sigs: { stamp: layerSig({ stamp: stamp.stamp, span: stamp.stampSpan ?? null }), actions: layerSig({ actions }) },
    };
    return {
        ...d,
        id: row.id,
        title: row.title,
        players,
        layers: ordered,
        hook,
        ...stamp,
        actions,
        outro: doc.endCard ?? d.outro,
        watermark: doc.watermark ?? d.watermark,
        ...(typeof doc.featureOk === 'boolean' ? { feature: d.feature?.ok === doc.featureOk ? d.feature : { ok: doc.featureOk, at: Date.now() } } : {}),
        style: doc.style ?? d.style,
        kitId: doc.kitId ?? d.kitId ?? null,
        density: doc.density ?? d.density,
        sounds: doc.sounds ?? d.sounds,
        soundVolume: doc.clipVolume ?? d.soundVolume,
        loudness: doc.loudness ?? d.loudness,
        autoEdited: true,
        poster: doc.poster ?? local?.poster,
        clip: { ...d.clip, uri: clipFile, duration, thumbUri: local?.clip.thumbUri ?? doc.poster, upload: row.clip_path ? { state: 'done', attempts: 0 } : local?.clip.upload },
        frames: local?.frames ?? null,
        read: { step: row.status === 'failed' ? 'error' : 'done', result: read ?? undefined },
        remoteClip: row.clip_path ?? undefined,
        export: row.export_path ? { path: row.export_path, at: Date.parse(row.exported_at ?? row.updated_at) } : undefined,
        readSeen: true,
        origin: undefined,
        web: undefined,
        webBase: base,
        updatedAt: Date.parse(row.updated_at),
    };
}
