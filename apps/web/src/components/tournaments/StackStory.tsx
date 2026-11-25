// src/components/tournaments/StackStory.tsx
//
// "Stack story" on a tournament's Post from today card: a 4:5 chart poster
// (1080 × 1350 PNG) drawn on a canvas in the browser, so it needs no renderer.
// The app's look: the violet stack line and wash on near-black, the
// tournament's name, where and when, and the stack now (or how it ended), in
// the Studio's own fonts. Browser only; PostFromToday.tsx saves it.

import { smoothPath, yScale, type Pt } from './lib';
import { fonts, spaced, toPng, wordmark, wrap } from './still';

export interface StoryData {
    name: string;
    /** "Horseshoe Las Vegas · Nov 9". */
    where: string;
    /** The big number: "68,200", "3rd of 212". */
    headline: string;
    /** Under it: "Current stack · 34.1 BB". */
    sub: string;
    values: number[];
    start: number | null;
    /** Three small numbers along the bottom. */
    facts: { label: string; value: string }[];
    fileName: string;
}

const W = 1080;
const H = 1350;
const M = 84;

export async function drawStackStory(d: StoryData): Promise<Blob> {
    const f = fonts();
    const { sans, mono } = f;
    await Promise.all([
        document.fonts.load(`800 76px ${sans}`), document.fonts.load(`600 30px ${sans}`), document.fonts.load(`500 150px ${mono}`),
    ]).catch(() => {});

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    // Background: near-black with a violet light from the top left.
    const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
    bg.addColorStop(0, '#22144F');
    bg.addColorStop(0.55, '#110C26');
    bg.addColorStop(1, '#0C0C16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.75, H * 0.68, 0, W * 0.75, H * 0.68, W * 0.7);
    glow.addColorStop(0, 'rgba(93, 59, 231, 0.28)');
    glow.addColorStop(1, 'rgba(93, 59, 231, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    wordmark(ctx, f, M, M + 26, W - M, 'STACK STORY');

    // Name, where.
    ctx.fillStyle = '#fff';
    ctx.font = `800 76px ${sans}`;
    const nameLines = wrap(ctx, d.name, W - 2 * M, 2);
    let y = 270;
    for (const l of nameLines) {
        ctx.fillText(l, M, y);
        y += 84;
    }
    ctx.font = `500 32px ${sans}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    if (d.where) ctx.fillText(wrap(ctx, d.where, W - 2 * M, 1)[0], M, y - 18);

    // The headline number.
    ctx.fillStyle = '#fff';
    ctx.font = `500 ${d.headline.length > 9 ? 112 : 150}px ${mono}`;
    spaced(ctx, -4);
    ctx.fillText(d.headline, M - 6, y + 150);
    spaced(ctx, 0);
    ctx.font = `600 32px ${sans}`;
    ctx.fillStyle = '#A08CFF';
    ctx.fillText(d.sub, M, y + 206);

    // The chart.
    const top = 790, bottom = 1130, left = M, right = W - M;
    const series = d.values.length === 0 ? [0, 0] : d.values.length === 1 ? [d.values[0], d.values[0]] : d.values;
    const sy = yScale(series, top, bottom, d.start != null ? [d.start] : []);
    const pts = series.map((v, i) => [left + (i / (series.length - 1)) * (right - left), sy(v)] as Pt);
    const line = new Path2D(smoothPath(pts));
    const area = new Path2D(`${smoothPath(pts)} L${right} ${bottom + 40} L${left} ${bottom + 40} Z`);
    const wash = ctx.createLinearGradient(0, top, 0, bottom + 40);
    wash.addColorStop(0, 'rgba(124, 92, 255, 0.5)');
    wash.addColorStop(1, 'rgba(124, 92, 255, 0)');
    ctx.fillStyle = wash;
    ctx.fill(area);
    if (d.start != null) {
        const by = sy(d.start);
        ctx.save();
        ctx.setLineDash([8, 10]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(left, by);
        ctx.lineTo(right, by);
        ctx.stroke();
        ctx.restore();
    }
    ctx.save();
    ctx.shadowColor = 'rgba(139, 108, 255, 0.8)';
    ctx.shadowBlur = 24;
    ctx.strokeStyle = '#8B6CFF';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(line);
    ctx.restore();
    const [ex, ey] = pts[pts.length - 1];
    ctx.fillStyle = 'rgba(139, 108, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(ex, ey, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(ex, ey, 10, 0, Math.PI * 2);
    ctx.fill();

    // Facts along the bottom.
    const colW = (W - 2 * M) / Math.max(1, d.facts.length);
    d.facts.forEach((f, i) => {
        const x = M + i * colW;
        ctx.font = `500 20px ${mono}`;
        spaced(ctx, 3);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.fillText(f.label.toUpperCase(), x, 1222);
        spaced(ctx, -1);
        ctx.font = `500 40px ${mono}`;
        ctx.fillStyle = '#fff';
        ctx.fillText(f.value, x, 1272);
    });
    spaced(ctx, 0);

    return toPng(canvas);
}
