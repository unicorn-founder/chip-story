// lib/hand/autosound.ts
//
// The sound effects auto edit puts on a hand reel, each on the moment it
// belongs to. The app already knows those moments exactly, so nothing has to
// watch the video to find them:
//
//   hook    — a pop as the hook appears
//   shown   — a whoosh as the runout overlay comes in
//   flop / turn / river — a card flip on each street (three cards on the flop)
//   sweat   — a riser that ends on a river that can still turn it
//   swing   — an impact on the card that swung it, a gasp on the one that took it away
//   result  — a sting on the stamp: a win jingle, a sad trombone, a game-over
//   outro   — a whoosh into the end card
//
// The rules a sound designer keeps (after Mark Pyvovarov's SFX prompt): the
// clip's own sound comes first, so the less important sounds stay off a moment
// where the players shout or cheer (the draft's `loudness`); no two sounds
// within half a second, the stronger one stays; no sound twice in one reel;
// less is better than cluttered. Each effect is set against the clip's level
// at its moment: a big hit just under the players, a pop well under them.
//
// How many play is the reel's Sounds level, 0..1, apart from How busy: each
// sound has a priority and plays while the level is at least 1 − priority, so
// Subtle keeps the swing, the river and the result, Balanced adds the other
// streets, the riser, the hook and the end card, Loud keeps everything, and
// Off none. The sounds are ordinary sound layers marked `auto`, laid out again
// whenever the hand changes. A reel in a style kit plays the kit's own sound
// for each moment it has one, and the built-in sound for the rest. Pure.

import type { AudioLayer, HandDraft, ReelLayer, StampKind } from '@/lib/hand/store';
import type { OverlayState } from '@/lib/hand/timeline';
import { getCreator } from '@/lib/hand/creator';
import { soundEffect, sfxPath } from '@/lib/hand/sfx';
import type { KitSoundSlot } from '@/lib/hand/kits';
import { t } from '@/lib/i18n';

export const DEFAULT_SOUNDS = 0.6;

/** The stops on the Sounds slider, named in the app's language. */
export const SOUND_STOPS = [
    { value: 0, get label() { return t.reel.sounds.off; } },
    { value: 0.35, get label() { return t.reel.sounds.subtle; } },
    { value: 0.6, get label() { return t.reel.sounds.balanced; } },
    { value: 1, get label() { return t.reel.sounds.loud; } },
] as const;

/** The draft's Sounds level: its own, else the creator's default. */
export function soundsOf(d: HandDraft): number {
    return d.sounds ?? getCreator()?.sounds ?? DEFAULT_SOUNDS;
}

/** The nearest stop's name: "Balanced". */
export function soundsLabel(v: number): string {
    return SOUND_STOPS.reduce((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a)).label;
}

/** The layers with the auto sounds the Sounds level leaves out taken away; everything else as it is. */
export function presentSounds<T extends ReelLayer>(layers: T[], level: number): T[] {
    return layers.filter((l) => l.kind !== 'audio' || !l.auto || (level > 0.01 && (l.priority ?? 1) >= 1 - level - 1e-6));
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
/** The level every effect file is made at (make-sfx.mjs, kits/sounds.ts): dB, average over its sounding part. */
const FX_LEVEL = -20;
/** How far an effect may be turned down or up to sit with the clip around it, dB. */
const FIT = { min: -6, max: 9 };

interface Cue {
    event: string;
    at: number;
    /**
     * Candidate effects: the reel's style kit's own first (`kit:impact`), then
     * built-in ones; the first unused built-in is taken (no sound twice in a
     * reel), while a kit's sound may come back (its card flip on every street).
     */
    fx: string[];
    priority: number;
    volume: number;
    /**
     * How far under the clip's level at that moment it sits, dB: a big hit just
     * under the players, a pop well under. A loud table would bury an effect
     * made at one fixed level; a quiet one would make it blare.
     */
    under: number;
    /** Starts this far into the sound, so a riser ends on the river however short the turn was. */
    offset?: number;
    /** May run past the clip's end, into the end card. */
    free?: boolean;
}

/** A sound a cue can play: a built-in effect or one of the kit's. */
interface Fx { id: string; name: string; length: number; uri: string }

/** A kit sound's name on its layer, after the kit's: "Chipmon · Win". */
const slotName = (slot: KitSoundSlot): string => (slot === 'card-2' ? t.reel.sfx.kit.card : t.reel.sfx.kit[slot]);

export interface SoundMoments {
    /** The hook shows from the first frame. */
    hook: boolean;
    /** The key moment's street, and whether it swung it my way, held, or took it away (lib/hand/autoedit keyMoment). */
    key: { at: number; kind: 'hit' | 'hold' | 'beat' } | null;
    stamp: StampKind;
    /** When the result is decided: the stamp's start. */
    resultAt: number;
    /** An end card follows the clip. */
    endCard: boolean;
    /** The reel's style kit's own sounds (lib/hand/kits kitSounds), played in place of the built-in ones. */
    kit?: { name: string; sounds: Partial<Record<KitSoundSlot, { uri: string; length: number }>> };
}

/** The auto sounds for the hand, as sound layers. Ids follow the moment, so laying them out again keeps them. */
export function autoSounds(d: HandDraft, states: OverlayState[], m: SoundMoments): AudioLayer[] {
    const dur = d.clip.duration > 0 ? d.clip.duration : 0;
    if (!dur) return [];
    const { flop, turn, river } = d.reveals;
    // Different reels get different takes of the same kind of sound.
    const seed = [...d.id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const vary = (pool: string[]) => pool.map((_, i) => pool[(seed + i) % pool.length]);
    // The kit's sound for a slot, where it has one, ahead of the built-in candidates.
    const kit = (slots: KitSoundSlot[], builtIn: string[]) => [...slots.filter((s) => m.kit?.sounds[s]).map((s) => `kit:${s}`), ...builtIn];
    const fxOf = (id: string): Fx | null => {
        if (id.startsWith('kit:')) {
            const slot = id.slice(4) as KitSoundSlot, s = m.kit?.sounds[slot];
            return s ? { id, name: `${m.kit!.name} · ${slotName(slot)}`, length: s.length, uri: s.uri } : null;
        }
        const fx = soundEffect(id);
        return fx ? { id, name: fx.name, length: fx.length, uri: sfxPath(id) } : null;
    };

    const cues: Cue[] = [];
    if (m.hook) cues.push({ event: 'hook', at: 0.05, fx: kit(['pop'], vary(['pop', 'pop-2', 'pop-3'])), priority: 0.4, volume: 0.55, under: 5 });
    const shown = d.farShownAt ?? flop;
    if (shown !== null && shown > 0.5) cues.push({ event: 'shown', at: shown - 0.15, fx: kit(['whoosh'], vary(['whoosh', 'whoosh-2', 'zoom-whoosh'])), priority: 0.3, volume: 0.45, under: 5 });
    if (flop !== null && flop > 0.1) cues.push({ event: 'flop', at: flop, fx: kit(['card', 'card-2'], ['card-flip-3', 'card-flip']), priority: 0.55, volume: 0.7, under: 3 });
    if (turn !== null && turn > 0.1) cues.push({ event: 'turn', at: turn, fx: kit(['card-2', 'card'], ['card-flip', 'card-flip-2']), priority: 0.5, volume: 0.7, under: 3 });
    if (river !== null && river > 0.1) cues.push({ event: 'river', at: river, fx: kit(['card', 'card-2'], ['card-flip-2', 'card-flip']), priority: 0.75, volume: 0.75, under: 3 });

    // A river that can still turn it: a riser that ends on it, starting no earlier than just after the turn.
    const onTurn = states.find((s) => s.street === 'turn');
    const leader = Math.max(...(onTurn?.rows.map((r) => r.equity ?? 0) ?? [100]));
    const riser = kit(['riser'], vary(['riser', 'riser-2'])).map(fxOf).find((x): x is Fx => !!x);
    if (turn !== null && river !== null && river - turn >= 1.2 && leader < CLOSE && riser) {
        const start = Math.max(turn + 0.3, river - riser.length);
        cues.push({ event: 'sweat', at: start, fx: [riser.id], priority: 0.6, volume: 0.5, under: 4, offset: riser.length - (river - start) });
    }

    if (m.key?.kind === 'hit') cues.push({ event: 'swing', at: m.key.at, fx: kit(['impact'], vary(['boom', 'impact-2', 'impact-3', 'braam'])), priority: 0.9, volume: 0.8, under: 1 });
    if (m.key?.kind === 'beat') cues.push({ event: 'swing', at: m.key.at, fx: vary(['crowd-ooh', 'gasp']), priority: 0.9, volume: 0.7, under: 1 });

    const won = kit(['win'], []), lost = kit(['lose'], []);
    const sting: Partial<Record<StampKind, string[]>> = {
        win: [...won, ...vary(['win-jingle', 'fanfare'])], 'win-eliminated': [...won, 'fanfare', 'win-jingle'], doubled: [...won, 'cha-ching', 'win-jingle'],
        'bad-beat': [...lost, ...vary(['sad-trombone', 'sad-violin'])], eliminated: [...lost, ...vary(['fail', 'crowd-aww'])], cooler: [...lost, 'dramatic-sting', 'crowd-ooh'],
    };
    if (sting[m.stamp] && m.resultAt < dur) cues.push({ event: 'result', at: m.resultAt, fx: sting[m.stamp]!, priority: 0.95, volume: 0.7, under: 1 });

    // Into the end card: it covers the clip's sound stopping.
    if (m.endCard) cues.push({ event: 'outro', at: Math.max(0, dur - 0.2), fx: kit(['whoosh'], vary(['whoosh-3', 'whoosh-2', 'whoosh'])), priority: 0.45, volume: 0.5, under: 5, free: true });

    // Off the players' reactions, unless it matters more than they do.
    const loud = reactions(d.loudness);
    const clear = cues.filter((c) => c.priority >= OVER_REACTIONS || !loud(c.at - 0.1, c.at + 0.6));

    // Half a second apart: the stronger of two closer sounds stays.
    const kept: Cue[] = [];
    for (const c of [...clear].sort((a, b) => b.priority - a.priority)) {
        if (kept.every((k) => Math.abs(k.at - c.at) >= MIN_GAP)) kept.push(c);
    }

    const used = new Set<string>();
    const around = levelAround(d.loudness);
    return kept.sort((a, b) => a.at - b.at).flatMap((c): AudioLayer[] => {
        const fx = c.fx.filter((id) => id.startsWith('kit:') || !used.has(id)).map(fxOf).find((x): x is Fx => !!x);
        if (!fx || c.at >= dur) return [];
        used.add(fx.id);
        const offset = Math.max(0, Math.min(fx.length - 0.05, c.offset ?? 0));
        const to = c.at + fx.length - offset;
        // Set against the clip at that moment (unmeasured: as made).
        const level = around(c.at - 0.2, c.at + Math.min(0.6, fx.length - offset));
        const fit = level === null ? 0 : Math.max(FIT.min, Math.min(FIT.max, level - c.under - FX_LEVEL));
        return [{
            id: `auto-${c.event}`, kind: 'audio', uri: fx.uri, name: fx.name, offset, length: fx.length,
            volume: Math.round(c.volume * 10 ** (fit / 20) * 100) / 100,
            from: Math.max(0, c.at), to: c.free ? to : Math.min(to, dur), priority: c.priority, auto: c.event, role: 'fx',
        }];
    });
}

/** The draft's sound layers with its auto sounds laid out again. */
export function withSounds(d: HandDraft, sounds: AudioLayer[]): HandDraft {
    return { ...d, layers: [...(d.layers ?? []).filter((l) => l.kind !== 'audio' || !l.auto), ...sounds] };
}

/** Same sounds, same times: nothing to save. */
export function sameSounds(a: ReelLayer[], b: ReelLayer[]): boolean {
    const key = (ls: ReelLayer[]) => ls.filter((l): l is AudioLayer => l.kind === 'audio' && !!l.auto)
        .map((l) => `${l.id}:${l.uri}:${l.from.toFixed(2)}:${l.to.toFixed(2)}:${l.offset.toFixed(2)}:${l.volume}:${l.priority}`).join('|');
    return key(a) === key(b);
}

/**
 * Whether the clip is loud in [from, to): a stretch well above its usual
 * level, which on these clips is the players and the rail reacting.
 */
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

/** How the export mixes a sound: its own role, else guessed from how it was added. */
export function roleOf(l: AudioLayer): 'fx' | 'voice' | 'music' {
    if (l.role) return l.role;
    if (l.name.startsWith('Voice-over')) return 'voice';
    return soundEffect(l.name, 'name') ? 'fx' : 'music';
}
