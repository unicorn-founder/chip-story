'use client';

// src/components/endcard/upload.ts
//
// The end card's own files — a picture on the card, a song, a voice-over —
// go up to the public chip-photos bucket under reel-media/<user>/, as the reel
// editor's Media panel does (components/editor/MediaPanel.tsx): the canvas
// needs an unlisted public URL to draw a picture and still export, the export
// fetches the sound, and the save checks both are ours (lib/reel/end-card-check.ts).
// In demo mode a file stays in the browser.

import { createClient } from '@/lib/supabase/browser';

const BUCKET = 'chip-photos';

export const PICTURE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export const SOUND_TYPES: Record<string, string> = {
    'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac',
    'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'audio/ogg': 'ogg',
};
export const MAX_PICTURE = 10 * 1024 * 1024;
export const MAX_SOUND = 15 * 1024 * 1024;

/** The file's public URL once it's up (a blob: URL in demo mode). */
export async function uploadCardFile(file: Blob, ext: string, { viewerId, demo }: { viewerId: string; demo: boolean }): Promise<string> {
    if (demo) return URL.createObjectURL(file);
    const supabase = createClient();
    const path = `reel-media/${viewerId}/endcard-${Date.now().toString(36)}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, cacheControl: '31536000', upsert: false });
    if (error) throw error;
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** A picture's width ÷ height, or 1 when it won't load. */
export function measure(src: string): Promise<number> {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1);
        img.onerror = () => resolve(1);
        img.src = src;
    });
}

/** A file's name without its extension, for a row. */
export const baseName = (name: string) => name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Your file';
