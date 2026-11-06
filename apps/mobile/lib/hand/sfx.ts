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

export type SoundGroup = 'cards' | 'moves' | 'hits' | 'tension' | 'result' | 'crowd';

/** The groups Audio → Sound FX lists them under, in order. */
export const SOUND_GROUPS: { key: SoundGroup; label: string }[] = [
    { key: 'cards', label: 'Cards and chips' },
    { key: 'moves', label: 'Pops and transitions' },
    { key: 'hits', label: 'Hits' },
    { key: 'tension', label: 'Tension' },
    { key: 'result', label: 'Win and lose' },
    { key: 'crowd', label: 'Crowd and memes' },
];

export interface SoundEffect {
    id: string;
    name: string;
    /** Seconds, after trimming; what make-sfx.mjs printed. */
    length: number;
    icon: IconName;
    group: SoundGroup;
    source: number;
    /** Another take of a sound in the list, for auto edit to vary with: not offered on its own. */
    variant?: true;
}

export const SOUND_EFFECTS: SoundEffect[] = [
    { id: 'card-flip', name: 'Card flip', length: 0.2, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-flip.m4a') },
    { id: 'card-flip-2', name: 'Card slap', length: 0.18, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-flip-2.m4a') },
    { id: 'card-flip-3', name: 'Flop', length: 0.47, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-flip-3.m4a') },
    { id: 'card-peel', name: 'Card squeeze', length: 1.19, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-peel.m4a') },
    { id: 'card-shuffle', name: 'Shuffle', length: 1.0, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-shuffle.m4a') },
    { id: 'chips', name: 'Chips all in', length: 1.2, icon: 'banknote', group: 'cards', source: require('@/assets/sfx/chips.m4a') },
    { id: 'chip-riffle', name: 'Chip riffle', length: 1.12, icon: 'banknote', group: 'cards', source: require('@/assets/sfx/chip-riffle.m4a') },
    { id: 'chip-splash', name: 'Chips in the pot', length: 0.9, icon: 'banknote', group: 'cards', source: require('@/assets/sfx/chip-splash.m4a') },
    { id: 'table-knock', name: 'Knock', length: 0.43, icon: 'hand', group: 'cards', source: require('@/assets/sfx/table-knock.m4a') },
    { id: 'pop', name: 'Pop', length: 0.2, icon: 'sparkles', group: 'moves', source: require('@/assets/sfx/pop.m4a') },
    { id: 'pop-2', name: 'Blip', length: 0.48, icon: 'sparkles', group: 'moves', source: require('@/assets/sfx/pop-2.m4a'), variant: true },
    { id: 'pop-3', name: 'Tock', length: 0.08, icon: 'sparkles', group: 'moves', source: require('@/assets/sfx/pop-3.m4a'), variant: true },
    { id: 'whoosh', name: 'Whoosh', length: 0.39, icon: 'zap', group: 'moves', source: require('@/assets/sfx/whoosh.m4a') },
    { id: 'whoosh-2', name: 'Swish', length: 0.45, icon: 'zap', group: 'moves', source: require('@/assets/sfx/whoosh-2.m4a'), variant: true },
    { id: 'whoosh-3', name: 'Rush', length: 0.95, icon: 'zap', group: 'moves', source: require('@/assets/sfx/whoosh-3.m4a'), variant: true },
    { id: 'zoom-whoosh', name: 'Zoom', length: 1.0, icon: 'maximize', group: 'moves', source: require('@/assets/sfx/zoom-whoosh.m4a') },
    { id: 'glitch', name: 'Glitch', length: 0.8, icon: 'zap', group: 'moves', source: require('@/assets/sfx/glitch.m4a') },
    { id: 'tape-stop', name: 'Tape stop', length: 1.16, icon: 'pause', group: 'moves', source: require('@/assets/sfx/tape-stop.m4a') },
    { id: 'record-scratch', name: 'Record scratch', length: 0.8, icon: 'music', group: 'moves', source: require('@/assets/sfx/record-scratch.m4a') },
    { id: 'shutter', name: 'Camera', length: 0.17, icon: 'camera', group: 'moves', source: require('@/assets/sfx/shutter.m4a') },
    { id: 'boom', name: 'Boom', length: 1.6, icon: 'zap', group: 'hits', source: require('@/assets/sfx/boom.m4a') },
    { id: 'impact-2', name: 'Hit', length: 1.36, icon: 'zap', group: 'hits', source: require('@/assets/sfx/impact-2.m4a'), variant: true },
    { id: 'impact-3', name: 'Slam', length: 1.6, icon: 'zap', group: 'hits', source: require('@/assets/sfx/impact-3.m4a'), variant: true },
    { id: 'braam', name: 'Braam', length: 2.4, icon: 'volume', group: 'hits', source: require('@/assets/sfx/braam.m4a') },
    { id: 'punch', name: 'Punch', length: 0.6, icon: 'hand', group: 'hits', source: require('@/assets/sfx/punch.m4a') },
    { id: 'meme-boom', name: 'Meme boom', length: 1.1, icon: 'volume', group: 'hits', source: require('@/assets/sfx/meme-boom.m4a') },
    { id: 'bass-drop', name: 'Bass drop', length: 2.0, icon: 'volume', group: 'hits', source: require('@/assets/sfx/bass-drop.m4a') },
    { id: 'thunder', name: 'Thunder', length: 2.32, icon: 'zap', group: 'hits', source: require('@/assets/sfx/thunder.m4a') },
    { id: 'clang', name: 'Clang', length: 0.29, icon: 'bell', group: 'hits', source: require('@/assets/sfx/clang.m4a') },
    { id: 'riser', name: 'Riser', length: 1.75, icon: 'trending-up', group: 'tension', source: require('@/assets/sfx/riser.m4a') },
    { id: 'riser-2', name: 'Strings riser', length: 1.72, icon: 'trending-up', group: 'tension', source: require('@/assets/sfx/riser-2.m4a') },
    { id: 'reverse-swell', name: 'Reverse swell', length: 1.26, icon: 'trending-up', group: 'tension', source: require('@/assets/sfx/reverse-swell.m4a') },
    { id: 'heartbeat', name: 'Heartbeat', length: 2.78, icon: 'heart', group: 'tension', source: require('@/assets/sfx/heartbeat.m4a') },
    { id: 'tick-tock', name: 'Tick tock', length: 2.82, icon: 'clock', group: 'tension', source: require('@/assets/sfx/tick-tock.m4a') },
    { id: 'tension-strings', name: 'Tense strings', length: 2.19, icon: 'music', group: 'tension', source: require('@/assets/sfx/tension-strings.m4a') },
    { id: 'suspense', name: 'Suspense', length: 3.35, icon: 'eye', group: 'tension', source: require('@/assets/sfx/suspense.m4a') },
    { id: 'drum-roll', name: 'Drum roll', length: 2.56, icon: 'music', group: 'tension', source: require('@/assets/sfx/drum-roll.m4a') },
    { id: 'dramatic-sting', name: 'Dun dun dun', length: 1.12, icon: 'music', group: 'tension', source: require('@/assets/sfx/dramatic-sting.m4a') },
    { id: 'win-jingle', name: 'Win jingle', length: 1.6, icon: 'trophy', group: 'result', source: require('@/assets/sfx/win-jingle.m4a') },
    { id: 'fanfare', name: 'Fanfare', length: 2.2, icon: 'trophy', group: 'result', source: require('@/assets/sfx/fanfare.m4a') },
    { id: 'level-up', name: 'Level up', length: 1.36, icon: 'star', group: 'result', source: require('@/assets/sfx/level-up.m4a') },
    { id: 'ding', name: 'Ding', length: 1.2, icon: 'bell', group: 'result', source: require('@/assets/sfx/ding.m4a') },
    { id: 'cha-ching', name: 'Cha-ching', length: 0.57, icon: 'banknote', group: 'result', source: require('@/assets/sfx/cha-ching.m4a') },
    { id: 'coins', name: 'Coins', length: 1.6, icon: 'banknote', group: 'result', source: require('@/assets/sfx/coins.m4a') },
    { id: 'jackpot', name: 'Jackpot', length: 2.4, icon: 'trophy', group: 'result', source: require('@/assets/sfx/jackpot.m4a') },
    { id: 'sad-trombone', name: 'Sad trombone', length: 2.4, icon: 'skull', group: 'result', source: require('@/assets/sfx/sad-trombone.m4a') },
    { id: 'sad-violin', name: 'Sad violin', length: 2.56, icon: 'skull', group: 'result', source: require('@/assets/sfx/sad-violin.m4a') },
    { id: 'fail', name: 'Game over', length: 1.36, icon: 'skull', group: 'result', source: require('@/assets/sfx/fail.m4a') },
    { id: 'buzzer', name: 'Buzzer', length: 1.0, icon: 'alert', group: 'result', source: require('@/assets/sfx/buzzer.m4a') },
    { id: 'crowd-cheer', name: 'Cheer', length: 2.0, icon: 'users', group: 'crowd', source: require('@/assets/sfx/crowd-cheer.m4a') },
    { id: 'applause', name: 'Applause', length: 2.4, icon: 'users', group: 'crowd', source: require('@/assets/sfx/applause.m4a') },
    { id: 'crowd-ooh', name: 'Ooh', length: 1.38, icon: 'users', group: 'crowd', source: require('@/assets/sfx/crowd-ooh.m4a') },
    { id: 'crowd-aww', name: 'Aww', length: 1.44, icon: 'users', group: 'crowd', source: require('@/assets/sfx/crowd-aww.m4a') },
    { id: 'gasp', name: 'Gasp', length: 0.71, icon: 'smile', group: 'crowd', source: require('@/assets/sfx/gasp.m4a') },
    { id: 'laugh', name: 'Laugh', length: 1.82, icon: 'smile', group: 'crowd', source: require('@/assets/sfx/laugh.m4a') },
    { id: 'crickets', name: 'Crickets', length: 2.36, icon: 'clock', group: 'crowd', source: require('@/assets/sfx/crickets.m4a') },
    { id: 'airhorn', name: 'Airhorn', length: 1.36, icon: 'volume', group: 'crowd', source: require('@/assets/sfx/airhorn.m4a') },
];

/** Anything Audio → Sound FX can play and add: a bundled effect, or a style kit's sound on the phone. */
export type SoundChoice = Pick<SoundEffect, 'id' | 'name' | 'length' | 'icon'> & { source: number | { uri: string } };

/** An effect by id (or by its name, for sounds added before ids were kept). */
export function soundEffect(key: string, by: 'id' | 'name' = 'id'): SoundEffect | undefined {
    return SOUND_EFFECTS.find((fx) => fx[by] === key);
}

/** A file:// URI of the effect that ffmpeg and the preview can open. */
export async function soundEffectUri(fx: Pick<SoundChoice, 'source'>): Promise<string> {
    if (typeof fx.source !== 'number') return fx.source.uri;
    const asset = Asset.fromModule(fx.source);
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error('Could not load that sound.');
    return asset.localUri;
}

/** Copies the effect into `dir` (the draft's sounds), so the draft keeps it. */
export async function keepSoundEffect(fx: Pick<SoundChoice, 'source'>, dir: string, id: string): Promise<string> {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const from = await soundEffectUri(fx);
    const dest = `${dir}${id}.${from.split('.').pop()?.split('?')[0] ?? 'm4a'}`;
    await FileSystem.copyAsync({ from, to: dest });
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
