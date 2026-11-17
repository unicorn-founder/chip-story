// lib/hand/creator.ts
//
// The creator behind the reels, set once — in Profile → Your brand, or when the
// first export asks: the Instagram @handle, an avatar, the line under the
// handle ("Twitch · YouTube"), two brand colours, the end card template and its
// call to action, and a background for it drawn by the end card chat. Auto edit puts a handle badge on every reel and the end card
// after it from this, in the brand colours; with no profile a reel has neither.
// The first export asks only once — "Not now" is remembered too.
//
// Kept on the phone (AsyncStorage); the avatar is a square JPEG copied into
// the app's documents, since a Photos file may not be readable later. It is
// also the account's creator_profiles row, shared with the web studio:
// lib/sync/brand.ts pushes every change made here and pulls the web's, so this
// file only notes when the profile was last changed on the phone.

import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ReelStyle } from '@/lib/hand/style';
import type { EndCardDesign } from '@/lib/hand/end-card-design';
import { reelLang, type ReelLang } from '@/lib/hand/words';
import { rebaseFiles } from '@/lib/hand/store';

/** End card layouts; components/hand/end-card.tsx draws them. */
export type OutroTemplate = 'spotlight' | 'black' | 'brand' | 'gradient' | 'card' | 'lower' | 'poster' | 'split' | 'neon';

export interface CreatorProfile {
    /** Without the @. */
    handle: string;
    /** file:// URI of a square JPEG, or null for initials. */
    avatar: string | null;
    /** Under the handle on the badge and the end card, e.g. "Twitch · YouTube"; empty for none. */
    platforms: string;
    /** The end card's call to action, e.g. "Follow for more poker". */
    cta: string;
    /** The hook and the end card's button; null follows the reel's style. */
    primary: string | null;
    /** The event and key-moment boxes, the line under the handle; null is orange. */
    secondary: string | null;
    outro: OutroTemplate;
    /** file:// URI of the end card's drawn background (lib/hand/end-card-chat), or unset for none. */
    art?: string | null;
    /** How the end card moves and sounds: length, animations, extra layers, music (lib/hand/end-card-design); unset fades in for 3 s. */
    endCard?: EndCardDesign;
    /** The style kit new reels start in (lib/hand/kits.ts); null starts in the reel style. */
    kitId?: string | null;
    /** How busy new reels start, 0..1 (lib/hand/density.ts); unset is Balanced. */
    density?: number;
    /** How many sound effects new reels start with, 0..1 (lib/hand/autosound.ts); unset is Balanced. */
    sounds?: number;
    /**
     * The web studio's brand kit switches (creator_profiles end_card_on, badge_on), synced
     * by lib/sync/brand.ts: false, reels end without the card unless one turns it on, and
     * auto edit places no handle badge. Unset is on.
     */
    endCardOn?: boolean;
    badgeOn?: boolean;
}

/** The key moment's box when no secondary colour is set. */
export const DEFAULT_SECONDARY = '#F26B1D';

/** Fills in fields a profile saved by an older version doesn't have. */
function normalize(p: Partial<CreatorProfile> & { handle: string }): CreatorProfile {
    return { avatar: null, platforms: '', cta: '', primary: null, secondary: null, outro: 'spotlight', ...p };
}

const CTA: Record<ReelLang, string> = {
    en: 'Follow for more poker',
    de: 'Folgen für mehr Poker',
    es: 'Sígueme para más póker',
    it: 'Seguimi per altro poker',
    fr: 'Abonne-toi pour plus de poker',
    pt: 'Siga para mais poker',
};

/** A profile to fill in: no handle yet, the call to action in the reel's language (the app's). */
export function newCreator(): CreatorProfile {
    return normalize({ handle: '', cta: CTA[reelLang()] });
}

/** Whether a reel ends on the end card: its own choice, else the brand's switch (on unless turned off on the web). */
export function endsOnCard(outro: boolean | undefined, c: CreatorProfile | null): boolean {
    return outro ?? c?.endCardOn !== false;
}

/** Whether auto edit signs a reel with the handle badge. */
export function signsWithBadge(c: CreatorProfile | null): c is CreatorProfile {
    return !!c?.handle && c.badgeOn !== false;
}

/** The colours a reel is branded in: the creator's, else the reel style's hook box and orange. */
export function brandOf(c: CreatorProfile | null, style: ReelStyle): { primary: string; secondary: string } {
    return { primary: c?.primary ?? style.hook.bg ?? style.overlay.accent, secondary: c?.secondary ?? DEFAULT_SECONDARY };
}

const KEY = 'creator_profile_v1';
const ASKED_KEY = 'creator_profile_asked_v1';
const SYNC_KEY = 'creator_profile_sync_v1';
const AVATAR_DIR = `${FileSystem.documentDirectory}creator/`;

/**
 * Where the profile stands against the account's row (lib/sync/brand.ts):
 * the row's updated_at when the two last matched, when the phone's copy was
 * last changed and not pushed yet, and whose account it was matched with.
 */
export interface CreatorSync { syncedAt: string | null; dirtyAt: number | null; userId: string | null }

let profile: CreatorProfile | null = null;
let asked = false;
let sync: CreatorSync = { syncedAt: null, dirtyAt: null, userId: null };
const listeners = new Set<() => void>();
const editListeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const creatorRestored: Promise<void> = AsyncStorage.multiGet([KEY, ASKED_KEY, SYNC_KEY]).then(([[, p], [, a], [, st]]) => {
    // The avatar is a file in the app's container, which moves on every update.
    if (p) profile = normalize(JSON.parse(rebaseFiles(p)) as CreatorProfile);
    asked = a === '1';
    if (st) sync = { ...sync, ...(JSON.parse(st) as Partial<CreatorSync>) };
    // A profile from before sync was never pushed.
    else if (p) sync = { ...sync, dirtyAt: Date.now() };
    emit();
}).catch(() => {});

export function getCreator(): CreatorProfile | null {
    return profile;
}

/** True once the profile has been asked for (filled in or not). */
export function creatorAsked(): boolean {
    return asked || !!profile;
}

function keep(next: CreatorProfile | null) {
    profile = next ? normalize({ ...next, handle: cleanHandle(next.handle) }) : null;
    asked = true;
    void AsyncStorage.multiSet([[KEY, JSON.stringify(profile)], [ASKED_KEY, '1']]).catch(() => {});
    if (!profile) void AsyncStorage.removeItem(KEY).catch(() => {});
    emit();
}

/** A change made on the phone: kept, and pushed to the account's row. */
export function setCreator(next: CreatorProfile | null) {
    keep(next);
    setCreatorSync({ dirtyAt: Date.now() });
    editListeners.forEach((l) => l());
}

/** The account's row as pulled by lib/sync/brand.ts: kept, not pushed back. */
export function applySyncedCreator(next: CreatorProfile | null) {
    keep(next);
}

export function creatorSync(): CreatorSync {
    return sync;
}

export function setCreatorSync(patch: Partial<CreatorSync>) {
    sync = { ...sync, ...patch };
    void AsyncStorage.setItem(SYNC_KEY, JSON.stringify(sync)).catch(() => {});
}

/** Calls `fn` after every change made on the phone (not after a pull). */
export function onCreatorEdited(fn: () => void): () => void {
    editListeners.add(fn);
    return () => { editListeners.delete(fn); };
}

/** "Not now": no profile, and no asking again on the next export. */
export function skipCreator() {
    asked = true;
    void AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {});
    emit();
}

/** "@ jenzoouu " → "jenzoouu". */
export function cleanHandle(s: string): string {
    return s.trim().replace(/^@+/, '').replace(/\s+/g, '');
}

/** A picked photo as the avatar: cropped to its centre square, 400 px, in the app's own storage. */
export async function keepAvatar(uri: string, width: number, height: number): Promise<string> {
    await FileSystem.makeDirectoryAsync(AVATAR_DIR, { intermediates: true });
    const side = Math.min(width, height);
    const ctx = ImageManipulator.manipulate(uri);
    ctx.crop({ originX: (width - side) / 2, originY: (height - side) / 2, width: side, height: side }).resize({ width: 400, height: 400 });
    const image = await ctx.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    const dest = `${AVATAR_DIR}avatar-${Date.now().toString(36)}.jpg`;
    await FileSystem.moveAsync({ from: saved.uri, to: dest });
    return dest;
}

/** A drawn end card background, downloaded into the app's own storage. */
export async function keepArt(url: string): Promise<string> {
    await FileSystem.makeDirectoryAsync(AVATAR_DIR, { intermediates: true });
    const dest = `${AVATAR_DIR}end-card-${Date.now().toString(36)}.png`;
    await FileSystem.downloadAsync(url, dest);
    return dest;
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => profile;

export function useCreator(): CreatorProfile | null {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
