// lib/hand/end-card-music.ts
//
// The end card's built-in music beds: short instrumental loops drawn with
// ElevenLabs and picked by a model that listened to three takes of each
// (apps/backend/scripts/make-music.mjs), bundled in assets/music/. The names
// are the tracks' own; the moods are in the app's language. A bed or the
// creator's own sound plays under the end card (lib/hand/end-card-design
// CardMusic), in the editor's preview and mixed into the export.

import { useEffect, useMemo, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import { Asset } from 'expo-asset';
import { t } from '@/lib/i18n';
import { soundEffect, soundEffectUri } from '@/lib/hand/sfx';
import type { AudioLayer } from '@/lib/hand/store';
import type { EndCardDesign } from '@/lib/hand/end-card-design';

export interface MusicBed {
    id: 'neon-nights' | 'high-roller' | 'felt-smoke' | 'jackpot' | 'big-stage';
    name: string;
    /** Seconds, as drawn. */
    length: number;
    source: number;
}

export const MUSIC_BEDS: MusicBed[] = [
    { id: 'neon-nights', name: 'Neon Nights', length: 10, source: require('@/assets/music/neon-nights.m4a') },
    { id: 'high-roller', name: 'High Roller', length: 10, source: require('@/assets/music/high-roller.m4a') },
    { id: 'felt-smoke', name: 'Felt & Smoke', length: 9.89, source: require('@/assets/music/felt-smoke.m4a') },
    { id: 'jackpot', name: 'Jackpot', length: 8.73, source: require('@/assets/music/jackpot.m4a') },
    { id: 'big-stage', name: 'Big Stage', length: 7.55, source: require('@/assets/music/big-stage.m4a') },
];

/** The bed's mood, in the app's language. */
export const moodOf = (id: MusicBed['id']) => t.hand.endCard.moods[id];

export const musicBed = (id: string | undefined) => MUSIC_BEDS.find((m) => m.id === id);

const DIR = `${FileSystem.documentDirectory}music/`;

/** A file the player and ffmpeg can open: a bed copied out of the app once, or the creator's own file as it is. */
export async function musicFile(m: { id: string; uri?: string }): Promise<string | null> {
    if (m.uri) return m.uri;
    const bed = musicBed(m.id);
    if (!bed) return null;
    const to = `${DIR}${bed.id}.m4a`;
    if ((await FileSystem.getInfoAsync(to)).exists) return to;
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
    const asset = Asset.fromModule(bed.source);
    await asset.downloadAsync();
    if (!asset.localUri) return null;
    await FileSystem.copyAsync({ from: asset.localUri, to });
    return to;
}

/** The file each of the design's music and sounds plays from; null for one that can't be found. */
export async function endCardSoundFile(x: { id: string; fx?: string; uri?: string }): Promise<string | null> {
    if (x.fx) {
        const fx = soundEffect(x.fx);
        return fx ? soundEffectUri(fx) : null;
    }
    return musicFile(x);
}

/**
 * The end card's music and sounds as sound layers for the preview
 * (lib/hand/layer-sounds), `start` seconds into the timeline they play on: 0 in
 * the end card editor, the clip's end in a reel.
 */
export function useEndCardSounds(design: EndCardDesign | null, start: number): AudioLayer[] {
    const [files, setFiles] = useState<Record<string, string>>({});
    const want = design ? [...(design.music ? [design.music] : []), ...design.sounds] : [];
    const key = want.map((x) => `${x.id}:${x.uri ?? ''}`).join('|');
    useEffect(() => {
        let live = true;
        void (async () => {
            const out: Record<string, string> = {};
            for (const x of want) { const f = await endCardSoundFile(x); if (f) out[x.id] = f; }
            if (live) setFiles(out);
        })().catch(() => {});
        return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    return useMemo(() => {
        if (!design) return [];
        const end = start + design.duration;
        const layer = (id: string, name: string, at: number, volume: number): AudioLayer[] => (files[id]
            ? [{ id: `endcard:${id}`, kind: 'audio', uri: files[id], name, offset: 0, length: design.duration, volume, from: start + at, to: end }]
            : []);
        return [
            ...(design.music ? layer(design.music.id, design.music.name, 0, design.music.volume) : []),
            ...design.sounds.flatMap((sd) => layer(sd.id, sd.name, sd.at, sd.volume)),
        ];
    }, [design, files, start]);
}
