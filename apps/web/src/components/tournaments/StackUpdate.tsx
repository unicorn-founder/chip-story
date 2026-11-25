// src/components/tournaments/StackUpdate.tsx
//
// "Stack update" on a tournament's Post from today card: one stack as a 9:16
// story (1080 × 1920 PNG) drawn on a canvas in the browser, like the Stack
// story poster beside it (StackStory.tsx). The stack photo fills the frame
// when the stack was counted from one, darkened towards the bottom; without a
// photo it's the poster's violet on near-black. Over it: the tournament, the
// day and blind, the stack, its big blinds and players left, and how far it
// is from the start. Text stays out of the top 13% and bottom 17%, where
// Instagram, TikTok and YouTube put their own buttons on a story.
// Browser only; PostFromToday.tsx saves it.

import { fonts, spaced, toPng, wordmark, wrap } from './still';

export interface UpdateData {
    name: string;
    /** "Day 1 · BB 2,000". */
    where: string;
    /** "68,200". */
    headline: string;
    /** "34.1 BB · 1,210 / 1,850 left". */
    sub: string;
    /** "+14% on the start", or null without a starting stack. */
    change: string | null;
    /** The stack's photo (public Storage URL), or null for a typed stack. */
    photoUrl: string | null;
    fileName: string;
}

const W = 1080;
const H = 1920;
const M = 84;

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('The photo didn’t load.'));
        img.src = src;
    });
}

function background(ctx: CanvasRenderingContext2D, photo: HTMLImageElement | null) {
    if (photo) {
        // Cover the frame, centred.
        const s = Math.max(W / photo.naturalWidth, H / photo.naturalHeight);
        const w = photo.naturalWidth * s, h = photo.naturalHeight * s;
        ctx.drawImage(photo, (W - w) / 2, (H - h) / 2, w, h);
        const shade = ctx.createLinearGradient(0, 0, 0, H);
        shade.addColorStop(0, 'rgba(12, 12, 22, 0.55)');
        shade.addColorStop(0.3, 'rgba(12, 12, 22, 0.15)');
        shade.addColorStop(0.55, 'rgba(12, 12, 22, 0.55)');
        shade.addColorStop(1, 'rgba(12, 12, 22, 0.92)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, W, H);
        return;
    }
    const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
    bg.addColorStop(0, '#22144F');
    bg.addColorStop(0.55, '#110C26');
    bg.addColorStop(1, '#0C0C16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.7, H * 0.42, 0, W * 0.7, H * 0.42, W * 0.8);
    glow.addColorStop(0, 'rgba(93, 59, 231, 0.32)');
    glow.addColorStop(1, 'rgba(93, 59, 231, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
}

async function draw(d: UpdateData, photo: HTMLImageElement | null): Promise<Blob> {
    const f = fonts();
    const { sans, mono } = f;
    await Promise.all([
        document.fonts.load(`800 68px ${sans}`), document.fonts.load(`600 36px ${sans}`), document.fonts.load(`500 190px ${mono}`),
    ]).catch(() => {});

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    background(ctx, photo);

    wordmark(ctx, f, M, 290, W - M, 'STACK UPDATE');

    // Built up from the bottom of the safe area.
    const bottom = H - 330;
    let y = bottom;

    if (d.change) {
        ctx.font = `500 30px ${mono}`;
        const pad = 22;
        const w = ctx.measureText(d.change).width + pad * 2;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.beginPath();
        ctx.roundRect(M, y - 60, w, 60, 14);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.change, M + pad, y - 29);
        ctx.textBaseline = 'alphabetic';
        y -= 60 + 44;
    }

    ctx.font = `600 38px ${sans}`;
    ctx.fillStyle = '#B9A9FF';
    if (d.sub) ctx.fillText(wrap(ctx, d.sub, W - 2 * M, 1)[0], M, y);
    y -= 64;

    ctx.fillStyle = '#fff';
    ctx.font = `500 ${d.headline.length > 9 ? 150 : 190}px ${mono}`;
    spaced(ctx, -6);
    ctx.fillText(d.headline, M - 8, y);
    spaced(ctx, 0);
    y -= d.headline.length > 9 ? 170 : 200;

    ctx.font = `500 34px ${sans}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    if (d.where) ctx.fillText(wrap(ctx, d.where, W - 2 * M, 1)[0], M, y);
    y -= 62;

    ctx.fillStyle = '#fff';
    ctx.font = `800 68px ${sans}`;
    const lines = wrap(ctx, d.name, W - 2 * M, 2);
    for (let i = lines.length - 1; i >= 0; i--) {
        ctx.fillText(lines[i], M, y);
        y -= 78;
    }

    return toPng(canvas);
}

/**
 * The story as a PNG. A photo that won't load, or that the browser won't let
 * a canvas export (Storage without CORS), drops back to the plain background
 * rather than failing.
 */
export async function drawStackUpdate(d: UpdateData): Promise<Blob> {
    const photo = d.photoUrl ? await loadImage(d.photoUrl).catch(() => null) : null;
    if (!photo) return draw(d, null);
    try {
        return await draw(d, photo);
    } catch (e) {
        if (e instanceof DOMException && e.name === 'SecurityError') return draw(d, null);
        throw e;
    }
}
