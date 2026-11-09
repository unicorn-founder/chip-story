// components/editor/export.ts
//
// Turning the canvas into a file and sending it on. A canvas with a GIF on it
// exports as a short video (frames captured from the live view, joined with
// ffmpeg); anything else is a PNG. Both are saved to Photos first, so "Ready to
// post" can always say where the file went.

import { PixelRatio, Platform } from 'react-native';
import type { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import * as ExpoSharing from 'expo-sharing';
import Share from 'react-native-share';
import { FFmpegKit, ReturnCode } from 'ffmpeg-kit-react-native';
import { t } from '@/lib/i18n';

const FACEBOOK_APP_ID = '934211069229145';
export const VIDEO_SECONDS = 6;
const VIDEO_FPS = 8;

export type Rendered = { uri: string; kind: 'image' | 'video'; w: number; h: number };

export async function renderImage(ref: View, out: { w: number; h: number }): Promise<Rendered> {
    // view-shot sizes are in points and get multiplied by the screen scale.
    const scale = PixelRatio.get();
    const uri = await captureRef(ref, { format: 'png', quality: 1, width: out.w / scale, height: out.h / scale, result: 'tmpfile' });
    return { uri, kind: 'image', ...out };
}

/** Records the live canvas for VIDEO_SECONDS; `cancelled()` stops between frames. */
export async function renderVideo(
    ref: View,
    out: { w: number; h: number },
    onProgress: (fraction: number) => void,
    cancelled: () => boolean,
): Promise<Rendered | null> {
    const dir = `${FileSystem.cacheDirectory}editor_frames/`;
    await FileSystem.deleteAsync(dir, { idempotent: true });
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const frames = VIDEO_SECONDS * VIDEO_FPS;
    const interval = 1000 / VIDEO_FPS;

    for (let i = 0; i < frames; i++) {
        if (cancelled()) return null;
        const started = Date.now();
        // Frames at the canvas's own size; ffmpeg scales once at the end.
        const uri = await captureRef(ref, { format: 'jpg', quality: 0.9, result: 'tmpfile' });
        // view-shot's temp files can't be moved or deleted from here; copy them, and
        // React Native clears its tmp folder itself.
        await FileSystem.copyAsync({ from: fileUri(uri), to: `${dir}f${String(i).padStart(4, '0')}.jpg` });
        onProgress(((i + 1) / frames) * 0.85);
        const wait = interval - (Date.now() - started);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    if (cancelled()) return null;

    const output = `${FileSystem.cacheDirectory}poker_creator_${Date.now()}.mp4`;
    const cmd = [
        `-framerate ${VIDEO_FPS}`,
        `-i ${dir}f%04d.jpg`,
        `-vf "scale=${out.w}:${out.h}:force_original_aspect_ratio=increase,crop=${out.w}:${out.h},format=yuv420p"`,
        '-c:v mpeg4 -q:v 3 -r 30',
        '-movflags +faststart',
        `-y ${output}`,
    ].join(' ');
    const session = await FFmpegKit.execute(cmd);
    await FileSystem.deleteAsync(dir, { idempotent: true });
    if (!ReturnCode.isSuccess(await session.getReturnCode())) {
        throw new Error(t.editor.errors.render);
    }
    onProgress(1);
    return { uri: output, kind: 'video', ...out };
}

export function cancelRender() {
    void FFmpegKit.cancel();
}

/** Saves to Photos; false when the user declined access. */
export async function saveToPhotos(file: Rendered): Promise<boolean> {
    const { status } = await MediaLibrary.requestPermissionsAsync(true);
    if (status !== 'granted') return false;
    await MediaLibrary.saveToLibraryAsync(fileUri(file.uri));
    return true;
}

export type ShareTarget = 'stories' | 'reels' | 'whatsapp' | 'telegram' | 'more';

export const SHARE_TARGETS: { key: ShareTarget; label: string; colors: [string, string]; icon: 'instagram' | 'film' | 'message' | 'send' | 'more' }[] = [
    { key: 'stories', label: 'Stories', colors: ['#F58529', '#C13584'], icon: 'instagram' },
    { key: 'reels', label: 'Reels', colors: ['#833AB4', '#E1306C'], icon: 'film' },
    { key: 'whatsapp', label: 'WhatsApp', colors: ['#25D366', '#128C7E'], icon: 'message' },
    { key: 'telegram', label: 'Telegram', colors: ['#2AABEE', '#229ED9'], icon: 'send' },
    { key: 'more', get label() { return t.editor.ready.more; }, colors: ['#2A2A2A', '#1A1A1A'], icon: 'more' },
];

export async function shareTo(target: ShareTarget, file: Rendered): Promise<void> {
    const uri = fileUri(file.uri);
    const mime = file.kind === 'video' ? 'video/mp4' : 'image/png';
    try {
        if (target === 'stories' && Platform.OS === 'ios') {
            if (file.kind === 'video') {
                await Share.shareSingle({ social: Share.Social.INSTAGRAM_STORIES, backgroundVideo: uri, appId: FACEBOOK_APP_ID } as never);
            } else {
                const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
                await Share.shareSingle({ social: Share.Social.INSTAGRAM_STORIES, backgroundImage: `data:image/png;base64,${base64}`, appId: FACEBOOK_APP_ID } as never);
            }
            return;
        }
        if (target === 'reels' || target === 'stories') {
            await Share.shareSingle({ social: Share.Social.INSTAGRAM, url: uri, type: mime } as never);
            return;
        }
        if (target === 'whatsapp') {
            await Share.shareSingle({ social: Share.Social.WHATSAPP, url: uri, type: mime } as never);
            return;
        }
        if (target === 'telegram') {
            await Share.shareSingle({ social: Share.Social.TELEGRAM, url: uri, type: mime } as never);
            return;
        }
        await ExpoSharing.shareAsync(uri, { mimeType: mime, UTI: file.kind === 'video' ? 'public.mpeg-4' : 'public.png' });
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        // react-native-share rejects when the sheet is dismissed; that is not an error.
        if (/did not share|cancel/i.test(message)) return;
        // The app isn't installed: fall back to the system sheet rather than failing.
        if (target !== 'more') {
            await ExpoSharing.shareAsync(uri, { mimeType: mime });
            return;
        }
        throw e;
    }
}

function fileUri(path: string): string {
    return path.startsWith('file://') ? path : `file://${path}`;
}
