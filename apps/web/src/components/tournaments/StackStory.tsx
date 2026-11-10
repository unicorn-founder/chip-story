'use client';

// src/components/tournaments/StackStory.tsx
//
// "Stack story" in Make from this tournament: a 4:5 chart poster (1080 × 1350
// PNG) drawn on a canvas in the browser and downloaded, so it needs no
// renderer. The app's look: the violet stack line and wash on near-black, the
// tournament's name, where and when, and the stack now (or how it ended), in
// the Studio's own fonts.

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/client';
import { smoothPath, yScale, type Pt } from './lib';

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
// Icon/spade from components/ui/Icon.tsx, on its 24px grid.
const SPADE = 'M12 3c3 3.2 8 6.3 8 10.5A4.5 4.5 0 0 1 12.7 16c.4 1.8 1.2 3.4 2.3 5H9c1.1-1.6 1.9-3.2 2.3-5A4.5 4.5 0 0 1 4 13.5C4 9.3 9 6.2 12 3z';

/** The page's own font stacks (next/font names them), so the poster matches the Studio. */
function fonts(): { sans: string; mono: string } {
    const probe = document.createElement('span');
    probe.className = 'num';
    document.body.appendChild(probe);
    const mono = getComputedStyle(probe).fontFamily;
    probe.remove();
    return { sans: getComputedStyle(document.body).fontFamily, mono };
}

function spaced(ctx: CanvasRenderingContext2D, px: number) {
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Breaks `text` into at most `max` lines that fit `width`, ellipsing the last. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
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

async function draw(d: StoryData): Promise<Blob> {
    const { sans, mono } = fonts();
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

    // Wordmark and label.
    ctx.fillStyle = '#5D3BE7';
    ctx.beginPath();
    ctx.roundRect(M, M, 52, 52, 14);
    ctx.fill();
    ctx.save();
    ctx.translate(M + 26 - 15, M + 26 - 15);
    ctx.scale(30 / 24, 30 / 24);
    ctx.fillStyle = '#fff';
    ctx.fill(new Path2D(SPADE));
    ctx.restore();
    ctx.textBaseline = 'middle';
    ctx.font = `700 30px ${sans}`;
    ctx.fillStyle = '#fff';
    ctx.fillText('PokerCreator', M + 70, M + 27);
    ctx.fillStyle = '#A08CFF';
    ctx.fillText('.ai', M + 70 + ctx.measureText('PokerCreator').width, M + 27);
    ctx.font = `500 22px ${mono}`;
    spaced(ctx, 4);
    ctx.textAlign = 'right';
    ctx.fillText('STACK STORY', W - M, M + 27);
    ctx.textAlign = 'left';
    spaced(ctx, 0);

    // Name, where.
    ctx.textBaseline = 'alphabetic';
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

    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}

export function StackStory({ data, className = 'btn btn-secondary btn-s' }: { data: StoryData; className?: string }) {
    const [busy, setBusy] = useState(false);
    const toast = useToast();

    async function make() {
        setBusy(true);
        try {
            const blob = await draw(data);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = data.fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
            toast({ kind: 'success', message: 'Stack story downloaded' });
        } catch (e) {
            console.error('[web] stack story failed', e);
            toast({ kind: 'error', message: 'Couldn’t make the poster. Try again.' });
        } finally {
            setBusy(false);
        }
    }

    return (
        <button type="button" className={className} onClick={make} disabled={busy}>
            {busy ? <span className="spinner" /> : <Icon name="download" />} Make
        </button>
    );
}
