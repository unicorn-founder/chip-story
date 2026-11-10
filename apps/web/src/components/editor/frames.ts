'use client';

// src/components/editor/frames.ts
//
// Stills from the clip, for the timeline's filmstrip and the card picker's
// frame. Each grab seeks a private, muted <video> of its own so the editor's
// playback never jumps. Without a clip (demo mode) the stills are the same
// dark gradient the renderer draws.

export interface Still {
    t: number;
    canvas: HTMLCanvasElement;
}

function load(src: string): Promise<HTMLVideoElement> {
    return new Promise((resolve, reject) => {
        const v = document.createElement('video');
        v.crossOrigin = 'anonymous';
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.onloadeddata = () => resolve(v);
        v.onerror = () => reject(new Error('The clip didn’t load.'));
        v.src = src;
    });
}

function seek(v: HTMLVideoElement, t: number): Promise<void> {
    return new Promise((resolve) => {
        const done = () => { v.removeEventListener('seeked', done); resolve(); };
        v.addEventListener('seeked', done);
        v.currentTime = Math.max(0, Math.min(t, (v.duration || t) - 0.05));
    });
}

/** `source` cover-cropped into the rectangle. */
export function drawCover(ctx: CanvasRenderingContext2D, source: CanvasImageSource, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
    const s = Math.max(dw / sw, dh / sh);
    const cw = dw / s, ch = dh / s;
    ctx.drawImage(source, (sw - cw) / 2, (sh - ch) / 2, cw, ch, dx, dy, dw, dh);
}

/** The renderer's no-clip frame, a little lighter or darker by `k` so a strip of them reads as frames. */
export function drawPlaceholder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, k = 0) {
    const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
    g.addColorStop(0, `hsl(228, 38%, ${20 + k * 6}%)`);
    g.addColorStop(1, 'hsl(228, 40%, 6%)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
}

/**
 * Grabs a still at each of `times` (seconds), `w`×`h` pixels each, calling
 * `onStill` as each one arrives. Stops early when `isCancelled` says so.
 */
export async function grabStills(src: string, times: number[], w: number, h: number, onStill: (s: Still, i: number) => void, isCancelled: () => boolean): Promise<void> {
    const v = await load(src);
    try {
        for (let i = 0; i < times.length; i++) {
            if (isCancelled()) return;
            await seek(v, times[i]);
            if (isCancelled()) return;
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            drawCover(ctx, v, v.videoWidth, v.videoHeight, 0, 0, w, h);
            onStill({ t: times[i], canvas }, i);
        }
    } finally {
        v.removeAttribute('src');
        v.load();
    }
}
