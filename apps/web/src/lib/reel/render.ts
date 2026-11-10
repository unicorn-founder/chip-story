// src/lib/reel/render.ts
//
// The one renderer for hand reels on the web. drawFrame() draws the reel as it
// is at second `t` onto a 2D canvas of any size: the clip, the player plates,
// the runout, the texts, stamps, actions and pictures, the creator's badge and
// the watermark, and after the clip the end card. Every layer can be moved
// (ReelLayer x and y); unmoved, each kind keeps its default place. The editor's stage, its fullscreen Preview and the export
// all call it with the same draft, so what you see is what you export; Brand
// kit can call drawEndCard() for its preview.
//
//   canvas.width = 1080 * s; canvas.height = 1920 * s;
//   const boxes = drawFrame(canvas.getContext('2d')!, { draft, profile, t, video, scale: s });
//
// Everything is laid out on a 1080×1920 base (the phone's 360×640 canvas at
// 3×, apps/mobile/components/hand/reel-overlay.tsx) and scaled by `scale`.
// The layout follows the phone's default: both player plates stacked together
// at the top, the runout centred at the bottom, the hook in between — all
// inside every platform's safe area (lib/reel/platforms.ts).
//
// Drawing only: no React. Pictures load from their URL the first time they're
// drawn (a placeholder holds their place until then; onImageLoad says when to
// draw again, and an export awaits loadImages()). It reads the page's font variables
// (--font-sans, --font-mono, set by next/font in app/layout.tsx) when there is
// a document; an export should await document.fonts.ready before its first
// frame. Without a video (demo mode, a clip not loaded yet) the clip is a dark
// gradient.

import type { CreatorProfile } from '@/lib/data/profile';
import type { ReadResult, ReelDoc, ReelDraft, ReelLayer, SafeArea, Street } from './types';
import { actionLabel, boardAt, equityAt, seats, streetAt } from './hand';
import { FRAME_H, FRAME_W, coverage, safeFor, zonesOf, type Rect } from './platforms';

export { FRAME_H, FRAME_W };

/** What the renderer reads of the creator profile. */
export type RenderProfile = Pick<CreatorProfile, 'handle' | 'platforms' | 'cta' | 'primary' | 'secondary' | 'endCard' | 'badgeOn'>;

/** What the renderer reads of a draft. */
export type RenderDraft = Pick<ReelDraft, 'read' | 'doc' | 'clipDuration'>;

export interface FrameOptions {
    draft: RenderDraft;
    profile: RenderProfile;
    /** Seconds from the start of the reel; past the clip, the end card (when the doc has one). */
    t: number;
    /** The clip, at (or seeking to) second `t`. Missing or not loaded: a dark gradient. */
    video?: HTMLVideoElement | null;
    /** Canvas pixels per frame pixel: canvas.width / 1080. */
    scale: number;
    /** Draws that platform's zones over the frame (the editor's safe-area switch). Never set it for an export. */
    safeArea?: SafeArea;
    /** The clip's length in seconds; defaults to clipLength(draft, video). */
    duration?: number;
    /**
     * Draw texts and stamps at rest instead of mid-animation: the editor's
     * paused stage, where a hook that pops in at 0:00 should still be there to
     * select. Never set it for an export.
     */
    still?: boolean;
}

/** Where a layer is on the frame, as fractions of it (platforms.ts Rect). */
export interface LayerBox extends Rect {
    id: string;
    kind: ReelLayer['kind'];
}

/** A text layer's size when it has none of its own, in frame pixels. */
export const DEFAULT_TEXT_SIZE = 52;
/** The widest a text pill gets: clear of every platform's button column when centred. */
const TEXT_MAX_W = 736;
const W = FRAME_W;
const H = FRAME_H;

type Ctx = CanvasRenderingContext2D;

// ── Lengths ───────────────────────────────────────────────────────────

/** The clip's length: the draft's, else the video's, else 20 s. */
export function clipLength(draft: Pick<ReelDraft, 'clipDuration'>, video?: HTMLVideoElement | null): number {
    if (draft.clipDuration && draft.clipDuration > 0) return draft.clipDuration;
    if (video && Number.isFinite(video.duration) && video.duration > 0) return video.duration;
    return 20;
}

/** The whole reel: the clip, then the end card when the doc has one. */
export function reelLength(draft: Pick<ReelDraft, 'doc'>, clip: number): number {
    return clip + (draft.doc.endCard ? Math.max(0, draft.doc.endCardSeconds) : 0);
}

// ── Fonts and colours ─────────────────────────────────────────────────

let fontCache: { sans: string; mono: string } | null = null;

function fonts(): { sans: string; mono: string } {
    if (fontCache) return fontCache;
    let sans = '', mono = '';
    if (typeof document !== 'undefined') {
        const cs = getComputedStyle(document.documentElement);
        sans = cs.getPropertyValue('--font-sans').trim();
        mono = cs.getPropertyValue('--font-mono').trim();
    }
    const out = {
        sans: `${sans ? `${sans}, ` : ''}'Schibsted Grotesk', system-ui, sans-serif`,
        mono: `${mono ? `${mono}, ` : ''}'Geist Mono', ui-monospace, monospace`,
    };
    // Cache once the page's fonts are known; before that, try again next frame.
    if (sans) fontCache = out;
    return out;
}

const font = (weight: number, size: number, family: string) => `${weight} ${Math.round(size)}px ${family}`;

function rgb(hex: string): [number, number, number] | null {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return null;
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Dark ink on a light colour, white on a dark one. */
export function onColor(hex: string): string {
    const c = rgb(hex);
    if (!c) return '#FFFFFF';
    const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#11142A' : '#FFFFFF';
}

function alpha(hex: string, a: number): string {
    const c = rgb(hex);
    return c ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})` : hex;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (p: number) => 1 - (1 - clamp01(p)) ** 3;
const easeBack = (p: number) => { const x = clamp01(p), c = 1.7; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };

const PLATE_BG = 'rgba(12, 12, 22, 0.86)';
const GREEN = '#34D27B';
const RED_CARD = '#D9443B';

// ── The frame ─────────────────────────────────────────────────────────

/**
 * Draws the reel at `o.t` and returns the boxes of the layers showing, top
 * last, as fractions of the frame (for hit-testing and the safe-area check).
 * The end card returns no boxes.
 */
export function drawFrame(ctx: Ctx, o: FrameOptions): LayerBox[] {
    const f = fonts();
    const clip = o.duration ?? clipLength(o.draft, o.video);
    let boxes: LayerBox[] = [];
    ctx.save();
    ctx.setTransform(o.scale, 0, 0, o.scale, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (o.t >= clip && o.draft.doc.endCard) {
        paintEndCard(ctx, o.profile, o.t - clip, o.video ?? null, f);
    } else {
        const t = Math.min(o.t, clip - 0.001);
        drawClip(ctx, o.video ?? null);
        boxes = drawLayers(ctx, o.draft, o.profile, t, f, !!o.still);
        if (o.profile.badgeOn && o.profile.handle) drawBadge(ctx, o.profile, badgeTop(o.draft), f);
    }
    if (o.draft.doc.watermark) drawWatermark(ctx, f);
    if (o.safeArea && o.safeArea !== 'off') drawSafeArea(ctx, o.safeArea, boxes, f);
    ctx.restore();
    return boxes;
}

/**
 * The end card alone at `t` seconds into it, for a preview of the creator's
 * card (Brand kit). Over `video`'s current frame when given, else a dark
 * gradient.
 */
export function drawEndCard(ctx: Ctx, o: { profile: RenderProfile; t: number; scale: number; video?: HTMLVideoElement | null }): void {
    ctx.save();
    ctx.setTransform(o.scale, 0, 0, o.scale, 0, 0);
    ctx.clearRect(0, 0, W, H);
    paintEndCard(ctx, o.profile, o.t, o.video ?? null, fonts());
    ctx.restore();
}

/**
 * Every layer's box at rest (no animation), whether or not it shows at a
 * given moment, as fractions of the frame: what the check before export tests
 * against each platform's zones. Measures text on `ctx`, or on a canvas of its
 * own when there is a document.
 */
export function layerBoxes(draft: RenderDraft, ctx?: Ctx | null): LayerBox[] {
    const c = ctx ?? (typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null);
    const f = fonts();
    const out: LayerBox[] = [];
    for (const l of draft.doc.layers) {
        let r: Rect | null = null;
        if (l.kind === 'players' && draft.read) r = playersRect(draft.read, l);
        else if (l.kind === 'runout' && draft.read) r = runoutRect(l);
        else if (l.kind === 'text' && c) { const lay = layoutText(c, l, f); r = { x: lay.cx - lay.w / 2, y: lay.cy - lay.h / 2, w: lay.w, h: lay.h }; }
        else if (l.kind === 'stamp' && c) r = stampLayout(c, l, f).rect;
        else if (l.kind === 'action' && c) r = actionLayout(c, l, draft, f).rect;
        else if (l.kind === 'image') r = imageRect(l);
        if (r) out.push({ id: l.id, kind: l.kind, ...frac(r) });
    }
    return out;
}

const frac = (r: Rect): Rect => ({ x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H });

function drawLayers(ctx: Ctx, draft: RenderDraft, profile: RenderProfile, t: number, f: ReturnType<typeof fonts>, still: boolean): LayerBox[] {
    const out: LayerBox[] = [];
    for (const l of draft.doc.layers) {
        if (t < l.from || t >= l.until) continue;
        let r: Rect | null = null;
        if (l.kind === 'players' && draft.read) r = drawPlayers(ctx, draft.read, l, t, f, draft.doc.players);
        else if (l.kind === 'runout' && draft.read) r = drawRunout(ctx, draft.read, l, t);
        else if (l.kind === 'text') r = drawText(ctx, l, t, profile.primary, f, still);
        else if (l.kind === 'stamp') r = drawStamp(ctx, l, t, profile.secondary, f, still);
        else if (l.kind === 'action') r = drawAction(ctx, l, draft, t, profile.primary, f, still);
        else if (l.kind === 'image') r = drawImage(ctx, l, t, still);
        if (r) out.push({ id: l.id, kind: l.kind, ...frac(r) });
    }
    return out;
}

// ── The clip ──────────────────────────────────────────────────────────

/** The video cover-cropped to 9:16, or the dark gradient frame. */
function drawClip(ctx: Ctx, video: HTMLVideoElement | null, filter?: string) {
    if (video && video.readyState >= 2 && video.videoWidth > 0) {
        const vw = video.videoWidth, vh = video.videoHeight;
        const s = Math.max(W / vw, H / vh);
        const sw = W / s, sh = H / s;
        ctx.save();
        if (filter) ctx.filter = filter;
        ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
        ctx.restore();
        return;
    }
    const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
    g.addColorStop(0, '#222B4D');
    g.addColorStop(0.55, '#121731');
    g.addColorStop(1, '#07090F');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const r = ctx.createRadialGradient(W * 0.62, H * 0.46, 0, W * 0.62, H * 0.46, W * 0.9);
    r.addColorStop(0, 'rgba(93, 59, 231, 0.20)');
    r.addColorStop(1, 'rgba(93, 59, 231, 0)');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, W, H);
}

// ── Cards ─────────────────────────────────────────────────────────────

/** A card face ("K♣", from hand.ts face()) or, when null, an empty slot. */
function drawCard(ctx: Ctx, card: string | null, x: number, y: number, w: number, h: number, f: ReturnType<typeof fonts>, opts: { ring?: string; flip?: number } = {}) {
    const r = w * 0.13;
    ctx.save();
    if (opts.flip != null && opts.flip < 1) {
        ctx.translate(x + w / 2, 0);
        ctx.scale(Math.max(0.02, opts.flip), 1);
        ctx.translate(-(x + w / 2), 0);
    }
    if (!card) {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.fill();
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.stroke();
        ctx.restore();
        return;
    }
    if (opts.ring) {
        ctx.beginPath();
        ctx.roundRect(x - 7, y - 7, w + 14, h + 14, r + 6);
        ctx.lineWidth = 7;
        ctx.strokeStyle = opts.ring;
        ctx.stroke();
    }
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    const suit = card.slice(-1);
    const rank = card.slice(0, -1).replace('T', '10');
    ctx.fillStyle = suit === '♥' || suit === '♦' ? RED_CARD : '#11142A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(800, h * (rank.length > 1 ? 0.34 : 0.38), f.sans);
    ctx.fillText(rank, x + w / 2, y + h * 0.34);
    // U+FE0E keeps ♥ and ♦ from turning into emoji.
    ctx.font = font(400, h * 0.36, f.sans);
    ctx.fillText(`${suit}︎`, x + w / 2, y + h * 0.72);
    ctx.restore();
}

// ── Player plates ─────────────────────────────────────────────────────

// Below Instagram's header (the tallest top bar, 220 px) and its margin.
const PLATE = { x: 138, w: 804, h: 148, gap: 18, top: 250, r: 30, cardW: 84, cardH: 116 };

function plateCount(read: ReadResult): number {
    return 2 + read.others.length;
}

function playersRect(read: ReadResult, l: Pick<ReelLayer, 'x' | 'y'>): Rect {
    const n = plateCount(read);
    const h = n * PLATE.h + (n - 1) * PLATE.gap;
    const top = l.y != null ? l.y * H - h / 2 : PLATE.top;
    return { x: l.x != null ? l.x * W - PLATE.w / 2 : PLATE.x, y: top, w: PLATE.w, h };
}

/** Where the badge goes: under the plates (in their default place). */
function badgeTop(draft: RenderDraft): number {
    const r = draft.read ? playersRect(draft.read, {}) : { y: PLATE.top, h: 2 * PLATE.h + PLATE.gap };
    return r.y + r.h + 26;
}

function drawPlayers(ctx: Ctx, read: ReadResult, l: ReelLayer, t: number, f: ReturnType<typeof fonts>, names?: string[]): Rect {
    const rect = playersRect(read, l);
    const street = streetAt(read, t);
    const two = equityAt(read, street);
    const others = read.equity?.streets.find((s) => s.street === street)?.others ?? [];
    const list = seats(read, names);
    const pct = list.map((_, i) => (i === 0 ? two?.near : i === 1 ? two?.far : others[i - 2]) ?? null);
    const known = pct.filter((p): p is number => p != null);
    const top = known.length ? Math.max(...known) : null;
    const leader = top != null && known.filter((p) => p === top).length === 1 ? pct.indexOf(top) : -1;
    const riverOut = street === 'river';
    const winner = read.equity?.winner;
    const winIdx = !riverOut || !winner || winner === 'split' ? -1 : winner === 'near' ? 0 : winner === 'far' ? 1 : leader;
    const handName = (i: number) => (i === 0 ? read.equity?.nearHand : i === 1 ? read.equity?.farHand : undefined);

    list.forEach((seat, i) => {
        const x = rect.x, y = rect.y + i * (PLATE.h + PLATE.gap);
        ctx.beginPath();
        ctx.roundRect(x, y, PLATE.w, PLATE.h, PLATE.r);
        ctx.fillStyle = PLATE_BG;
        ctx.fill();
        if (winIdx === i) {
            ctx.lineWidth = 5;
            ctx.strokeStyle = GREEN;
            ctx.stroke();
        }
        const cy = y + PLATE.h / 2;
        const cardY = cy - PLATE.cardH / 2;
        seat.cards.slice(0, 2).forEach((c, k) => drawCard(ctx, c, x + 18 + k * (PLATE.cardW + 10), cardY, PLATE.cardW, PLATE.cardH, f));
        const tx = x + 18 + 2 * PLATE.cardW + 10 + 28;
        const sub = riverOut ? handName(i) : undefined;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = font(700, 44, f.sans);
        ctx.fillText(seat.label, tx, sub ? cy - 20 : cy);
        if (sub) {
            ctx.font = font(500, 30, f.mono);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.fillText(sub, tx, cy + 26);
        }
        const p = pct[i];
        if (p != null) {
            ctx.save();
            ctx.textAlign = 'right';
            ctx.font = font(600, 54, f.mono);
            ctx.fillStyle = leader === i ? GREEN : '#FFFFFF';
            if (winIdx >= 0 && winIdx !== i) ctx.globalAlpha = 0.45;
            ctx.fillText(`${Math.round(p)}%`, x + PLATE.w - 30, cy);
            ctx.restore();
        }
    });
    return rect;
}

// ── The runout ────────────────────────────────────────────────────────

const RUNOUT = { cardW: 104, cardH: 146, gap: 14, pad: 24, cy: 0.675, r: 30 };

function runoutRect(l: Pick<ReelLayer, 'x' | 'y'>): Rect {
    const w = 5 * RUNOUT.cardW + 4 * RUNOUT.gap + 2 * RUNOUT.pad;
    const h = RUNOUT.cardH + 2 * RUNOUT.pad;
    const cy = (l.y ?? RUNOUT.cy) * H;
    return { x: (l.x ?? 0.5) * W - w / 2, y: cy - h / 2, w, h };
}

const REVEAL_OF: ('flop' | 'turn' | 'river')[] = ['flop', 'flop', 'flop', 'turn', 'river'];

function drawRunout(ctx: Ctx, read: ReadResult, l: ReelLayer, t: number): Rect {
    const rect = runoutRect(l);
    const street: Street = streetAt(read, t);
    const board = boardAt(read, street);
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, RUNOUT.r);
    ctx.fillStyle = PLATE_BG;
    ctx.fill();
    const f = fonts();
    board.forEach((c, i) => {
        const x = rect.x + RUNOUT.pad + i * (RUNOUT.cardW + RUNOUT.gap);
        const at = read.reveals[REVEAL_OF[i]]?.t;
        // A card turns over as its street is dealt.
        const flip = c && at != null && t >= at ? easeOut((t - at) / 0.28) : 1;
        const ring = i === 4 && street === 'river' && read.equity ? GREEN : undefined;
        drawCard(ctx, c, x, rect.y + RUNOUT.pad, RUNOUT.cardW, RUNOUT.cardH, f, { flip, ring });
    });
    return rect;
}

// ── Text ──────────────────────────────────────────────────────────────

interface TextLayout { lines: string[]; size: number; padX: number; padY: number; lineH: number; w: number; h: number; cx: number; cy: number }

function wrap(ctx: Ctx, text: string, maxW: number): string[] {
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > maxW) {
            lines.push(line);
            line = word;
        } else {
            line = next;
        }
    }
    if (line) lines.push(line);
    if (lines.length > 3) {
        const kept = lines.slice(0, 3);
        kept[2] = `${kept[2].replace(/\s*\S+$/, '')}…`;
        return kept;
    }
    return lines.length ? lines : [''];
}

function layoutText(ctx: Ctx, l: ReelLayer, f: ReturnType<typeof fonts>): TextLayout {
    const size = l.size ?? DEFAULT_TEXT_SIZE;
    const padX = size * 0.5, padY = size * 0.34, lineH = size * 1.2;
    ctx.font = font(700, size, f.sans);
    const lines = wrap(ctx, (l.text ?? '').trim() || ' ', TEXT_MAX_W - 2 * padX);
    const w = Math.min(TEXT_MAX_W, Math.max(...lines.map((s) => ctx.measureText(s).width)) + 2 * padX);
    const h = lines.length * lineH + 2 * padY;
    return { lines, size, padX, padY, lineH, w, h, cx: (l.x ?? 0.5) * W, cy: (l.y ?? 0.42) * H };
}

/** How a layer's animation has it at `t`: opacity, scale, sideways offset and the share of its characters typed. */
const AT_REST = { a: 1, s: 1, dx: 0, typed: 1 };

function motion(l: ReelLayer, t: number, still = false): { a: number; s: number; dx: number; typed: number } {
    if (still) return AT_REST;
    const local = t - l.from, left = l.until - t, span = Math.max(0.01, l.until - l.from);
    const out = clamp01(left / 0.2);
    switch (l.animation) {
        case 'fade': return { a: clamp01(local / 0.4) * clamp01(left / 0.4), s: 1, dx: 0, typed: 1 };
        case 'slide': return { a: clamp01(local / 0.25) * out, s: 1, dx: -(1 - easeOut(local / 0.35)) * 180, typed: 1 };
        case 'type': return { a: out, s: 1, dx: 0, typed: clamp01(local / Math.min(1.2, span * 0.6)) };
        case 'pop': return { a: clamp01(local / 0.1) * out, s: 0.55 + 0.45 * easeBack(local / 0.32), dx: 0, typed: 1 };
        default: return { a: out, s: 1, dx: 0, typed: 1 };
    }
}

function drawText(ctx: Ctx, l: ReelLayer, t: number, primary: string, f: ReturnType<typeof fonts>, still: boolean): Rect {
    const lay = layoutText(ctx, l, f);
    const m = motion(l, t, still);
    const bg = l.color ?? primary;
    const rect = { x: lay.cx - lay.w / 2, y: lay.cy - lay.h / 2, w: lay.w, h: lay.h };
    ctx.save();
    ctx.globalAlpha = m.a;
    ctx.translate(lay.cx + m.dx, lay.cy);
    ctx.scale(m.s, m.s);
    ctx.translate(-lay.cx, -lay.cy);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, Math.min(lay.size * 0.5, rect.h / 2));
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = onColor(bg);
    ctx.font = font(700, lay.size, f.sans);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let chars = Math.floor(lay.lines.join(' ').length * m.typed);
    lay.lines.forEach((line, i) => {
        const shown = line.slice(0, Math.max(0, chars));
        chars -= line.length + 1;
        if (!shown) return;
        // While typing, the line keeps its place: draw from where its full width starts.
        const full = ctx.measureText(line).width;
        ctx.textAlign = shown.length < line.length ? 'left' : 'center';
        const x = shown.length < line.length ? lay.cx - full / 2 : lay.cx;
        ctx.fillText(shown, x, rect.y + lay.padY + lay.lineH * (i + 0.5));
    });
    ctx.restore();
    return rect;
}

// ── Stamp ─────────────────────────────────────────────────────────────

function stampLayout(ctx: Ctx, l: ReelLayer, f: ReturnType<typeof fonts>): { text: string; rect: Rect } {
    const text = (l.text ?? 'WIN').toUpperCase();
    ctx.font = font(900, 92, f.sans);
    const w = ctx.measureText(text).width + 80, h = 140;
    const cy = (l.y ?? 0.56) * H;
    return { text, rect: { x: (l.x ?? 0.5) * W - w / 2, y: cy - h / 2, w, h } };
}

function drawStamp(ctx: Ctx, l: ReelLayer, t: number, secondary: string, f: ReturnType<typeof fonts>, still: boolean): Rect {
    const { text, rect } = stampLayout(ctx, l, f);
    const m = motion({ ...l, animation: l.animation ?? 'pop' }, t, still);
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    ctx.save();
    ctx.globalAlpha = m.a;
    ctx.translate(cx, cy);
    ctx.rotate(-0.12);
    ctx.scale(m.s, m.s);
    ctx.beginPath();
    ctx.roundRect(-rect.w / 2, -rect.h / 2, rect.w, rect.h, 22);
    ctx.fillStyle = 'rgba(12, 12, 22, 0.55)';
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = secondary;
    ctx.stroke();
    ctx.fillStyle = secondary;
    ctx.font = font(900, 92, f.sans);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 6);
    ctx.restore();
    return rect;
}

// ── Action ────────────────────────────────────────────────────────────

/**
 * "You bet 1,600" as a pill. Unmoved, it sits in the row under the plates,
 * right-aligned with them (the creator's badge takes the left of that row);
 * without plates, mid-frame.
 */
function actionLayout(ctx: Ctx, l: ReelLayer, draft: RenderDraft, f: ReturnType<typeof fonts>): { text: string; rect: Rect } {
    const names = draft.read ? seats(draft.read, draft.doc.players).map((s) => s.label) : [];
    const text = actionLabel(l, names);
    ctx.font = font(800, 46, f.sans);
    const w = Math.min(TEXT_MAX_W, ctx.measureText(text).width + 64), h = 84;
    let cx = W / 2, cy = H / 2;
    const plates = draft.read ? draft.doc.layers.find((p) => p.kind === 'players') : undefined;
    if (plates && draft.read) {
        const r = playersRect(draft.read, plates);
        cx = r.x + r.w - w / 2;
        cy = r.y + r.h + 26 + 46;
    }
    if (l.x != null) cx = l.x * W;
    if (l.y != null) cy = l.y * H;
    return { text, rect: { x: cx - w / 2, y: cy - h / 2, w, h } };
}

function drawAction(ctx: Ctx, l: ReelLayer, draft: RenderDraft, t: number, primary: string, f: ReturnType<typeof fonts>, still: boolean): Rect {
    const { text, rect } = actionLayout(ctx, l, draft, f);
    const m = motion({ ...l, animation: l.animation ?? 'pop' }, t, still);
    // Money going in is the brand's colour; a call or check is white; a fold fades back.
    const loud = !l.move || l.move === 'bet' || l.move === 'raise' || l.move === 'all-in';
    const bg = loud ? primary : l.move === 'fold' ? PLATE_BG : '#FFFFFF';
    const ink = loud ? onColor(primary) : l.move === 'fold' ? 'rgba(255, 255, 255, 0.82)' : '#11142A';
    ctx.save();
    ctx.globalAlpha = m.a;
    ctx.translate(rect.x + rect.w / 2 + m.dx, rect.y + rect.h / 2);
    ctx.scale(m.s, m.s);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 5;
    ctx.beginPath();
    ctx.roundRect(-rect.w / 2, -rect.h / 2, rect.w, rect.h, rect.h / 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = ink;
    ctx.font = font(800, 46, f.sans);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 2, rect.w - 40);
    ctx.restore();
    return rect;
}

// ── Images ────────────────────────────────────────────────────────────

const pictures = new Map<string, HTMLImageElement>();
const pictureWaiters = new Set<() => void>();

/** Calls `fn` each time an image layer's picture finishes loading, so a paused frame can be drawn again. */
export function onImageLoad(fn: () => void): () => void {
    pictureWaiters.add(fn);
    return () => { pictureWaiters.delete(fn); };
}

function picture(src: string): HTMLImageElement | null {
    if (typeof Image === 'undefined') return null;
    let img = pictures.get(src);
    if (!img) {
        img = new Image();
        // Our storage answers with CORS headers; without this the picture taints the canvas and the export can't record it.
        img.crossOrigin = 'anonymous';
        img.onload = () => pictureWaiters.forEach((fn) => fn());
        img.src = src;
        pictures.set(src, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Resolves once every picture on the reel has loaded or failed: an export waits for it before its first frame. */
export function loadImages(doc: ReelDoc): Promise<void> {
    const srcs = [...new Set(doc.layers.flatMap((l) => (l.kind === 'image' && l.src ? [l.src] : [])))];
    return Promise.all(srcs.map((src) => {
        picture(src);
        const img = pictures.get(src);
        if (!img || img.complete) return undefined;
        return new Promise<void>((done) => {
            img.addEventListener('load', () => done(), { once: true });
            img.addEventListener('error', () => done(), { once: true });
        });
    })).then(() => undefined);
}

/** Unmoved, a picture sits between the hook and the runout. */
function imageRect(l: ReelLayer): Rect {
    const w = (l.width ?? 0.4) * W, h = w * (l.aspect ?? 1);
    return { x: (l.x ?? 0.5) * W - w / 2, y: (l.y ?? 0.55) * H - h / 2, w, h };
}

function drawImage(ctx: Ctx, l: ReelLayer, t: number, still: boolean): Rect {
    const rect = imageRect(l);
    const img = l.src ? picture(l.src) : null;
    const m = motion({ ...l, animation: l.animation ?? 'fade' }, t, still);
    ctx.save();
    ctx.globalAlpha = m.a;
    ctx.translate(rect.x + rect.w / 2 + m.dx, rect.y + rect.h / 2);
    ctx.scale(m.s, m.s);
    ctx.beginPath();
    ctx.roundRect(-rect.w / 2, -rect.h / 2, rect.w, rect.h, 28);
    if (img) {
        ctx.clip();
        ctx.drawImage(img, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
    } else {
        // Still loading: hold its place.
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
    }
    ctx.restore();
    return rect;
}

// ── Badge and watermark ───────────────────────────────────────────────

function initial(handle: string): string {
    return handle.replace(/^@/, '').trim().charAt(0).toUpperCase() || '♠';
}

function avatar(ctx: Ctx, cx: number, cy: number, d: number, handle: string, fill: string, f: ReturnType<typeof fonts>, ring?: string) {
    ctx.beginPath();
    ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (ring) {
        ctx.lineWidth = Math.max(4, d * 0.035);
        ctx.strokeStyle = ring;
        ctx.beginPath();
        ctx.arc(cx, cy, d / 2 + ctx.lineWidth * 1.4, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.fillStyle = onColor(fill);
    ctx.font = font(800, d * 0.46, f.sans);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initial(handle), cx, cy + d * 0.02);
}

function drawBadge(ctx: Ctx, p: RenderProfile, top: number, f: ReturnType<typeof fonts>) {
    const d = 68, x = 60, padL = 12;
    const handle = `@${p.handle.replace(/^@/, '')}`;
    const line = p.platforms.trim();
    ctx.font = font(700, 34, f.sans);
    const hw = ctx.measureText(handle).width;
    ctx.font = font(600, 24, f.sans);
    const lw = line ? ctx.measureText(line).width : 0;
    const w = padL + d + 16 + Math.max(hw, lw) + 30, h = d + 2 * padL;
    ctx.beginPath();
    ctx.roundRect(x, top, w, h, h / 2);
    ctx.fillStyle = 'rgba(12, 12, 22, 0.62)';
    ctx.fill();
    avatar(ctx, x + padL + d / 2, top + h / 2, d, p.handle, p.primary, f);
    const tx = x + padL + d + 16;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = font(700, 34, f.sans);
    ctx.fillText(handle, tx, line ? top + h / 2 - 14 : top + h / 2);
    if (line) {
        ctx.fillStyle = p.secondary;
        ctx.font = font(600, 24, f.sans);
        ctx.fillText(line, tx, top + h / 2 + 20);
    }
}

function drawWatermark(ctx: Ctx, f: ReturnType<typeof fonts>) {
    ctx.save();
    ctx.font = font(700, 30, f.sans);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fillText('PokerCreator.ai', W - 48, H * 0.845);
    ctx.restore();
}

// ── End card ──────────────────────────────────────────────────────────

/**
 * The creator's end card at `et` seconds in, over the clip's last frame. Every
 * layout shows the same things — avatar, @handle, call to action, the line —
 * inside Instagram's safe area like the phone's (components/hand/end-card.tsx).
 * Spotlight, brand, gradient and neon have their own look; the phone's other
 * layouts fall back to spotlight here.
 */
function paintEndCard(ctx: Ctx, p: RenderProfile, et: number, video: HTMLVideoElement | null, f: ReturnType<typeof fonts>) {
    const layout = p.endCard === 'brand' || p.endCard === 'gradient' || p.endCard === 'neon' || p.endCard === 'black' ? p.endCard : 'spotlight';
    const fadeIn = easeOut(et / 0.35);
    drawClip(ctx, video);
    ctx.save();
    ctx.globalAlpha = fadeIn;
    if (layout === 'spotlight') {
        drawClip(ctx, video, 'blur(28px)');
        ctx.fillStyle = 'rgba(8, 9, 16, 0.5)';
        ctx.fillRect(0, 0, W, H);
    } else if (layout === 'black') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, W, H);
    } else if (layout === 'brand') {
        ctx.fillStyle = p.primary;
        ctx.fillRect(0, 0, W, H);
    } else if (layout === 'gradient') {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, p.primary);
        g.addColorStop(1, p.secondary);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    } else {
        ctx.fillStyle = '#05060A';
        ctx.fillRect(0, 0, W, H);
        const glow = ctx.createRadialGradient(W / 2, H * 0.36, 0, W / 2, H * 0.36, W * 0.7);
        glow.addColorStop(0, alpha(p.primary, 0.28));
        glow.addColorStop(1, alpha(p.primary, 0));
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();

    const on = onColor(p.primary);
    const look = {
        spotlight: { avatarFill: p.primary, ring: '#FFFFFF', handle: '#FFFFFF', ctaBg: p.primary, ctaInk: onColor(p.primary), line: p.secondary, outline: false, glow: false },
        black: { avatarFill: p.primary, ring: '#FFFFFF', handle: '#FFFFFF', ctaBg: p.primary, ctaInk: onColor(p.primary), line: p.secondary, outline: false, glow: false },
        brand: { avatarFill: p.secondary, ring: on, handle: on, ctaBg: p.secondary, ctaInk: onColor(p.secondary), line: alpha(on, 0.85), outline: false, glow: false },
        gradient: { avatarFill: '#FFFFFF', ring: '#FFFFFF', handle: '#FFFFFF', ctaBg: '#FFFFFF', ctaInk: p.primary, line: '#FFFFFF', outline: false, glow: false },
        neon: { avatarFill: '#0E0F18', ring: p.primary, handle: p.primary, ctaBg: 'transparent', ctaInk: p.secondary, line: 'rgba(255, 255, 255, 0.75)', outline: true, glow: true },
    }[layout];

    // Each element comes in after the one before it.
    const step = (delay: number) => { const k = easeOut((et - delay) / 0.4); return { a: k, dy: (1 - k) * 40 }; };
    const handle = p.handle ? `@${p.handle.replace(/^@/, '')}` : '';
    let y = H * 0.27;
    const d = 320;

    const av = step(0.05);
    ctx.save();
    ctx.globalAlpha = av.a;
    if (look.glow) { ctx.shadowColor = p.primary; ctx.shadowBlur = 40; }
    const s = 0.8 + 0.2 * easeBack((et - 0.05) / 0.45);
    ctx.translate(W / 2, y + d / 2);
    ctx.scale(s, s);
    avatar(ctx, 0, 0, d, p.handle, look.avatarFill, f, look.ring);
    ctx.restore();
    y += d + 104;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (handle) {
        const hs = step(0.18);
        ctx.save();
        ctx.globalAlpha = hs.a;
        let size = 96;
        ctx.font = font(800, size, f.sans);
        while (size > 48 && ctx.measureText(handle).width > W * 0.8) { size -= 4; ctx.font = font(800, size, f.sans); }
        ctx.fillStyle = look.handle;
        if (look.glow) { ctx.shadowColor = p.primary; ctx.shadowBlur = 36; }
        else if (layout === 'gradient') { ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'; ctx.shadowBlur = 16; }
        ctx.fillText(handle, W / 2, y + hs.dy);
        if (look.glow) ctx.fillText(handle, W / 2, y + hs.dy);
        ctx.restore();
        y += 110;
    }

    const cta = p.cta.trim().toUpperCase();
    if (cta) {
        const cs = step(0.32);
        ctx.save();
        ctx.globalAlpha = cs.a;
        ctx.font = font(700, 46, f.sans);
        const tw = Math.min(W * 0.78, ctx.measureText(cta).width);
        const bw = tw + 84, bh = 104;
        const bx = W / 2 - bw / 2, by = y + cs.dy;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 26);
        if (look.outline) {
            ctx.lineWidth = 6;
            ctx.strokeStyle = p.secondary;
            ctx.shadowColor = p.secondary;
            ctx.shadowBlur = 30;
            ctx.stroke();
        } else {
            ctx.fillStyle = look.ctaBg;
            ctx.fill();
        }
        ctx.fillStyle = look.ctaInk;
        if (look.glow) { ctx.shadowColor = p.secondary; ctx.shadowBlur = 24; }
        else ctx.shadowColor = 'transparent';
        ctx.fillText(cta, W / 2, by + bh / 2 + 2, W * 0.78);
        ctx.restore();
        y += bh + 56;
    }

    const line = p.platforms.trim().toUpperCase();
    if (line) {
        const ls = step(0.44);
        ctx.save();
        ctx.globalAlpha = ls.a;
        ctx.font = font(700, 40, f.sans);
        ctx.fillStyle = look.line;
        if (layout === 'gradient') { ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'; ctx.shadowBlur = 12; }
        ctx.fillText(line, W / 2, y + ls.dy, W * 0.8);
        ctx.restore();
    }
}

// ── Safe area (editor only) ───────────────────────────────────────────

function drawSafeArea(ctx: Ctx, id: Exclude<SafeArea, 'off'>, boxes: LayerBox[], f: ReturnType<typeof fonts>) {
    const p = zonesOf(id);
    const safe = safeFor([id]);
    ctx.save();
    // A ghost of the platform's own UI, so the zones read as what they are.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    for (const z of p.zones) {
        if (z.id === 'buttons') {
            const cx = (z.x + z.w / 2) * W;
            for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(cx, z.y * H + 90 + i * 170, 40, 0, Math.PI * 2); ctx.fill(); }
        }
        if (z.id === 'caption') {
            ctx.beginPath(); ctx.roundRect(54, z.y * H + 120, 520, 26, 13); ctx.fill();
            ctx.beginPath(); ctx.roundRect(54, z.y * H + 170, 380, 26, 13); ctx.fill();
        }
    }
    // Zones a layer runs into, in red.
    const hit = new Set(boxes.flatMap((b) => coverage(b, [id]).map((h) => h.zone.id)));
    for (const z of p.zones) {
        if (!hit.has(z.id)) continue;
        const r = { x: z.x * W, y: z.y * H, w: z.w * W, h: z.h * H };
        ctx.fillStyle = 'rgba(229, 72, 77, 0.18)';
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.setLineDash([14, 10]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(229, 72, 77, 0.9)';
        ctx.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
        ctx.setLineDash([]);
        const label = `${p.short} ${z.label}`;
        ctx.font = font(700, 28, f.sans);
        const lw = ctx.measureText(label).width + 28;
        const lx = Math.min(r.x + 30, W - lw - 20), ly = r.y + 20;
        ctx.beginPath();
        ctx.roundRect(lx, ly, lw, 46, 10);
        ctx.fillStyle = '#E5484D';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, lx + 14, ly + 24);
    }
    // What's left clear, dashed, with its name.
    ctx.setLineDash([12, 10]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.strokeRect(safe.left * W, safe.top * H, (safe.right - safe.left) * W, (safe.bottom - safe.top) * H);
    ctx.setLineDash([]);
    ctx.font = font(500, 24, f.mono);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${p.short.toUpperCase()} SAFE AREA`, safe.left * W + 6, safe.top * H - 10);
    ctx.restore();
}
