// lib/hand/sfx.ts
//
// The sound effects a hand reel can use: in Audio → Sound FX, and the ones auto
// edit places on the hand's moments (lib/hand/autosound.ts). Drawn with
// ElevenLabs and picked by a model that listened to three takes of each
// (apps/backend/scripts/make-sfx.mjs), into assets/sfx/; trimmed and levelled
// alike, so their volumes mean the same thing. Adding one by hand copies the
// bundled file into the draft's work dir; auto sounds play a shared copy in
// Documents/sfx/ (ensureSfx). Either way it's an ordinary sound layer (lib/hand/store
// AudioLayer), trimmed and mixed into the export like any other.

import * as FileSystem from 'expo-file-system/legacy';
import { Asset } from 'expo-asset';
import type { IconName } from '@/components/cs/icon';

export interface SoundEffect {
    id: string;
    name: string;
    /** Seconds, after trimming; what make-sfx.mjs printed. */
    length: number;
    icon: IconName;
    source: number;
    /** Another take of a sound in the list, for auto edit to vary with: not offered on its own. */
    variant?: true;
}

export const SOUND_EFFECTS: SoundEffect[] = [
    { id: 'card-flip', name: 'Card flip', length: 0.2, icon: 'spade', source: require('@/assets/sfx/card-flip.m4a') },
    { id: 'card-flip-2', name: 'Card slap', length: 0.18, icon: 'spade', source: require('@/assets/sfx/card-flip-2.m4a') },
    { id: 'card-flip-3', name: 'Flop', length: 0.47, icon: 'spade', source: require('@/assets/sfx/card-flip-3.m4a') },
    { id: 'chips', name: 'Chips', length: 1.2, icon: 'banknote', source: require('@/assets/sfx/chips.m4a') },
    { id: 'whoosh', name: 'Whoosh', length: 0.39, icon: 'zap', source: require('@/assets/sfx/whoosh.m4a') },
    { id: 'whoosh-2', name: 'Swish', length: 0.45, icon: 'zap', source: require('@/assets/sfx/whoosh-2.m4a'), variant: true },
    { id: 'whoosh-3', name: 'Rush', length: 0.95, icon: 'zap', source: require('@/assets/sfx/whoosh-3.m4a'), variant: true },
    { id: 'pop', name: 'Pop', length: 0.2, icon: 'sparkles', source: require('@/assets/sfx/pop.m4a') },
    { id: 'pop-2', name: 'Blip', length: 0.48, icon: 'sparkles', source: require('@/assets/sfx/pop-2.m4a'), variant: true },
    { id: 'pop-3', name: 'Tock', length: 0.08, icon: 'sparkles', source: require('@/assets/sfx/pop-3.m4a'), variant: true },
    { id: 'riser', name: 'Riser', length: 1.75, icon: 'trending-up', source: require('@/assets/sfx/riser.m4a') },
    { id: 'boom', name: 'Boom', length: 1.6, icon: 'zap', source: require('@/assets/sfx/boom.m4a') },
    { id: 'impact-2', name: 'Hit', length: 1.36, icon: 'zap', source: require('@/assets/sfx/impact-2.m4a'), variant: true },
    { id: 'impact-3', name: 'Slam', length: 1.6, icon: 'zap', source: require('@/assets/sfx/impact-3.m4a'), variant: true },
    { id: 'bass-drop', name: 'Bass drop', length: 2.0, icon: 'volume', source: require('@/assets/sfx/bass-drop.m4a') },
    { id: 'heartbeat', name: 'Heartbeat', length: 2.78, icon: 'heart', source: require('@/assets/sfx/heartbeat.m4a') },
    { id: 'tick-tock', name: 'Tick tock', length: 2.82, icon: 'clock', source: require('@/assets/sfx/tick-tock.m4a') },
    { id: 'suspense', name: 'Suspense', length: 3.35, icon: 'eye', source: require('@/assets/sfx/suspense.m4a') },
    { id: 'drum-roll', name: 'Drum roll', length: 2.56, icon: 'music', source: require('@/assets/sfx/drum-roll.m4a') },
    { id: 'ding', name: 'Ding', length: 1.2, icon: 'bell', source: require('@/assets/sfx/ding.m4a') },
    { id: 'win-jingle', name: 'Win jingle', length: 1.6, icon: 'trophy', source: require('@/assets/sfx/win-jingle.m4a') },
    { id: 'crowd-cheer', name: 'Cheer', length: 2.0, icon: 'users', source: require('@/assets/sfx/crowd-cheer.m4a') },
    { id: 'crowd-ooh', name: 'Ooh', length: 1.38, icon: 'users', source: require('@/assets/sfx/crowd-ooh.m4a') },
    { id: 'sad-trombone', name: 'Sad trombone', length: 2.4, icon: 'skull', source: require('@/assets/sfx/sad-trombone.m4a') },
    { id: 'fail', name: 'Game over', length: 1.36, icon: 'skull', source: require('@/assets/sfx/fail.m4a') },
];

/** An effect by id (or by its name, for sounds added before ids were kept). */
export function soundEffect(key: string, by: 'id' | 'name' = 'id'): SoundEffect | undefined {
    return SOUND_EFFECTS.find((fx) => fx[by] === key);
}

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

const SFX_DIR = `${FileSystem.documentDirectory}sfx/`;

/** Where auto sounds play an effect from: a shared copy that ensureSfx keeps current. */
export function sfxPath(id: string): string {
    return `${SFX_DIR}${id}.m4a`;
}

let ready: Promise<void> | null = null;

/**
 * Copies every bundled effect to Documents/sfx/, once per app version (an
 * update that brings new takes replaces the old copies). Auto sounds point
 * there, so the preview and the export need it done first.
 */
export function ensureSfx(): Promise<void> {
    ready ??= (async () => {
        await FileSystem.makeDirectoryAsync(SFX_DIR, { intermediates: true });
        const manifest = `${SFX_DIR}manifest.json`;
        const had: Record<string, string> = await FileSystem.readAsStringAsync(manifest).then(JSON.parse).catch(() => ({}));
        const now: Record<string, string> = {};
        await Promise.all(SOUND_EFFECTS.map(async (fx) => {
            now[fx.id] = Asset.fromModule(fx.source).hash ?? '';
            const dest = sfxPath(fx.id);
            if (had[fx.id] === now[fx.id] && (await FileSystem.getInfoAsync(dest)).exists) return;
            await FileSystem.deleteAsync(dest, { idempotent: true });
            await FileSystem.copyAsync({ from: await soundEffectUri(fx), to: dest });
        }));
        await FileSystem.writeAsStringAsync(manifest, JSON.stringify(now));
    })().catch((err) => { ready = null; throw err; });
    return ready;
}
