// lib/hand/export.ts
//
// The last two steps of exporting a hand reel, after the editor has captured
// one transparent PNG per stretch of time in which nothing changes: composite them onto the clip with
// ffmpeg, then save the result to Photos — or, for Save, only keep it in the
// draft's export folder, where Share on Live picks it up. Also the fallback when compositing
// fails — a still of the final state saved as an image.

import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { whenActive } from '@/lib/foreground';
import { workDir } from '@/lib/hand/read';
import { ExportCancelled, composite, compositeCancelled, posterFrame, toUri, type CompositeExtras, type OverlayLayer } from '@/lib/hand/video';
import { t } from '@/lib/i18n';

export interface ExportedReel {
    uri: string;
    poster: string | null;
}

export async function exportDir(id: string): Promise<string> {
    const dir = `${workDir(id)}export/`;
    await FileSystem.deleteAsync(dir, { idempotent: true });
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    return dir;
}

async function saveToPhotos(uri: string): Promise<void> {
    // In front, where the Photos permission can ask (a composite may finish just as the app leaves).
    await whenActive();
    const p = await MediaLibrary.requestPermissionsAsync(true);
    if (!p.granted) throw new Error(t.reel.errors.photos);
    await MediaLibrary.saveToLibraryAsync(uri);
}

export async function compositeAndSave(clipUri: string, layers: OverlayLayer[], extras: CompositeExtras, dir: string, onPhase: (p: 'compose' | 'save') => void, toPhotos = true): Promise<ExportedReel> {
    onPhase('compose');
    const out = toUri(`${dir}reel-${Date.now()}.mp4`);
    await composite(clipUri, layers, out, extras);
    // Cancelled as the composite finished: nothing goes to Photos.
    if (compositeCancelled()) throw new ExportCancelled();
    if (toPhotos) {
        onPhase('save');
        await saveToPhotos(out);
    }
    const poster = `${dir}poster.jpg`;
    const at = Math.max(0, layers[Math.floor(layers.length / 2)]?.from ?? 0);
    const ok = await posterFrame(out, at, poster).then(() => true).catch(() => false);
    return { uri: out, poster: ok ? poster : null };
}

export async function saveStill(uri: string): Promise<void> {
    await saveToPhotos(uri);
}
