// lib/hand/sfx.ts
//
// The sound effects a hand reel can use (Audio → Sound FX): synthesized by
// tools/make-sfx.py into assets/sfx/, so there is no licence to track. Adding
// one copies the bundled file into the draft's work dir and puts it on the reel
// as an ordinary sound layer (lib/hand/store AudioLayer), trimmed and mixed
// into the export like any other.

import * as FileSystem from 'expo-file-system/legacy';
import { Asset } from 'expo-asset';
import type { IconName } from '@/components/cs/icon';

export interface SoundEffect {
    id: string;
    name: string;
    /** Seconds; what tools/make-sfx.py printed. */
    length: number;
    icon: IconName;
    source: number;
}

export const SOUND_EFFECTS: SoundEffect[] = [
    { id: 'whoosh', name: 'Whoosh', length: 0.9, icon: 'zap', source: require('@/assets/sfx/whoosh.m4a') },
    { id: 'riser', name: 'Riser', length: 2.6, icon: 'trending-up', source: require('@/assets/sfx/riser.m4a') },
    { id: 'boom', name: 'Boom', length: 1.8, icon: 'zap', source: require('@/assets/sfx/boom.m4a') },
    { id: 'ding', name: 'Ding', length: 1.8, icon: 'bell', source: require('@/assets/sfx/ding.m4a') },
    { id: 'pop', name: 'Pop', length: 0.18, icon: 'sparkles', source: require('@/assets/sfx/pop.m4a') },
    { id: 'heartbeat', name: 'Heartbeat', length: 3.2, icon: 'heart', source: require('@/assets/sfx/heartbeat.m4a') },
    { id: 'tick-tock', name: 'Tick tock', length: 4.0, icon: 'clock', source: require('@/assets/sfx/tick-tock.m4a') },
    { id: 'chips', name: 'Chips', length: 1.3, icon: 'banknote', source: require('@/assets/sfx/chips.m4a') },
    { id: 'drum-roll', name: 'Drum roll', length: 2.8, icon: 'music', source: require('@/assets/sfx/drum-roll.m4a') },
    { id: 'bass-drop', name: 'Bass drop', length: 2.0, icon: 'volume', source: require('@/assets/sfx/bass-drop.m4a') },
    { id: 'suspense', name: 'Suspense', length: 5.0, icon: 'eye', source: require('@/assets/sfx/suspense.m4a') },
    { id: 'win-jingle', name: 'Win jingle', length: 1.6, icon: 'trophy', source: require('@/assets/sfx/win-jingle.m4a') },
    { id: 'sad-trombone', name: 'Sad trombone', length: 2.6, icon: 'skull', source: require('@/assets/sfx/sad-trombone.m4a') },
];

/** A file:// URI of the effect that ffmpeg and the preview can open. */
export async function soundEffectUri(fx: SoundEffect): Promise<string> {
    const asset = Asset.fromModule(fx.source);
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error('Could not load that sound.');
    return asset.localUri;
}

/** Copies the effect into `dir` (the draft's sounds), so the draft keeps it. */
export async function keepSoundEffect(fx: SoundEffect, dir: string, id: string): Promise<string> {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const dest = `${dir}${id}.m4a`;
    await FileSystem.copyAsync({ from: await soundEffectUri(fx), to: dest });
    return dest;
}
