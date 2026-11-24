// lib/hand/sound-levels.ts
//
// How loud the reel's sounds are, as the editor's Audio panel sets them: one
// slider for all the sound effects together, and, under it, one for each sound.
//
// The levels sit on top of each sound's own volume rather than replacing it,
// so they last when the sounds are laid out again:
//   - all sound effects: `fxVolume` on a filmed reel; on a table replay the
//     replay's own `volume`, which the web and its export read as well
//   - an auto sound: `soundGains[id]` (auto sounds are rebuilt whenever the
//     hand changes, with the same ids)
//   - a replay's table sounds: each moment's volume in `replay.sounds`
//   - anything added by hand (a voice-over, music, an effect): its own volume
// heard() is what the preview plays and the export mixes.

import { roleOf } from '@/lib/hand/autosound';
import type { AudioLayer, HandDraft } from '@/lib/hand/store';
import { isTableSound, withReplay } from '@/lib/replay/draft';
import { CUE_KINDS, timelineOf, type CueKind } from '@/lib/replay/web/replay';

/** The most a level goes up to: half again as loud. */
export const MAX_LEVEL = 1.5;

/** The reel's sound effects all together. */
export const fxLevel = (d: HandDraft): number => (d.replay ? d.replay.volume ?? 1 : d.fxVolume ?? 1);

export function withFxLevel(d: HandDraft, v: number): HandDraft {
    const volume = Math.max(0, Math.min(MAX_LEVEL, v));
    return d.replay ? withReplay(d, { ...d.replay, volume }) : { ...d, fxVolume: volume };
}

/**
 * How loud a sound plays, every level applied. A replay's table sounds have
 * theirs in them already. `preview`: for the editor's players, which stop at
 * full volume: an auto sound turned up past it to sit over a loud clip (2.25 on
 * some) is capped first and the levels applied after, so a slider is heard to
 * move it; the export mixes the real product.
 */
export function heard(d: HandDraft, l: AudioLayer, preview = false): number {
    const base = preview ? Math.min(1, l.volume) : l.volume;
    if (isTableSound(l)) return base;
    const gain = l.auto ? d.soundGains?.[l.id] ?? 1 : 1;
    const fx = roleOf(l) === 'fx' ? fxLevel(d) : 1;
    return base * gain * fx;
}

/** One row of the panel's "each sound" list. */
export type SoundRow =
    | { key: string; kind: 'cue'; cue: CueKind; value: number }
    | { key: string; kind: 'gain' | 'layer'; id: string; name: string; value: number };

/**
 * The sounds to set one by one: on a replay each kind of moment the hand has
 * (chips, cards, checks…), then whatever was added by hand; on a filmed reel
 * each sound that plays, in order.
 */
export function soundRows(d: HandDraft, playing: AudioLayer[]): SoundRow[] {
    const added = (l: AudioLayer): SoundRow => (l.auto
        ? { key: l.id, kind: 'gain', id: l.id, name: l.name, value: d.soundGains?.[l.id] ?? 1 }
        : { key: l.id, kind: 'layer', id: l.id, name: l.name, value: l.volume });
    if (d.replay) {
        const present = new Set(timelineOf(d.replay).cues.map((c) => c.kind));
        const cues: SoundRow[] = CUE_KINDS.filter((k) => present.has(k.kind) && d.replay!.sounds?.[k.kind]?.fx !== null)
            .map((k) => ({ key: `cue:${k.kind}`, kind: 'cue', cue: k.kind, value: d.replay!.sounds?.[k.kind]?.volume ?? 1 }));
        return [...cues, ...playing.filter((l) => !isTableSound(l)).map(added)];
    }
    return [...playing].sort((a, b) => a.from - b.from).map(added);
}

/** The draft with one row's level set. */
export function withRowLevel(d: HandDraft, row: SoundRow, v: number): HandDraft {
    const value = Math.max(0, Math.min(MAX_LEVEL, v));
    if (row.kind === 'cue') {
        if (!d.replay) return d;
        const def = CUE_KINDS.find((k) => k.kind === row.cue)!;
        const own = d.replay.sounds?.[row.cue];
        return withReplay(d, { ...d.replay, sounds: { ...d.replay.sounds, [row.cue]: { fx: own ? own.fx : def.fx, volume: value } } });
    }
    if (row.kind === 'gain') return { ...d, soundGains: { ...d.soundGains, [row.id]: value } };
    return { ...d, layers: (d.layers ?? []).map((l) => (l.id === row.id && l.kind === 'audio' ? { ...l, volume: value } : l)) };
}
