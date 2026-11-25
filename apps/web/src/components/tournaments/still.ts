// src/components/tournaments/still.ts
//
// What the tournament stills share (StackStory.tsx's 4:5 poster and
// StackUpdate.tsx's 9:16 story): the Studio's fonts on a canvas, letter
// spacing, wrapping, the PokerCreator.ai wordmark, getting the PNG onto the
// device it will be posted from, and keeping a copy in the stills bucket for
// the Reels library. Browser only.

import { inAppBrowser } from '@/lib/in-app-browser';
import { createClient } from '@/lib/supabase/browser';
import { STILLS_BUCKET, stillPath, thumbPath } from '@/lib/stills';

// Icon/spade from components/ui/Icon.tsx, on its 24px grid.
const SPADE = 'M12 3c3 3.2 8 6.3 8 10.5A4.5 4.5 0 0 1 12.7 16c.4 1.8 1.2 3.4 2.3 5H9c1.1-1.6 1.9-3.2 2.3-5A4.5 4.5 0 0 1 4 13.5C4 9.3 9 6.2 12 3z';

/** The page's own font stacks (next/font names them), so a still matches the Studio. */
export function fonts(): { sans: string; mono: string } {
    const probe = document.createElement('span');
    probe.className = 'num';
    document.body.appendChild(probe);
    const mono = getComputedStyle(probe).fontFamily;
    probe.remove();
    return { sans: getComputedStyle(document.body).fontFamily, mono };
}

export function spaced(ctx: CanvasRenderingContext2D, px: number) {
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Breaks `text` into at most `max` lines that fit `width`, ellipsing the last. */
export function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width <= width || !line) line = next;
        else {
            lines.push(line);
            line = word;
        }
    }
    if (line) lines.push(line);
    if (lines.length <= max) return lines;
    const kept = lines.slice(0, max);
    let last = kept[max - 1];
    while (ctx.measureText(`${last}…`).width > width && last.length > 1) last = last.slice(0, -1);
    kept[max - 1] = `${last.trimEnd()}…`;
    return kept;
}

/** The spade tile, "PokerCreator.ai", and `label` set right, along the line `y` (their middle). */
export function wordmark(ctx: CanvasRenderingContext2D, f: { sans: string; mono: string }, x: number, y: number, right: number, label: string) {
    ctx.fillStyle = '#5D3BE7';
    ctx.beginPath();
    ctx.roundRect(x, y - 26, 52, 52, 14);
    ctx.fill();
    ctx.save();
    ctx.translate(x + 26 - 15, y - 15);
    ctx.scale(30 / 24, 30 / 24);
    ctx.fillStyle = '#fff';
    ctx.fill(new Path2D(SPADE));
    ctx.restore();
    ctx.textBaseline = 'middle';
    ctx.font = `700 30px ${f.sans}`;
    ctx.fillStyle = '#fff';
    ctx.fillText('PokerCreator', x + 70, y + 1);
    ctx.fillStyle = '#A08CFF';
    ctx.fillText('.ai', x + 70 + ctx.measureText('PokerCreator').width, y + 1);
    ctx.font = `500 22px ${f.mono}`;
    spaced(ctx, 4);
    ctx.textAlign = 'right';
    ctx.fillText(label, right, y + 1);
    ctx.textAlign = 'left';
    spaced(ctx, 0);
    ctx.textBaseline = 'alphabetic';
}

export function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}

/** A phone or tablet, by the browser itself (an iPad says it's a Mac but has a touch screen). */
function isMobile(): boolean {
    return /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
}

/**
 * The image onto the device: the share sheet on a phone that can share files
 * (Save Image puts it in Photos, or it goes straight to Instagram), else a
 * download. In TikTok's or Instagram's in-app browser, where a download does
 * nothing, it hands back an object URL for the caller to show, so the image
 * can be pressed and held to save; the caller revokes it when that closes.
 */
export async function saveImage(blob: Blob, name: string): Promise<{ how: 'shared' | 'downloaded' | 'cancelled' } | { how: 'hold'; url: string }> {
    const file = new File([blob], name, { type: 'image/png' });
    if (isMobile()) {
        try {
            if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file] });
                return { how: 'shared' };
            }
        } catch (e) {
            if (e instanceof DOMException && e.name === 'AbortError') return { how: 'cancelled' };
            // Not allowed here after all (the tap's permission can run out while the image draws): below.
        }
    }
    const url = URL.createObjectURL(blob);
    if (inAppBrowser(navigator.userAgent)) return { how: 'hold', url };
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { how: 'downloaded' };
}

/** A 360-wide JPEG of the image, for the library's grid. */
async function thumbnail(blob: Blob): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    const w = 360;
    const h = Math.round((bitmap.height / bitmap.width) * w);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.82));
}

/**
 * Keeps the image (and its thumbnail) in the stills bucket so the Reels
 * library can show it again on any device. Answers the PNG's path, or null if
 * it couldn't (signed out, demo mode, the bucket not there yet): the image is
 * already on the device, so this never fails the make.
 */
export async function uploadStill(blob: Blob, eventId: string, stillId: string): Promise<string | null> {
    try {
        const supabase = createClient();
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return null;
        const path = stillPath(session.user.id, eventId, stillId);
        const bucket = supabase.storage.from(STILLS_BUCKET);
        const { error } = await bucket.upload(path, blob, { contentType: 'image/png', upsert: false });
        if (error) throw error;
        // The grid falls back to the PNG itself, so a failed thumbnail isn't a failed upload.
        await thumbnail(blob)
            .then((t) => bucket.upload(thumbPath(path), t, { contentType: 'image/jpeg', upsert: false }))
            .catch((e) => console.warn('[web] still thumbnail not kept', e));
        return path;
    } catch (e) {
        console.warn('[web] still not kept in the library', e);
        return null;
    }
}
