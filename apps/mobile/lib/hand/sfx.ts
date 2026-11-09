// lib/hand/sfx.ts
//
// The sound effects a hand reel can use: in Audio → Sound FX, and the ones auto
// edit places on the hand's moments (lib/hand/autosound.ts). Drawn with
// ElevenLabs and picked by a model that listened to three takes of each
// (apps/backend/scripts/make-sfx.mjs), into assets/sfx/; trimmed and levelled
// alike, so their volumes mean the same thing. Adding one by hand copies the
// bundled file into the draft's work dir; auto sounds play a shared copy in
// Documents/sfx/ (ensureSfx). Either way it's an ordinary sound layer (lib/hand/store
// AudioLayer), trimmed and mixed into the export like any other. Names and
// groups are in the app's language (lib/i18n/reel); a layer keeps the name it
// was added with.

import * as FileSystem from 'expo-file-system/legacy';
import { Asset } from 'expo-asset';
import type { IconName } from '@/components/cs/icon';
import { t } from '@/lib/i18n';
import { reel } from '@/lib/i18n/reel';
import type { ReelMessages } from '@/lib/i18n/reel/en';

export type SoundGroup = 'cards' | 'moves' | 'hits' | 'tension' | 'result' | 'crowd';

/** The groups Audio → Sound FX lists them under, in order. */
export const SOUND_GROUPS: { key: SoundGroup; label: string }[] = (['cards', 'moves', 'hits', 'tension', 'result', 'crowd'] as const)
    .map((key) => ({ key, get label() { return t.reel.sfx.groups[key]; } }));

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

type SfxId = keyof ReelMessages['sfx']['names'];

/** The bundled effects; their names come from lib/i18n/reel by id. */
const BUNDLED: (Omit<SoundEffect, 'id' | 'name'> & { id: SfxId })[] = [
    { id: 'card-flip', length: 0.2, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-flip.m4a') },
    { id: 'card-flip-2', length: 0.18, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-flip-2.m4a') },
    { id: 'card-flip-3', length: 0.47, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-flip-3.m4a') },
    { id: 'card-peel', length: 1.19, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-peel.m4a') },
    { id: 'card-shuffle', length: 1.0, icon: 'spade', group: 'cards', source: require('@/assets/sfx/card-shuffle.m4a') },
    { id: 'chips', length: 1.2, icon: 'banknote', group: 'cards', source: require('@/assets/sfx/chips.m4a') },
    { id: 'chip-riffle', length: 1.12, icon: 'banknote', group: 'cards', source: require('@/assets/sfx/chip-riffle.m4a') },
    { id: 'chip-splash', length: 0.9, icon: 'banknote', group: 'cards', source: require('@/assets/sfx/chip-splash.m4a') },
    { id: 'table-knock', length: 0.43, icon: 'hand', group: 'cards', source: require('@/assets/sfx/table-knock.m4a') },
    { id: 'pop', length: 0.2, icon: 'sparkles', group: 'moves', source: require('@/assets/sfx/pop.m4a') },
    { id: 'pop-2', length: 0.48, icon: 'sparkles', group: 'moves', source: require('@/assets/sfx/pop-2.m4a'), variant: true },
    { id: 'pop-3', length: 0.08, icon: 'sparkles', group: 'moves', source: require('@/assets/sfx/pop-3.m4a'), variant: true },
    { id: 'whoosh', length: 0.39, icon: 'zap', group: 'moves', source: require('@/assets/sfx/whoosh.m4a') },
    { id: 'whoosh-2', length: 0.45, icon: 'zap', group: 'moves', source: require('@/assets/sfx/whoosh-2.m4a'), variant: true },
    { id: 'whoosh-3', length: 0.95, icon: 'zap', group: 'moves', source: require('@/assets/sfx/whoosh-3.m4a'), variant: true },
    { id: 'zoom-whoosh', length: 1.0, icon: 'maximize', group: 'moves', source: require('@/assets/sfx/zoom-whoosh.m4a') },
    { id: 'glitch', length: 0.8, icon: 'zap', group: 'moves', source: require('@/assets/sfx/glitch.m4a') },
    { id: 'tape-stop', length: 1.16, icon: 'pause', group: 'moves', source: require('@/assets/sfx/tape-stop.m4a') },
    { id: 'record-scratch', length: 0.8, icon: 'music', group: 'moves', source: require('@/assets/sfx/record-scratch.m4a') },
    { id: 'shutter', length: 0.17, icon: 'camera', group: 'moves', source: require('@/assets/sfx/shutter.m4a') },
    { id: 'boom', length: 1.6, icon: 'zap', group: 'hits', source: require('@/assets/sfx/boom.m4a') },
    { id: 'impact-2', length: 1.36, icon: 'zap', group: 'hits', source: require('@/assets/sfx/impact-2.m4a'), variant: true },
    { id: 'impact-3', length: 1.6, icon: 'zap', group: 'hits', source: require('@/assets/sfx/impact-3.m4a'), variant: true },
    { id: 'braam', length: 2.4, icon: 'volume', group: 'hits', source: require('@/assets/sfx/braam.m4a') },
    { id: 'punch', length: 0.6, icon: 'hand', group: 'hits', source: require('@/assets/sfx/punch.m4a') },
    { id: 'meme-boom', length: 1.1, icon: 'volume', group: 'hits', source: require('@/assets/sfx/meme-boom.m4a') },
    { id: 'bass-drop', length: 2.0, icon: 'volume', group: 'hits', source: require('@/assets/sfx/bass-drop.m4a') },
    { id: 'thunder', length: 2.32, icon: 'zap', group: 'hits', source: require('@/assets/sfx/thunder.m4a') },
    { id: 'clang', length: 0.29, icon: 'bell', group: 'hits', source: require('@/assets/sfx/clang.m4a') },
    { id: 'riser', length: 1.75, icon: 'trending-up', group: 'tension', source: require('@/assets/sfx/riser.m4a') },
    { id: 'riser-2', length: 1.72, icon: 'trending-up', group: 'tension', source: require('@/assets/sfx/riser-2.m4a') },
    { id: 'reverse-swell', length: 1.26, icon: 'trending-up', group: 'tension', source: require('@/assets/sfx/reverse-swell.m4a') },
    { id: 'heartbeat', length: 2.78, icon: 'heart', group: 'tension', source: require('@/assets/sfx/heartbeat.m4a') },
    { id: 'tick-tock', length: 2.82, icon: 'clock', group: 'tension', source: require('@/assets/sfx/tick-tock.m4a') },
    { id: 'tension-strings', length: 2.19, icon: 'music', group: 'tension', source: require('@/assets/sfx/tension-strings.m4a') },
    { id: 'suspense', length: 3.35, icon: 'eye', group: 'tension', source: require('@/assets/sfx/suspense.m4a') },
    { id: 'drum-roll', length: 2.56, icon: 'music', group: 'tension', source: require('@/assets/sfx/drum-roll.m4a') },
    { id: 'dramatic-sting', length: 1.12, icon: 'music', group: 'tension', source: require('@/assets/sfx/dramatic-sting.m4a') },
    { id: 'win-jingle', length: 1.6, icon: 'trophy', group: 'result', source: require('@/assets/sfx/win-jingle.m4a') },
    { id: 'fanfare', length: 2.2, icon: 'trophy', group: 'result', source: require('@/assets/sfx/fanfare.m4a') },
    { id: 'level-up', length: 1.36, icon: 'star', group: 'result', source: require('@/assets/sfx/level-up.m4a') },
    { id: 'ding', length: 1.2, icon: 'bell', group: 'result', source: require('@/assets/sfx/ding.m4a') },
    { id: 'cha-ching', length: 0.57, icon: 'banknote', group: 'result', source: require('@/assets/sfx/cha-ching.m4a') },
    { id: 'coins', length: 1.6, icon: 'banknote', group: 'result', source: require('@/assets/sfx/coins.m4a') },
    { id: 'jackpot', length: 2.4, icon: 'trophy', group: 'result', source: require('@/assets/sfx/jackpot.m4a') },
    { id: 'sad-trombone', length: 2.4, icon: 'skull', group: 'result', source: require('@/assets/sfx/sad-trombone.m4a') },
    { id: 'sad-violin', length: 2.56, icon: 'skull', group: 'result', source: require('@/assets/sfx/sad-violin.m4a') },
    { id: 'fail', length: 1.36, icon: 'skull', group: 'result', source: require('@/assets/sfx/fail.m4a') },
    { id: 'buzzer', length: 1.0, icon: 'alert', group: 'result', source: require('@/assets/sfx/buzzer.m4a') },
    { id: 'crowd-cheer', length: 2.0, icon: 'users', group: 'crowd', source: require('@/assets/sfx/crowd-cheer.m4a') },
    { id: 'applause', length: 2.4, icon: 'users', group: 'crowd', source: require('@/assets/sfx/applause.m4a') },
    { id: 'crowd-ooh', length: 1.38, icon: 'users', group: 'crowd', source: require('@/assets/sfx/crowd-ooh.m4a') },
    { id: 'crowd-aww', length: 1.44, icon: 'users', group: 'crowd', source: require('@/assets/sfx/crowd-aww.m4a') },
    { id: 'gasp', length: 0.71, icon: 'smile', group: 'crowd', source: require('@/assets/sfx/gasp.m4a') },
    { id: 'laugh', length: 1.82, icon: 'smile', group: 'crowd', source: require('@/assets/sfx/laugh.m4a') },
    { id: 'crickets', length: 2.36, icon: 'clock', group: 'crowd', source: require('@/assets/sfx/crickets.m4a') },
    { id: 'airhorn', length: 1.36, icon: 'volume', group: 'crowd', source: require('@/assets/sfx/airhorn.m4a') },
];

export const SOUND_EFFECTS: SoundEffect[] = BUNDLED.map((fx) => ({ ...fx, get name() { return t.reel.sfx.names[fx.id]; } }));

/** Anything Audio → Sound FX can play and add: a bundled effect, or a style kit's sound on the phone. */
export type SoundChoice = Pick<SoundEffect, 'id' | 'name' | 'length' | 'icon'> & { source: number | { uri: string } };

/**
 * An effect by id, or by its name for sounds added before ids were kept: in
 * any of the app's languages, since a layer keeps the name it was added with.
 */
export function soundEffect(key: string, by: 'id' | 'name' = 'id'): SoundEffect | undefined {
    if (by === 'id') return SOUND_EFFECTS.find((fx) => fx.id === key);
    return SOUND_EFFECTS.find((fx) => Object.values(reel).some((m) => m.sfx.names[fx.id as SfxId] === key));
}

/** A file:// URI of the effect that ffmpeg and the preview can open. */
export async function soundEffectUri(fx: Pick<SoundChoice, 'source'>): Promise<string> {
    if (typeof fx.source !== 'number') return fx.source.uri;
    const asset = Asset.fromModule(fx.source);
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error(t.reel.sfx.loadFailed);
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
