// lib/replay/draft.ts
//
// A table replay as a phone hand draft, so it opens in the same editor as
// every other reel (app/hand/editor.tsx): texts, stickers, GIFs, sounds,
// voice-overs with subtitles, the end card, Ask and the export all work on it
// as on a filmed hand. Where a clip would be, the draft carries the web's
// replay (HandDraft.replay, apps/web lib/reel/replay.ts): the editor's preview
// draws the table there with the web's own renderer (components/replay/
// reel-player.tsx), and the export has the backend render the table as the
// clip (tableDoc, /api/reel/render) before laying the reel over it.
//
// The clip is virtual: no file (uri ''), its length the replay's, so nothing
// downloads, uploads or samples it. The table's own sounds — each moment's
// chips, cards, check — are ordinary sound layers of the bundled effects (ids
// `replay-…`), laid out again from the replay whenever it changes, so the
// preview plays them and the export mixes them like any other sound. The hand
// the editor knows (players, board, when each street lands) follows the replay
// for Ask and the hook; the replay itself is what's drawn.

import { BOX, centredInSafe, fitSafe, newDraft, newLayerId, type AudioLayer, type HandDraft, type HandPlayer, type ReelLayer, type TextLayer } from '@/lib/hand/store';
import { soundEffect, sfxPath } from '@/lib/hand/sfx';
import { autoEditHook, textHeight } from '@/lib/hand/autoedit';
import { getCreator } from '@/lib/hand/creator';
import { SAFE } from '@/lib/hand/platforms';
import { preferredStyle, type ReelStyle } from '@/lib/hand/style';
import { kitLook, newReplay, retold } from '@/lib/replay/web/replay-doc';
import type { KitDef as WebKitDef } from '@/lib/replay/web/kit';
import type { KitDef } from '@/lib/hand/kits';
import {
    TABLE_SCALE, heroIndex, replayHook, replayLength, replaySounds, tableRect, timelineOf,
    type ReplayDoc, type ReplayLook, type TablePlace, type ToldHand,
} from '@/lib/replay/web/replay';
import type { ReelDoc } from '@/lib/replay/web/types';

/** Ids of the table's own sound layers: laid out again from the replay, never edited one by one. */
export const TABLE_SOUND = 'replay-';
export const isTableSound = (l: ReelLayer) => l.kind === 'audio' && l.id.startsWith(TABLE_SOUND);

/** The table's sounds as the phone's sound layers: each cue's bundled effect at its moment and volume. */
export function tableSounds(replay: ReplayDoc): AudioLayer[] {
    return replaySounds(replay).flatMap((w): AudioLayer[] => {
        const s = w.sound;
        const fx = s?.src.match(/\/sfx\/([\w-]+)\.m4a$/)?.[1];
        const local = fx ? soundEffect(fx) : undefined;
        if (!s || !fx || !local) return [];
        return [{
            id: `${TABLE_SOUND}${w.id.replace(/^replay-/, '')}`, kind: 'audio', from: w.from, to: w.until,
            uri: sfxPath(fx), name: local.name, offset: s.offset ?? 0, length: local.length, volume: s.volume ?? 1, role: 'fx',
        }];
    });
}

/** The players and board the editor knows, from the replay's hand: you first, then whoever played against you. */
function handOf(replay: ReplayDoc): Pick<HandDraft, 'players' | 'board' | 'boardSure' | 'reveals' | 'farShownAt' | 'kind'> {
    const h = replay.hand;
    const tl = timelineOf(replay);
    const hero = h.seats[heroIndex(h)];
    const others = h.seats.filter((s) => s.involved && !s.hero);
    const seat = (s: typeof hero, me: boolean): HandPlayer => {
        const known = s.cards.every(Boolean);
        return { name: me ? 'You' : s.name, stack: s.stack, cards: [s.cards[0] ?? null, s.cards[1] ?? null], sure: [!!s.cards[0], !!s.cards[1]], unknown: !known, me };
    };
    const board = [0, 1, 2, 3, 4].map((i) => h.board[i] ?? null);
    const at = (i: number) => tl.board[i] ?? null;
    return {
        players: [seat(hero, true), ...others.map((s) => seat(s, false))],
        board,
        boardSure: board.map((c) => !!c),
        reveals: { flop: at(0), turn: at(3), river: at(4) },
        farShownAt: tl.showdown,
        kind: 'betting',
    };
}

/**
 * The draft with this replay on it: its length, the hand the editor knows and
 * the table's sounds follow; layers that ran to the old end run to the new one.
 */
export function withReplay(d: HandDraft, replay: ReplayDoc): HandDraft {
    const before = d.clip.duration;
    const kept = (d.layers ?? []).filter((l) => !isTableSound(l));
    // As long as the replay, or longer while a voice-over is still talking: the table holds its last frame.
    const duration = Math.max(replayLength(replay), voiceEnd(kept));
    const layers = kept
        .map((l) => (l.kind !== 'audio' && Math.abs(l.to - before) < 0.05 ? { ...l, to: duration } : l.to > duration ? { ...l, to: duration } : l));
    return {
        ...d,
        ...handOf(replay),
        replay,
        clip: { ...d.clip, uri: '', duration },
        frames: null,
        layers: [...layers, ...tableSounds(replay)],
    };
}

/** The same replay, told differently (an assumption changed): played through again, on the draft. */
export const withTold = (d: HandDraft, told: ToldHand): HandDraft => (d.replay ? withReplay(d, retold(d.replay, told)) : d);

// ── Where things sit on a replay ──────────────────────────────────────
// Canvas points (360 × 640) unless said; the table's own numbers are frame pixels (1080 × 1920).

/** A replay's hook: smaller than a filmed reel's, as the web draws it, so the table keeps its room. */
const HOOK_SCALE = 0.6;
/** The hook's tallest, two lines at HOOK_SCALE: a longer one is drawn smaller. */
const HOOK_MAX_H = textHeight('x'.repeat(34), HOOK_SCALE);
/** Between the hook and the seats along the top of the table. */
const HOOK_GAP = 5;
/** The watermark's line under the table, gap included. */
const WATERMARK_H = 16;
/** The subtitles' row under that: a line at full size (components/hand/reel-overlay captionBox). */
const CAPTION_ROW = 32;
/** The table under the hook at most this large: a touch smaller than the web lays it out. */
const TABLE_UNDER_SCALE = 0.96;

/** The hook on a draft: the text layer that starts with the reel and says the draft's hook. */
export const hookLayerOf = (d: Pick<HandDraft, 'layers' | 'hook'>): TextLayer | undefined =>
    (d.layers ?? []).find((l): l is TextLayer => l.kind === 'text' && l.from < 0.1 && !!d.hook && l.text === d.hook);

/**
 * The table right under `hookBottom` (canvas points), as large as TABLE_UNDER_SCALE
 * or smaller when that would push it, with the watermark and the subtitles' row
 * under it, past the safe area's foot. A new replay's table goes there, and the
 * Table tool's "back in place".
 */
export function tableUnder(replay: ReplayDoc, hookBottom: number): TablePlace {
    const top = (hookBottom + HOOK_GAP) * 3;
    const room = (SAFE.bottom * 640 - WATERMARK_H - CAPTION_ROW) * 3 - top;
    const laid = tableRect({ hand: replay.hand });
    const scale = Math.max(TABLE_SCALE[0], Math.min(TABLE_UNDER_SCALE, room / laid.h));
    const r = tableRect({ hand: replay.hand, table: { x: 0, y: 0, scale } });
    return { x: 0, y: (top - r.y) / 1920, scale };
}

/** Where a replay's table goes when put back: under its hook, else where the web lays it out. */
export function tableHome(d: Pick<HandDraft, 'layers' | 'hook' | 'replay'>): TablePlace | undefined {
    const hook = hookLayerOf(d);
    if (!d.replay || !hook) return undefined;
    return tableUnder(d.replay, hook.place.y * 640 + textHeight(hook.text, hook.place.scale));
}

/**
 * Where the watermark goes on a replay: centred right under the table, wherever
 * it was moved; under a table moved down past the safe area too (where a
 * platform's caption may cover it), never on it. Its middle and top.
 */
export function watermarkUnder(replay: ReplayDoc): { x: number; y: number } {
    const r = tableRect(replay);
    return {
        x: Math.max(SAFE.left * 360 + 60, Math.min(SAFE.right * 360 - 60, (r.x + r.w / 2) / 3)),
        y: Math.min(640 - WATERMARK_H - 8, (r.y + r.h) / 3 + 3),
    };
}

/**
 * Where a replay's subtitles sit when not moved, as a fraction of the height:
 * the row under the table and its watermark, wherever the table was moved. Not
 * across the felt as on the web (render.ts CAPTION_Y_REPLAY), where a line
 * covers the top of the board's cards.
 */
export function replayCaptionY(replay: ReplayDoc, watermark: boolean): number {
    const r = tableRect(replay);
    const under = watermark ? watermarkUnder(replay).y + WATERMARK_H : (r.y + r.h) / 3 + 3;
    return Math.min(640 - CAPTION_ROW / 2 - 4, under + CAPTION_ROW / 2) / 640;
}

/** A new replay draft from a told hand: the hook over the table, the table's sounds. Throws when the hand can't be played through. */
export function replayDraft(id: string, told: ToldHand, event: HandDraft['event']): HandDraft {
    const played = newReplay({ ...told, text: told.text.slice(0, 2000) });
    const base = newDraft(id, { uri: '', duration: replayLength(played), createdAt: Date.now() });
    const style = preferredStyle();
    // The hook at the top of the safe area, as large as fits two lines; the table right under it.
    const text = replayHook(played.hand);
    const scale = Math.min(fitSafe(BOX.hook, HOOK_SCALE), HOOK_SCALE * HOOK_MAX_H / textHeight(text, HOOK_SCALE));
    const hook = { ...autoEditHook(text, style, getCreator(), replayLength(played)), place: centredInSafe(BOX.hook, SAFE.top, scale) };
    // On an event, its name on the felt (the Table tool changes or clears it).
    const name = event?.name.trim();
    const replay: ReplayDoc = { ...played, table: tableUnder(played, SAFE.top * 640 + textHeight(text, scale)), ...(name ? { feltName: name } : {}) };
    const d: HandDraft = {
        ...base,
        read: { step: 'done' },
        readSeen: true,
        // Laid out here: auto edit's plates and runout would draw the table twice.
        autoEdited: true,
        hook: hook.text,
        event,
        title: hook.text,
        style,
        layers: [hook],
    };
    return withReplay(d, replay);
}

/** Where a draft's voice-overs end. */
const voiceEnd = (layers: ReelLayer[]) => Math.max(0, ...layers.filter((l) => l.kind === 'audio' && l.role === 'voice').map((l) => l.to));
/** Breathing room after a voice-over that runs past the replay, before the end card. */
const TAIL = 0.5;

/** The streets a voice-over names (poker's own words, the same in every language the app speaks), and the board card that shows each. */
const STREET_NAMES: { name: RegExp; card: number }[] = [{ name: /^flop/, card: 0 }, { name: /^turn/, card: 3 }, { name: /^river/, card: 4 }];
/** A street's name is heard this long before its cards land. */
const LEAD = 0.1;
/** A piece starts this far ahead of the street's name, so its first sound isn't clipped. */
const PAD = 0.08;
/** Pieces shorter than this are dropped. */
const MIN_PIECE = 0.15;

const bare = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');

/**
 * A replay's voice-overs lined up with its hand. A voice written from the hand
 * tells it at speaking pace, faster than the table plays it, so it names the
 * flop while the table is still preflop. Each voice-over with words is cut just
 * before it names a street ("Flop ace-seven-deuce…") and each piece placed so
 * the name is heard as that street's cards land; the preflop part stays where it
 * starts, and a piece never overlaps the one before it. Pieces of one recording
 * are joined again first, so lining up after the hand changed starts from the
 * whole voice. A voice that names no street, and a draft without a replay, come
 * back as they were.
 */
export function lineUpVoices(d: HandDraft): HandDraft {
    if (!d.replay) return d;
    const tl = timelineOf(d.replay);
    const end = d.clip.duration;
    const layers = d.layers ?? [];
    const isVoice = (l: ReelLayer): l is AudioLayer => l.kind === 'audio' && l.role === 'voice' && !isTableSound(l) && !!l.words?.length;
    const groups = new Map<string, AudioLayer[]>();
    for (const l of layers) if (isVoice(l)) groups.set(l.uri, [...(groups.get(l.uri) ?? []), l]);
    if (!groups.size) return d;

    const placed = new Map<string, AudioLayer[]>();
    for (const [uri, parts] of groups) {
        const sorted = [...parts].sort((a, b) => a.offset - b.offset);
        const first = sorted[0];
        const fileStart = first.offset;
        const lastPart = sorted[sorted.length - 1];
        // A last piece that stops at the reel's end was cut there (an earlier line-up, or the reel
        // ending before the voice): the rest of the recording, to its last word, is the voice's too.
        const cutByReel = lastPart.to >= end - 0.05;
        const lastWord = Math.max(...(first.words ?? []).map((w) => w.to));
        const fileEnd = Math.max(
            ...sorted.map((p) => p.offset + (p.to - p.from)),
            cutByReel ? Math.min(first.length, lastWord + 0.3) : 0,
        );
        const words = (first.words ?? []).filter((w) => w.from >= fileStart && w.from < fileEnd);

        // Where it names each street, in order, and when that street's cards land.
        const cuts: { at: number; word: number; when: number }[] = [];
        let next = 0;
        for (const s of STREET_NAMES) {
            const when = tl.board[s.card];
            if (when == null) continue;
            const k = words.findIndex((w, i) => i >= next && w.from > fileStart + 0.3 && s.name.test(bare(w.text)));
            if (k < 0) continue;
            cuts.push({ at: Math.max(fileStart, words[k].from - PAD), word: words[k].from, when });
            next = k + 1;
        }
        if (!cuts.length) { placed.set(uri, parts); continue; }

        const bounds = [fileStart, ...cuts.map((c) => c.at), fileEnd];
        const ids = sorted.map((p) => p.id);
        const pieces: AudioLayer[] = [];
        let prevTo = -Infinity;
        for (let i = 0; i < bounds.length - 1; i++) {
            const len = bounds[i + 1] - bounds[i];
            const cut = cuts[i - 1];
            const want = cut ? cut.when - LEAD - (cut.word - cut.at) : first.from;
            const from = Math.max(0, want, prevTo);
            // Not cut at the replay's end: the reel runs on, the table still, until the voice has finished (its call to action).
            const to = from + len;
            if (to - from < MIN_PIECE) continue;
            const { peer: _peer, ...rest } = first as AudioLayer & { peer?: unknown };
            pieces.push({ ...rest, id: ids[pieces.length] ?? newLayerId(), offset: bounds[i], from, to } as AudioLayer);
            prevTo = to;
        }
        placed.set(uri, pieces.length ? pieces : parts);
    }

    // Each recording's pieces where its first layer was.
    const out: ReelLayer[] = [];
    const done = new Set<string>();
    for (const l of layers) {
        if (!isVoice(l)) { out.push(l); continue; }
        if (done.has(l.uri)) continue;
        done.add(l.uri);
        out.push(...(placed.get(l.uri) ?? [l]));
    }
    // Room for the voice: the reel as long as the replay, or until the last word and a breath more.
    const natural = replayLength(d.replay);
    const last = voiceEnd(out);
    const duration = last > natural ? last + TAIL : natural;
    const stretched = out.map((l) => (l.kind !== 'audio' && Math.abs(l.to - end) < 0.05 ? { ...l, to: duration } : l));
    return { ...d, clip: { ...d.clip, duration }, layers: stretched };
}

/**
 * A style kit on a replay draft. A table has no plates or board to swap, so the
 * kit dresses the table, as on the web (replay-doc.ts kitLook): its palette on
 * the felt, the room and the accent, its card back on the cards. Only a card
 * back with a web address reaches the table's page (a kit bundled with the app,
 * Chipmon, keeps the table's own). No kit: back to the brand look.
 */
export function withKit(d: HandDraft, kit: KitDef | null): HandDraft {
    if (!d.replay) return d;
    const back = kit?.pieces.cardBack?.url;
    const pieces = back && /^https?:\/\//.test(back) ? { cardBack: kit!.pieces.cardBack } : {};
    const look = kit ? { ...d.replay.look, ...kitLook({ id: kit.id, name: kit.name, palette: kit.palette, pieces } as WebKitDef) } : undefined;
    return { ...d, kitId: kit?.id ?? null, replay: { ...d.replay, look } };
}

const HEX6 = /^#[0-9a-f]{6}$/i;
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
/** `a` moved `t` of the way towards `b`. */
const mix = (a: string, b: string, t: number) => { const x = rgbOf(a), y = rgbOf(b); return hexOf(x.map((v, i) => v + (y[i] - v) * t)); };
const luma = (hex: string) => { const [r, g, b] = rgbOf(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const saturation = (hex: string) => { const c = rgbOf(hex); const hi = Math.max(...c), lo = Math.min(...c); return hi === 0 ? 0 : (hi - lo) / hi; };

/**
 * A reel style on a replay draft: the table dressed in its colours. The room
 * takes the overlay's background, the rail a deep shade of a coloured accent
 * (else of the room), the seat plates go dark or light with the room, the
 * action chips and street labels take its accent and the winning chips its win
 * colour, a coloured accent tints the felt (a white or grey one, as in
 * Midnight, leaves the felt as it is), and the card backs take the style's
 * brand colour: the hook's box, else the stamp, else the accent. Drawn
 * pictures (a felt, a room, a kit's card back) give way to the style's colours.
 */
export function withStyle(d: HandDraft, style: ReelStyle): HandDraft {
    if (!d.replay) return d;
    const o = style.overlay;
    const look: Partial<ReplayLook> = { ...d.replay.look };
    if (HEX6.test(o.bg)) {
        look.bg = o.bg;
        look.bgEdge = HEX6.test(o.accent) ? mix(o.bg, o.accent, 0.22) : mix(o.bg, '#ffffff', 0.08);
        look.plate = luma(o.bg) < 0.5 ? 'dark' : 'light';
        look.roomImage = undefined;
    }
    // The rail: a deep shade of a coloured accent, else of the room (on a light room, the style's text colour).
    const tint = HEX6.test(o.accent) && saturation(o.accent) >= 0.3 ? o.accent : null;
    if (tint || HEX6.test(o.bg)) look.rail = tint ? mix(tint, '#000000', 0.75) : luma(o.bg) < 0.5 ? mix(o.bg, '#000000', 0.6) : HEX6.test(o.text) ? o.text : '#14161A';
    if (HEX6.test(o.accent)) {
        look.accent = o.accent;
        if (saturation(o.accent) >= 0.3) {
            look.felt = mix(o.accent, '#000000', 0.3);
            look.feltEdge = mix(o.accent, '#000000', 0.6);
            look.feltImage = undefined;
            // The writing on the felt, in whichever of white or dark reads on it (a kit's may not).
            look.feltText = luma(look.felt) > 0.6 ? '#14161A' : '#FFFFFF';
        }
    }
    if (HEX6.test(o.win)) look.call = o.win;
    const back = [style.hook.bg, style.stamp.bg, o.accent].find((x): x is string => !!x && HEX6.test(x) && saturation(x) >= 0.3);
    if (back) {
        look.cardBack = back;
        look.backImage = undefined;
    }
    return { ...d, replay: { ...d.replay, look } };
}

/** The table alone, as the player and the export draw it under the reel's own layers: no texts, sounds, badge, watermark or end card. */
export function tableDoc(replay: ReplayDoc): ReelDoc {
    return { v: 1, hookId: null, layers: [], endCard: false, endCardSeconds: 0, safeArea: 'off', watermark: false, replay } as ReelDoc;
}

