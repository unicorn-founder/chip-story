// lib/hand/creator.ts
//
// The creator behind the reels, entered once: the @handle, an avatar, the line
// under the handle ("Twitch · YouTube") and the end card's call to action.
// Auto edit puts a handle badge on every reel and an end card after it from
// this; with no profile a reel has neither. It is asked for on the first
// export, and only once — "Not now" is remembered too.
//
// Kept on the phone (AsyncStorage); the avatar is a square JPEG copied into
// the app's documents, since a Photos file may not be readable later.

import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export interface CreatorProfile {
    /** Without the @. */
    handle: string;
    /** file:// URI of a square JPEG, or null for initials. */
    avatar: string | null;
    /** Under the handle on the badge and the end card, e.g. "Twitch · YouTube"; empty for none. */
    platforms: string;
    /** The end card's call to action, e.g. "Follow for more poker". */
    cta: string;
}

const KEY = 'creator_profile_v1';
const ASKED_KEY = 'creator_profile_asked_v1';
const AVATAR_DIR = `${FileSystem.documentDirectory}creator/`;

let profile: CreatorProfile | null = null;
let asked = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const creatorRestored: Promise<void> = AsyncStorage.multiGet([KEY, ASKED_KEY]).then(([[, p], [, a]]) => {
    if (p) profile = JSON.parse(p) as CreatorProfile;
    asked = a === '1';
    emit();
}).catch(() => {});

export function getCreator(): CreatorProfile | null {
    return profile;
}

/** True once the profile has been asked for (filled in or not). */
export function creatorAsked(): boolean {
    return asked || !!profile;
}

export function setCreator(next: CreatorProfile | null) {
    profile = next ? { ...next, handle: cleanHandle(next.handle) } : null;
    asked = true;
    void AsyncStorage.multiSet([[KEY, JSON.stringify(profile)], [ASKED_KEY, '1']]).catch(() => {});
    if (!profile) void AsyncStorage.removeItem(KEY).catch(() => {});
    emit();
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

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => profile;

export function useCreator(): CreatorProfile | null {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
