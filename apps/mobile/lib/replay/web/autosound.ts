// GENERATED from apps/web/src/lib/reel/autosound.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/autosound.ts
//
// The sound effects the reel puts on a hand by itself, each on the moment it
// belongs to (the phone's apps/mobile/lib/hand/autosound.ts). The read already
// knows those moments exactly, so nothing has to watch the video to find them:
//
//   hook    — a pop as the hook appears
//   shown   — a whoosh as the opponent's cards come in
//   flop / turn / river — a card flip on each street
//   sweat   — a riser that ends on a river that can still turn it
//   swing   — an impact on the card that swung it, a gasp on the one that took it away
//   result  — a sting on the stamp: a win jingle, a sad trombone, a game-over
//   outro   — a whoosh into the end card
//
// The rules a sound designer keeps: the clip's own sound comes first, so the
// less important sounds stay off a moment where the players shout or cheer
// (ReelDoc.loudness); no two sounds within half a second, the stronger one
// stays; no built-in sound twice in one reel; less is better than cluttered.
// Each effect is set against the clip's level at its moment: a big hit just
// under the players, a pop well under them.
//
// How many play is the reel's Sounds level, 0..1, apart from How busy: each
// sound has a priority and plays while the level is at least 1 − priority
// (presentSounds), so Subtle keeps the swing, the river and the result,
// Balanced adds the other streets, the riser and the end card, Loud keeps
// everything, and Off none. The sounds are ordinary audio layers marked
// `sound.auto`, laid out again whenever the hand changes (withSounds,
// sameSounds). A reel in a style kit plays the kit's own sound for each moment
// it has one, and the built-in sound for the rest.
//
// Pure: runs in the editor and in the backend's export (synced by
// apps/backend/scripts/sync-renderer.mjs), so only relative imports.

import { SOUND_EFFECTS, soundEffect } from './end-card';
import type { KitDef } from './kit';
import type { AutoCue, KitSoundSlot, ReadResult, ReelDoc, ReelLayer, Street } from './types';

export const DEFAULT_SOUNDS = 0.6;

/** The stops on the Sounds slider. */
export const SOUND_STOPS = [
    { value: 0, label: 'Off' },
    { value: 0.35, label: 'Subtle' },
    { value: 0.6, label: 'Balanced' },
    { value: 1, label: 'Loud' },
] as const;

/** The reel's Sounds level: its own, else the creator's default, else Balanced. */
export function soundLevelOf(doc: Pick<ReelDoc, 'sounds'>, profileSounds?: number | null): number {
    const v = doc.sounds ?? profileSounds ?? DEFAULT_SOUNDS;
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : DEFAULT_SOUNDS;
}

/** The nearest stop's name: "Balanced". */
export function soundsLabel(v: number): string {
    return SOUND_STOPS.reduce<(typeof SOUND_STOPS)[number]>((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a), SOUND_STOPS[0]).label;
}

/** The layers with the auto sounds the Sounds level leaves out taken away; everything else as it is. */
export function presentSounds<T extends ReelLayer>(layers: T[], level: number): T[] {
    return layers.filter((l) => l.kind !== 'audio' || !l.sound?.auto || (level > 0.01 && (l.priority ?? 1) >= 1 - level - 1e-6));
}

/** Seconds two sounds keep apart; the weaker of two closer ones goes. */
const MIN_GAP = 0.5;
/** A moment in the clip this much louder than its usual level (and loud in itself) is a shout or a cheer. */
const REACTION_DB = 10;
const REACTION_FLOOR = -30;
/** Sounds this important play over a reaction anyway (the mix ducks them under it). */
const OVER_REACTIONS = 0.85;
/** The river can still turn it while the leader is below this on the turn: the others have 15% or more. */
const CLOSE = 85;
/** The level every effect file is made at: dB, average over its sounding part. */
const FX_LEVEL = -20;
/** How far an effect may be turned down or up to sit with the clip around it, dB. */
const FIT = { min: -6, max: 9 };

interface Cue {
    event: AutoCue;
    at: number;
    /**
     * Candidate effects: the kit's own first (`kit:impact`), then built-in ones;
     * the first unused built-in is taken (no sound twice in a reel), while a
     * kit's sound may come back (its card flip on every street).
     */
    fx: string[];
    priority: number;
    volume: number;
    /** How far under the clip's level at that moment it sits, dB. */
    under: number;
    /** Starts this far into the sound, so a riser ends on the river however short the turn was. */
    offset?: number;
    /** May run past the clip's end, into the end card. */
    free?: boolean;
}

/** A sound a cue can play: a built-in effect or one of the kit's. */
interface Fx { id: string; name: string; length: number; src: string }

const SLOT_NAME: Record<KitSoundSlot, string> = { pop: 'Pop', whoosh: 'Whoosh', card: 'Card', 'card-2': 'Card', impact: 'Impact', riser: 'Riser', win: 'Win', lose: 'Lose' };

type StampKind = 'none' | 'win' | 'eliminated' | 'win-eliminated' | 'doubled' | 'bad-beat' | 'cooler';
/** The editor's stamp words (ToolPanels STAMPS, chat.ts STAMP_TEXT) as the result they stand for. */
const STAMP_KIND: Record<string, StampKind> = {
    WIN: 'win', 'SHIP IT': 'win', 'HERO CALL': 'win', 'DOUBLED UP': 'doubled', 'BAD BEAT': 'bad-beat', COOLER: 'cooler', ELIMINATED: 'eliminated',
};

export interface AutoSoundInput {
    doc: ReelDoc;
    read: ReadResult | null;
    /** The clip's length, seconds. */
    clip: number;
    /** The reel's style kit, for its own sounds; null plays the built-in ones. */
    kit?: KitDef | null;
    /** Different reels get different takes of the same kind of sound: the reel's id. */
    seed?: string;
}

/** The auto sounds for the hand, as audio layers. Ids follow the moment (`auto-river`), so laying them out again keeps them. */
export function autoSounds({ doc, read, clip, kit, seed: seedText = '' }: AutoSoundInput): ReelLayer[] {
    const dur = clip > 0 ? clip : 0;
    if (!dur || !read) return [];
    const at = (s: 'flop' | 'turn' | 'river') => read.reveals[s]?.t ?? null;
    const flop = at('flop'), turn = at('turn'), river = at('river');
    const seed = [...seedText].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const vary = (pool: string[]) => pool.map((_, i) => pool[(seed + i) % pool.length]);
    const sounds = kit?.pieces.sounds;
    // The kit's sound for a slot, where it has one, ahead of the built-in candidates.
    const withKit = (slots: KitSoundSlot[], builtIn: string[]) => [...slots.filter((s) => sounds?.[s]?.url).map((s) => `kit:${s}`), ...builtIn];
    const fxOf = (id: string): Fx | null => {
        if (id.startsWith('kit:')) {
            const slot = id.slice(4) as KitSoundSlot, s = sounds?.[slot];
            return s?.url ? { id, name: `${kit!.name} · ${SLOT_NAME[slot]}`, length: s.length > 0 ? s.length : 1, src: s.url } : null;
        }
        const fx = soundEffect(id);
        return fx ? { id, name: fx.name, length: fx.length, src: fx.src } : null;
    };

    const cues: Cue[] = [];
    const hook = doc.layers.find((l) => l.id === doc.hookId);
    if (hook && hook.kind === 'text' && hook.from < 0.1 && hook.text?.trim()) cues.push({ event: 'hook', at: 0.05, fx: withKit(['pop'], vary(['pop', 'pop-2', 'pop-3'])), priority: 0.4, volume: 0.55, under: 5 });
    const shown = read.shown.far?.t ?? flop;
    if (shown !== null && shown > 0.5) cues.push({ event: 'shown', at: shown - 0.15, fx: withKit(['whoosh'], vary(['whoosh', 'whoosh-2', 'zoom-whoosh'])), priority: 0.3, volume: 0.45, under: 5 });
    if (flop !== null && flop > 0.1) cues.push({ event: 'flop', at: flop, fx: withKit(['card', 'card-2'], ['card-flip-3', 'card-flip']), priority: 0.55, volume: 0.7, under: 3 });
    if (turn !== null && turn > 0.1) cues.push({ event: 'turn', at: turn, fx: withKit(['card-2', 'card'], ['card-flip', 'card-flip-2']), priority: 0.5, volume: 0.7, under: 3 });
    if (river !== null && river > 0.1) cues.push({ event: 'river', at: river, fx: withKit(['card', 'card-2'], ['card-flip-2', 'card-flip']), priority: 0.75, volume: 0.75, under: 3 });

    // A river that can still turn it: a riser that ends on it, starting no earlier than just after the turn.
    const onTurn = read.equity?.streets.find((s) => s.street === 'turn');
    const leader = onTurn ? Math.max(onTurn.near, onTurn.far, ...onTurn.others) : 100;
    const riser = withKit(['riser'], vary(['riser', 'riser-2'])).map(fxOf).find((x): x is Fx => !!x);
    if (turn !== null && river !== null && river - turn >= 1.2 && leader < CLOSE && riser) {
        const start = Math.max(turn + 0.3, river - riser.length);
        cues.push({ event: 'sweat', at: start, fx: [riser.id], priority: 0.6, volume: 0.5, under: 4, offset: riser.length - (river - start) });
    }

    const key = keyMoment(read);
    if (key?.kind === 'hit') cues.push({ event: 'swing', at: key.at, fx: withKit(['impact'], vary(['boom', 'impact-2', 'impact-3', 'braam'])), priority: 0.9, volume: 0.8, under: 1 });
    if (key?.kind === 'beat') cues.push({ event: 'swing', at: key.at, fx: vary(['crowd-ooh', 'gasp']), priority: 0.9, volume: 0.7, under: 1 });

    // The result: the stamp's word, else who the read says won.
    const stampLayer = doc.layers.find((l) => l.kind === 'stamp' && l.text?.trim());
    const word = stampLayer?.text?.trim().toUpperCase();
    const stamp: StampKind = word ? (STAMP_KIND[word] ?? (read.equity?.winner === 'near' ? 'win' : 'none')) : 'none';
    const resultAt = stampLayer?.from ?? river ?? dur * 0.8;
    const won = withKit(['win'], []), lost = withKit(['lose'], []);
    const sting: Partial<Record<StampKind, string[]>> = {
        win: [...won, ...vary(['win-jingle', 'fanfare'])], 'win-eliminated': [...won, 'fanfare', 'win-jingle'], doubled: [...won, 'cha-ching', 'win-jingle'],
        'bad-beat': [...lost, ...vary(['sad-trombone', 'sad-violin'])], eliminated: [...lost, ...vary(['fail', 'crowd-aww'])], cooler: [...lost, 'dramatic-sting', 'crowd-ooh'],
    };
    if (sting[stamp] && resultAt < dur) cues.push({ event: 'result', at: resultAt, fx: sting[stamp]!, priority: 0.95, volume: 0.7, under: 1 });

    // Into the end card: it covers the clip's sound stopping.
    if (doc.endCard) cues.push({ event: 'outro', at: Math.max(0, dur - 0.2), fx: withKit(['whoosh'], vary(['whoosh-3', 'whoosh-2', 'whoosh'])), priority: 0.45, volume: 0.5, under: 5, free: true });

    // Off the players' reactions, unless it matters more than they do.
    const loud = reactions(doc.loudness);
    const clear = cues.filter((c) => c.priority >= OVER_REACTIONS || !loud(c.at - 0.1, c.at + 0.6));

    // Half a second apart: the stronger of two closer sounds stays.
    const kept: Cue[] = [];
    for (const c of [...clear].sort((a, b) => b.priority - a.priority)) {
        if (kept.every((k) => Math.abs(k.at - c.at) >= MIN_GAP)) kept.push(c);
    }

    const used = new Set<string>();
    const around = levelAround(doc.loudness);
    return kept.sort((a, b) => a.at - b.at).flatMap((c): ReelLayer[] => {
        const fx = c.fx.filter((id) => id.startsWith('kit:') || !used.has(id)).map(fxOf).find((x): x is Fx => !!x);
        if (!fx || c.at >= dur) return [];
        used.add(fx.id);
        const offset = Math.max(0, Math.min(fx.length - 0.05, c.offset ?? 0));
        const to = c.at + fx.length - offset;
        // Set against the clip at that moment (unmeasured: as made).
        const level = around(c.at - 0.2, c.at + Math.min(0.6, fx.length - offset));
        const fit = level === null ? 0 : Math.max(FIT.min, Math.min(FIT.max, level - c.under - FX_LEVEL));
        return [{
            id: `auto-${c.event}`, kind: 'audio', from: Math.max(0, c.at), until: c.free ? to : Math.min(to, dur), priority: c.priority,
            sound: { src: fx.src, name: fx.name, offset, length: fx.length, volume: Math.round(c.volume * 10 ** (fit / 20) * 100) / 100, auto: c.event, role: 'fx' },
        }];
    });
}

/** The doc with its auto sounds laid out again; every other layer as it is. */
export function withSounds(doc: ReelDoc, sounds: ReelLayer[]): ReelDoc {
    return { ...doc, layers: [...doc.layers.filter((l) => l.kind !== 'audio' || !l.sound?.auto), ...sounds] };
}

/** Same auto sounds, same times: nothing to save. */
export function sameSounds(a: ReelLayer[], b: ReelLayer[]): boolean {
    const key = (ls: ReelLayer[]) => ls.filter((l) => l.kind === 'audio' && !!l.sound?.auto)
        .map((l) => `${l.id}:${l.sound!.src}:${l.from.toFixed(2)}:${l.until.toFixed(2)}:${l.sound!.offset.toFixed(2)}:${l.sound!.volume}:${l.priority}`).join('|');
    return key(a) === key(b);
}

/** How the export mixes a sound: its own role, else guessed from what it is. */
export function roleOf(l: Pick<ReelLayer, 'sound'>): 'fx' | 'voice' | 'music' {
    const s = l.sound;
    if (!s) return 'fx';
    if (s.role) return s.role;
    if (s.auto) return 'fx';
    if (s.name.startsWith('Voice-over')) return 'voice';
    return SOUND_EFFECTS.some((e) => e.src === s.src || e.name === s.name) ? 'fx' : 'music';
}

// ── The key moment ────────────────────────────────────────────────────

/**
 * Where the filmer's equity swung it (the phone's autoedit keyMoment, without
 * the caption): won, and one street swung it 30 points or more — that street
 * ("hit"); won from 55% or more without a swing — the river ("hold"); lost
 * after being 70% or more — the street it went away on ("beat"). Only when the
 * read knows whose hand is the filmer's and both hands are known.
 */
export function keyMoment(read: ReadResult): { at: number; kind: 'hit' | 'hold' | 'beat' } | null {
    if (!read.hero || !read.equity || read.near.some((c) => !c) || read.far.some((c) => !c)) return null;
    const order: Street[] = ['preflop', 'flop', 'turn', 'river'];
    const eq = order.flatMap((street) => {
        const s = read.equity!.streets.find((x) => x.street === street);
        return s ? [{ street, eq: s.near }] : [];
    });
    const last = eq[eq.length - 1];
    if (!last || last.street !== 'river') return null;
    const won = last.eq >= 99.5, lost = last.eq <= 0.5;
    if (!won && !lost) return null;
    const when = (street: Street) => (street === 'preflop' ? null : read.reveals[street]?.t ?? null);
    const steps = eq.slice(1).map((x, i) => ({ street: x.street, delta: x.eq - eq[i].eq }));
    if (won) {
        const swing = steps.filter((s) => s.delta >= 30 && when(s.street) !== null).sort((a, b) => b.delta - a.delta)[0];
        if (swing) return { at: when(swing.street)!, kind: 'hit' };
        const river = when('river') ?? when('turn') ?? when('flop');
        return eq[0].eq >= 55 && river !== null ? { at: river, kind: 'hold' } : null;
    }
    const peak = eq.findIndex((x) => x.eq >= 70);
    if (peak < 0) return null;
    const fall = steps.slice(peak).filter((s) => s.delta < 0 && when(s.street) !== null).sort((a, b) => a.delta - b.delta)[0];
    return fall ? { at: when(fall.street)!, kind: 'beat' } : null;
}

// ── The clip's loudness ───────────────────────────────────────────────

/** Whether the clip is loud in [from, to): a stretch well above its usual level, which on these clips is the players and the rail reacting. */
function reactions(loudness: number[] | undefined): (from: number, to: number) => boolean {
    if (!loudness?.length) return () => false;
    const sorted = [...loudness].sort((a, b) => a - b);
    const usual = sorted[Math.floor(sorted.length / 2)];
    const line = Math.max(usual + REACTION_DB, REACTION_FLOOR);
    return (from, to) => {
        for (let i = Math.max(0, Math.floor(from * 10)); i < Math.min(loudness.length, Math.ceil(to * 10)); i++) {
            if (loudness[i] >= line) return true;
        }
        return false;
    };
}

/** The clip's loudest level in [from, to), dB, or null where it wasn't measured. */
function levelAround(loudness: number[] | undefined): (from: number, to: number) => number | null {
    return (from, to) => {
        if (!loudness?.length) return null;
        let top = -Infinity;
        for (let i = Math.max(0, Math.floor(from * 10)); i < Math.min(loudness.length, Math.ceil(to * 10)); i++) top = Math.max(top, loudness[i]);
        return Number.isFinite(top) ? top : null;
    };
}
