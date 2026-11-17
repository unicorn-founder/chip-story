// lib/sync/media.ts
//
// Files that travel with synced data: the avatar, the end card's art, its own
// pictures, music and animated background, and the photos, GIFs and sounds
// placed on a hand reel. On the phone the editor, the player
// and the ffmpeg export all read them as files in the app's documents; in
// Supabase they are public URLs in chip-photos, as the web keeps them
// (apps/web components/brand/BrandKit.tsx, components/endcard/upload.ts).
//
// toRemote uploads a file once and answers its URL from then on; toLocal
// downloads a URL once and answers its file. Both remember the pair, both
// ways, so a profile pulled back down after a push points at the files it
// already had. Files are remembered by their path inside documents, since iOS
// moves the app's container on every update (lib/hand/store.ts rebaseFiles).
// Anything that isn't a file (a URL, an asset id) passes through unchanged.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '@/services/supabase';
import { STUDIO_BASE_URL } from '@/services/config';

const BUCKET = 'chip-photos';
const KEY = 'synced_media_v1';
const DIR = `${FileSystem.documentDirectory}synced/`;

const TYPES: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', mp4: 'video/mp4', mov: 'video/quicktime',
};

/** Path inside documents (or caches) → URL, and back. */
let pairs: { up: Record<string, string>; down: Record<string, string> } | null = null;

async function load() {
    if (pairs) return pairs;
    try { pairs = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '') as typeof pairs; } catch { pairs = null; }
    pairs ??= { up: {}, down: {} };
    return pairs;
}

async function remember(rel: string, url: string) {
    const p = await load();
    p.up[rel] = url;
    p.down[url] = rel;
    await AsyncStorage.setItem(KEY, JSON.stringify(p)).catch(() => {});
}

/** "file:///…/Documents/creator/a.jpg" → "documents:creator/a.jpg". */
function relOf(uri: string): string {
    const docs = FileSystem.documentDirectory ?? '';
    const caches = FileSystem.cacheDirectory ?? '';
    if (docs && uri.startsWith(docs)) return `documents:${uri.slice(docs.length)}`;
    if (caches && uri.startsWith(caches)) return `caches:${uri.slice(caches.length)}`;
    return uri;
}

function fileOf(rel: string): string {
    if (rel.startsWith('documents:')) return `${FileSystem.documentDirectory}${rel.slice(10)}`;
    if (rel.startsWith('caches:')) return `${FileSystem.cacheDirectory}${rel.slice(7)}`;
    return rel;
}

const extOf = (s: string) => /\.([a-z0-9]{2,4})(?:[?#]|$)/i.exec(s)?.[1]?.toLowerCase() ?? 'bin';
const rand = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Our own public Storage URL, or one of the web studio's built-in sounds: all we download. */
function ours(url: string): boolean {
    const base = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
    return (!!base && url.startsWith(`${base}/storage/v1/object/public/${BUCKET}/`)) || url.startsWith(`${STUDIO_BASE_URL}/audio/`);
}

/**
 * A file's public URL, uploading it under `{folder}/{userId}/` the first time.
 * `folder` is 'avatars' for the avatar (the web accepts only those),
 * 'creator' for the rest of the profile and 'reels' for what's on a reel.
 */
export async function toRemote<T extends string | null | undefined>(uri: T, folder: 'avatars' | 'creator' | 'reels', userId: string): Promise<T | string> {
    if (!uri || !uri.startsWith('file://')) return uri;
    const rel = relOf(uri);
    const known = (await load()).up[rel];
    if (known) return known;
    const ext = extOf(uri);
    const path = `${folder}/${userId}/${rand()}.${ext}`;
    const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
    const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: TYPES[ext] ?? 'application/octet-stream', cacheControl: '31536000', upsert: false });
    if (error) throw error;
    const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    await remember(rel, url);
    return url;
}

/** A URL as a file in the app's documents, downloading it the first time. Other URLs pass through. */
export async function toLocal<T extends string | null | undefined>(url: T): Promise<T | string> {
    if (!url || !ours(url)) return url;
    const known = (await load()).down[url];
    if (known) {
        const file = fileOf(known);
        if ((await FileSystem.getInfoAsync(file)).exists) return file;
    }
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
    const file = `${DIR}${rand()}.${extOf(url)}`;
    const res = await FileSystem.downloadAsync(url, file);
    if (res.status !== 200) {
        await FileSystem.deleteAsync(file, { idempotent: true });
        throw new Error(`Download failed (${res.status})`);
    }
    await remember(relOf(file), url);
    return file;
}
