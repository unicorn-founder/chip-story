// components/timeline/share.ts
//
// What Share on Live (app/share-timeline.tsx) sends: real files through the
// system share sheet. Photos and stack scans live in Storage, so they are
// downloaded first. A hand reel goes as its last export (lib/hand/export.ts
// writes it to the draft's export folder) or, never exported, as its clip.

import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';
import { workDir, type HandDraft } from '@/lib/hand/store';
import { t } from '@/lib/i18n';

/** A Storage photo as a local file, or null when it would not download. */
export async function downloadPhoto(url: string, id: string): Promise<string | null> {
    const ext = url.split('?')[0].match(/\.(jpe?g|png|heic|webp)$/i)?.[1] ?? 'jpg';
    const res = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}share_${id}.${ext}`);
    return res.status === 200 ? res.uri : null;
}

/** The edited reel if it has been exported, else null. */
export async function exportedReel(d: HandDraft): Promise<string | null> {
    const dir = `${workDir(d.id)}export/`;
    const files = await FileSystem.readDirectoryAsync(dir).catch(() => [] as string[]);
    const reel = files.filter((f) => /^reel-\d+\.mp4$/.test(f)).sort().pop();
    return reel ? `${dir}${reel}` : null;
}

/** What to send for a reel: the export, or the clip it was cut from. */
export async function reelFile(d: HandDraft): Promise<string | null> {
    const out = await exportedReel(d);
    if (out) return out;
    const clip = await FileSystem.getInfoAsync(d.clip.uri);
    return clip.exists ? d.clip.uri : null;
}

export async function shareFiles(urls: string[], title: string): Promise<void> {
    if (urls.length === 0) throw new Error(t.chips.share.nothingLoaded);
    await Share.open({ title, urls, failOnCancel: false });
}
