// GENERATED from apps/web/src/lib/reel/render.ts by apps/backend/scripts/sync-renderer.mjs.
// Edit the web file and run `npm run sync:renderer`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/render.ts
//
// The one renderer for hand reels on the web. drawFrame() draws the reel as it
// is at second `t` onto a 2D canvas of any size: the clip, the player plates,
// the runout, the texts, stamps, actions and pictures, the creator's badge and
// the watermark, and after the clip the end card, drawn from the creator's
// design (lib/reel/end-card.ts). Every layer can be moved
// (ReelLayer x and y); unmoved, each kind keeps its default place. The editor's stage, its fullscreen Preview and the export
// all call it with the same draft, so what you see is what you export; Brand
// kit calls drawEndCard() for its preview and the end card editor
// drawCardFrame(), which also says where each of the card's parts is.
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
// Drawing only: no React. Pictures (image layers, the creator's avatar, the end
// card's art) load from their URL the first time they're drawn (a placeholder
// holds their place until then; onImageLoad says when to draw again, and an
// export awaits loadImages()). Everything that moves is worked out from `t`
// alone, the end card's effects too, so a scrub and the export agree; an
// animated end card background is a looping clip kept in step with `t`
// (bgClip). The backend renders exports with this same file in Node
// (apps/backend lib/reel-render, a synced copy): it hands over pictures and
// background-clip frames it loaded itself (providePicture, provideClipSource).
// It reads the page's font variables
// (--font-sans, --font-mono, set by next/font in app/layout.tsx) when there is
// a document; an export should await document.fonts.ready before its first
// frame. Without a video (demo mode, a clip not loaded yet) the clip is a dark
// gradient.

import type { CreatorProfile, EndCardLayout } from './web-types';
import type { ReadResult, ReelDoc, ReelDraft, ReelLayer, SafeArea, Street } from './types';
import { BLURRED, PX, animState, bgMotion, designFor, normalizeDesign, overlayOf, type BgFx, type CardBg, type CardElement, type CardExtra, type CardPlace, type EndCardDesign } from './end-card';
import { actionLabel, boardAt, equityAt, seats, streetAt } from './hand';
import { FRAME_H, FRAME_W, coverage, safeFor, zonesOf, type Rect } from './platforms';

export { FRAME_H, FRAME_W };

/** What the renderer reads of the creator profile. The end card's design, avatar and style kit are optional: a card without them draws as it always has. */
export type RenderProfile = Pick<CreatorProfile, 'handle' | 'platforms' | 'cta' | 'primary' | 'secondary' | 'endCard' | 'badgeOn'>
    & Partial<Pick<CreatorProfile, 'avatarUrl' | 'endCardDesign'>>
    & { /** The style kit the end card is drawn in, when its design names one: piece name → public PNG URL ("endcard", "mascot", …). */ kit?: { id: string; pieces: Record<string, string> } | null };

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

/**
 * The whole reel: the clip, then the end card when the doc has one — as long
 * as its design says once there is one (the reel's own or the brand's), else
 * the doc's endCardSeconds, so reels from before the end card editor keep
 * their length.
 */
export function reelLength(draft: Pick<ReelDraft, 'doc'>, clip: number, profile: Pick<RenderProfile, 'endCardDesign'> | null): number {
    if (!draft.doc.endCard) return clip;
    const design = draft.doc.endCardDesign ?? profile?.endCardDesign;
    return clip + (design ? normalizeDesign(design).duration : Math.max(0, draft.doc.endCardSeconds));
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
    // The faces have no card suits (♠♥♦♣): a browser fills them in from the system,
    // the backend's render has no system fonts, so it falls back to Noto Sans Symbols 2.
    const out = {
        sans: `${sans ? `${sans}, ` : ''}'Schibsted Grotesk', 'Noto Sans Symbols 2', system-ui, sans-serif`,
        mono: `${mono ? `${mono}, ` : ''}'Geist Mono', 'Noto Sans Symbols 2', ui-monospace, monospace`,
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
        paintEndCard(ctx, o.profile, cardDesign(o.draft.doc, o.profile), o.t - clip, o.video ?? null, f);
    } else {
        const t = Math.min(o.t, clip - 0.001);
        // An animated card background starts loading a little early, so the card opens on it.
        if (o.draft.doc.endCard && clip - o.t < 3) {
            const v = cardDesign(o.draft.doc, o.profile).bg.video;
            if (v) clipOn(ctx, v.uri);
        }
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
 * card (Brand kit), drawn from the profile's design. Over `video`'s current
 * frame when given, else a dark gradient.
 */
export function drawEndCard(ctx: Ctx, o: { profile: RenderProfile; t: number; scale: number; video?: HTMLVideoElement | null }): void {
    ctx.save();
    ctx.setTransform(o.scale, 0, 0, o.scale, 0, 0);
    ctx.clearRect(0, 0, W, H);
    paintEndCard(ctx, o.profile, cardDesign({}, o.profile), o.t, o.video ?? null, fonts());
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

function wrap(ctx: Ctx, text: string, maxW: number, max = 3): string[] {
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
    if (lines.length > max) {
        const kept = lines.slice(0, max);
        kept[max - 1] = `${kept[max - 1].replace(/\s*\S+$/, '')}…`;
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

/** A picture already loaded elsewhere, by its URL: the backend's render has no page to load one in, so it fetches each first (picturesFor). */
export function providePicture(src: string, img: HTMLImageElement): void {
    pictures.set(src, img);
}

function picture(src: string): HTMLImageElement | null {
    let img = pictures.get(src);
    if (!img) {
        // Without a page (the backend's render) only pictures handed over with providePicture show.
        if (typeof Image === 'undefined') return null;
        img = new Image();
        // Our storage answers with CORS headers; without this the picture taints the canvas and the export can't record it.
        img.crossOrigin = 'anonymous';
        img.onload = () => pictureWaiters.forEach((fn) => fn());
        img.src = src;
        pictures.set(src, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
}

// ── The end card's background, brought to life ──

interface BgClip { v: HTMLVideoElement; t: number | undefined; movedAt: number; idle?: ReturnType<typeof setTimeout> }
/** Each canvas plays its own copy, so the stage, a preview and an export never fight over one player. */
const bgClips = new WeakMap<object, Map<string, BgClip>>();
/** Frames of the clip at card second `t`, from elsewhere: the backend's render decodes the clip itself. */
type ClipSource = (uri: string, t: number) => HTMLVideoElement | null;
let clipSource: ClipSource | null = null;

/** Where the card's animated background comes from when there's no page to play it in (the backend's render). */
export function provideClipSource(fn: ClipSource | null): void {
    clipSource = fn;
}

/** The canvas's player for a clip in our storage, made (and loading) the first time it's asked for. */
function clipOn(ctx: Ctx, uri: string): BgClip | null {
    if (typeof document === 'undefined' || !uri.startsWith('https://')) return null;
    let mine = bgClips.get(ctx.canvas);
    if (!mine) bgClips.set(ctx.canvas, (mine = new Map()));
    let c = mine.get(uri);
    if (!c) {
        const v = document.createElement('video');
        // As for pictures: without it the clip taints the canvas and the export can't record it.
        v.crossOrigin = 'anonymous';
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
        v.preload = 'auto';
        const wake = () => pictureWaiters.forEach((fn) => fn());
        v.addEventListener('loadeddata', wake);
        v.addEventListener('seeked', wake);
        v.src = uri;
        mine.set(uri, (c = { v, t: undefined, movedAt: -Infinity }));
    }
    return c;
}

/**
 * The card's animated background (`bg.video`, made from its art by the
 * backend's /api/hand/animate) at `t` seconds into the card, looping. It plays
 * while `t` moves (playing, exporting) and holds on `t`'s frame while it
 * doesn't (paused, scrubbing), and stops by itself once nothing draws it. Null
 * until its first frame is in, and without a time (a layout thumbnail): the
 * still art shows instead, which is where the clip starts.
 */
function bgClip(ctx: Ctx, uri: string, t: number | undefined): HTMLVideoElement | null {
    if (t === undefined) return null;
    if (clipSource) return clipSource(uri, t);
    const c = clipOn(ctx, uri);
    if (!c) return null;
    const { v } = c;
    const now = performance.now();
    if (t !== c.t) { c.movedAt = c.t === undefined ? -Infinity : now; c.t = t; }
    clearTimeout(c.idle);
    c.idle = setTimeout(() => v.pause(), 250);
    if (v.readyState < 2 || !(v.duration > 0)) return null;
    const want = ((t % v.duration) + v.duration) % v.duration;
    const off = Math.abs(v.currentTime - want);
    const drift = Math.min(off, v.duration - off);
    if (now - c.movedAt < 150) {
        if (v.paused) void v.play().catch(() => {});
        if (drift > 0.3 && !v.seeking) v.currentTime = want;
    } else {
        if (!v.paused) v.pause();
        if (drift > 0.04 && !v.seeking) v.currentTime = want;
    }
    return v;
}

/** Every picture the reel can show — and, given the profile, its end card — by URL. */
export function picturesFor(doc: ReelDoc, profile?: RenderProfile): string[] {
    const card = profile && doc.endCard ? cardPictures(profile, cardDesign(doc, profile)) : [];
    return [...new Set([...doc.layers.flatMap((l) => (l.kind === 'image' && l.src ? [l.src] : [])), ...card])];
}

/**
 * Resolves once every picture on the reel — and, given the profile, on its end
 * card — has loaded or failed: an export waits for it before its first frame.
 */
export function loadImages(doc: ReelDoc, profile?: RenderProfile): Promise<void> {
    return Promise.all(picturesFor(doc, profile).map((src) => {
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

/** Where one of the end card's parts or extras is on the frame, as fractions of it: `id` is a CardElement or "extra:<id>". */
export interface CardBox extends Rect { id: string }

export interface CardFrameOptions {
    profile: RenderProfile;
    design: EndCardDesign;
    /** Seconds into the end card; undefined draws every part at rest (the editor's paused stage). */
    t: number | undefined;
    /** The clip, at its last frame, for the layouts that show it behind the card. */
    video?: HTMLVideoElement | null;
    /** Canvas pixels per frame pixel: canvas.width / 1080. */
    scale: number;
    /** That platform's zones over the card (the end card editor's safe-area switch). */
    safeArea?: SafeArea;
}

/**
 * The end card alone, as the end card editor draws it: the background, the
 * layout's parts as the design animates and places them, its extras. Returns
 * the box of every part and extra showing, at its place and at rest, top last,
 * for picking and outlining; a deleted part has none.
 */
export function drawCardFrame(ctx: Ctx, o: CardFrameOptions): CardBox[] {
    const f = fonts();
    ctx.save();
    ctx.setTransform(o.scale, 0, 0, o.scale, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const boxes = paintEndCard(ctx, o.profile, o.design, o.t, o.video ?? null, f);
    if (o.safeArea && o.safeArea !== 'off') drawSafeArea(ctx, o.safeArea, boxes, f);
    ctx.restore();
    return boxes;
}

/** The design a reel's end card is drawn from: the reel's own copy, else the brand's, else what every card did before the editor. */
export function cardDesign(doc: Pick<ReelDoc, 'endCardDesign'>, profile: Pick<RenderProfile, 'endCardDesign'>): EndCardDesign {
    return designFor({ endCardDesign: profile.endCardDesign ?? null }, doc.endCardDesign);
}

/** The drawn background behind the card: the design's own art, else its style kit's end card art when that kit is the profile's. */
function artOf(p: RenderProfile, d: EndCardDesign): string | null {
    if (d.art) return d.art;
    return d.kitId && p.kit?.id === d.kitId ? p.kit.pieces.endcard ?? null : null;
}

/** An extra's picture: its style kit piece when that kit is the profile's, else its upload. */
function extraSrc(p: RenderProfile, x: CardExtra): string | null {
    const piece = x.kitPiece && p.kit?.id === x.kitPiece.kitId ? p.kit.pieces[x.kitPiece.piece] : undefined;
    return piece ?? x.uri ?? null;
}

/** Every picture the card can show, for an export to load before its first frame. */
function cardPictures(p: RenderProfile, d: EndCardDesign): string[] {
    const srcs = [p.avatarUrl, artOf(p, d), ...d.extras.map((x) => (x.kind === 'image' ? extraSrc(p, x) : null))];
    return srcs.filter((s): s is string => !!s);
}

/** What the card's painters share: the canvas, the creator, the fonts, and canvas pixels per frame pixel (shadows and blur don't scale with the transform). */
interface Pen { ctx: Ctx; p: RenderProfile; f: ReturnType<typeof fonts>; k: number }

/** One of the card's own parts where its layout puts it, at rest, in frame pixels; `paint` draws it there with `chars` of its text typed (null: all of it). */
interface Part { id: CardElement; rect: Rect; length: number; paint: (chars: number | null) => void }

/** A layout laid out: its parts, top last, and what it draws behind them that never moves (Card's card, Lower's bar, Split's panel, Poster's rule). */
interface Laid { parts: Part[]; panel?: () => void }

/** A text's shadow or glow, in frame pixels; neon draws its text twice for a stronger glow. */
interface Glow { color: string; blur: number; dy?: number; twice?: boolean }

/** The button: filled, or (neon) outlined, its text in `ink`. */
interface Button { bg?: string; outline?: string; ink: string; radius: number; glow?: Glow }

const NO_PLACE: CardPlace = { dx: 0, dy: 0, scale: 1 };
const TAU = Math.PI * 2;
/** Instagram's story ring, bottom left to top right: the avatar's ring where the layout gives none. */
const STORY_RING = ['#F9CE34', '#EE2A7B', '#6228D7'];
// The phone's text shadows (end-card.tsx s.shadow, glow(), s.extra).
const SHADOW: Glow = { color: 'rgba(0, 0, 0, 0.45)', blur: 6 * PX, dy: PX };
const EXTRA_SHADOW: Glow = { color: 'rgba(0, 0, 0, 0.5)', blur: 6 * PX, dy: PX };
const glowOf = (color: string): Glow => ({ color, blur: 14 * PX, twice: true });

/**
 * The creator's end card `t` seconds in (undefined: at rest) over the clip's
 * last frame, as the phone draws it (components/hand/end-card.tsx and
 * end-card-bg.tsx) at 3×: the backdrop — the drawn art or the style kit's,
 * else the frame, blurred where the layout wants it — under the design's
 * camera move; the layout's own layer; its parts as they animate and are
 * placed; the effects; the extras. Every layout keeps the avatar, @handle and
 * button inside Instagram's safe area. Returns each part's and extra's box,
 * top last.
 */
function paintEndCard(ctx: Ctx, p: RenderProfile, d: EndCardDesign, t: number | undefined, video: HTMLVideoElement | null, f: ReturnType<typeof fonts>): CardBox[] {
    const layout: EndCardLayout = LAYOUTS[p.endCard] ? p.endCard : 'spotlight';
    const m = ctx.getTransform();
    const pen: Pen = { ctx, p, f, k: Math.hypot(m.a, m.b) || 1 };
    const artSrc = artOf(p, d);
    const art = artSrc ? picture(artSrc) : null;
    // Brought to life: the clip made from this art plays in its place once it's in.
    const live = art && d.bg.video && (!d.bg.video.from || d.bg.video.from === artSrc) ? bgClip(ctx, d.bg.video.uri, t) : null;
    // The card comes in over the clip's last frame; its parts then as the design has them.
    const enter = t === undefined ? 1 : easeOut(t / 0.35);
    const boxes: CardBox[] = [];
    ctx.save();
    drawClip(ctx, video);
    ctx.globalAlpha = enter;
    drawBackdrop(pen, layout, d, t ?? 0, live ?? art, video);
    drawLayer(pen, layout, overlayOf(layout, d) ?? 0, !!art);
    const laid = LAYOUTS[layout](pen);
    laid.panel?.();
    ctx.globalAlpha = 1;

    for (const part of laid.parts) {
        // A deleted part keeps its room, so the rest stay put; it just isn't drawn.
        if (d.hidden.includes(part.id)) continue;
        const st = animState(d.anims[part.id], t, d.duration, part.length);
        const pl = d.places[part.id] ?? NO_PLACE;
        const r = part.rect, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        const s = st.scale * pl.scale;
        if (st.opacity > 0 && s > 0) {
            ctx.save();
            ctx.globalAlpha = st.opacity;
            ctx.translate(cx + (pl.dx + st.translateX) * PX, cy + (pl.dy + st.translateY) * PX);
            ctx.scale(s, s);
            ctx.rotate((st.rotate * Math.PI) / 180);
            ctx.translate(-cx, -cy);
            part.paint(st.chars);
            ctx.restore();
        }
        const w = r.w * pl.scale, h = r.h * pl.scale;
        boxes.push({ id: part.id, ...frac({ x: cx + pl.dx * PX - w / 2, y: cy + pl.dy * PX - h / 2, w, h }) });
    }

    ctx.globalAlpha = enter;
    drawAmbient(pen, d.bg, t ?? 0);
    ctx.globalAlpha = 1;
    for (const x of d.extras) boxes.push(paintExtra(pen, x, d, t));
    ctx.restore();
    return boxes;
}

/** A picture, or a clip's current frame, cover-cropped into a box (contentFit "cover"). */
function drawCover(ctx: Ctx, img: HTMLImageElement | HTMLVideoElement, x: number, y: number, w: number, h: number) {
    const [iw, ih] = 'videoWidth' in img ? [img.videoWidth, img.videoHeight] : [img.naturalWidth, img.naturalHeight];
    const s = Math.max(w / iw, h / ih);
    const sw = w / s, sh = h / s;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
}

/** A picture fitted whole inside a box (contentFit "contain"). */
function drawContain(ctx: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
    const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

/** What's behind the card: the art, else the clip's last frame (blurred for the layouts that blur it), under the design's camera move. */
function drawBackdrop(pen: Pen, layout: EndCardLayout, d: EndCardDesign, t: number, art: HTMLImageElement | HTMLVideoElement | null, video: HTMLVideoElement | null) {
    const m = bgMotion(d.bg, t, d.duration);
    const blur = !art && BLURRED.includes(layout);
    // The sharp frame is already there.
    if (!art && !blur && m.scale === 1 && !m.x && !m.y) return;
    const { ctx } = pen;
    // Grown enough that a pan or a shake never shows an edge.
    const s = Math.max(m.scale, 1 + (2 * Math.abs(m.x) * PX) / W, 1 + (2 * Math.abs(m.y) * PX) / H);
    ctx.save();
    ctx.translate(W / 2 + m.x * PX, H / 2 + m.y * PX);
    ctx.scale(s, s);
    ctx.translate(-W / 2, -H / 2);
    if (art) drawCover(ctx, art, 0, 0, W, H);
    else drawClip(ctx, video, blur ? `blur(${Math.round(28 * pen.k)}px)` : undefined);
    ctx.restore();
}

/**
 * The layout's own layer: the shade over the frame or the art, or a filled
 * layout's colour — all of it over the frame, the overlay's share of it over
 * art. Lower and Split cover nothing.
 */
function drawLayer(pen: Pen, layout: EndCardLayout, dim: number, art: boolean) {
    const { ctx, p } = pen;
    let fill: string | CanvasGradient;
    let share = art ? dim : 1;
    switch (layout) {
        case 'spotlight': case 'card': case 'poster': fill = '#080910'; share = dim; break;
        case 'black': fill = '#000000'; break;
        case 'brand': fill = p.primary; break;
        case 'gradient': {
            const g = ctx.createLinearGradient(0, 0, W, H);
            g.addColorStop(0, p.primary);
            g.addColorStop(1, p.secondary);
            fill = g;
            break;
        }
        case 'neon': fill = '#05060A'; break;
        default: return;
    }
    if (share <= 0) return;
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * share;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a;
}

// ── End card: text and parts ──

/** A text set in lines: the full text, its font and letter spacing, the lines, their height, the widest line and the width it was set in. */
interface Block { text: string; font: string; spacing: number; lines: string[]; sep: number; lineH: number; w: number; h: number; maxW: number }

/** Letter spacing in frame pixels where the browser draws it; elsewhere the text simply sets a touch tighter or looser. */
function track(ctx: Ctx, px: number) {
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

/** A word too long for one line (a handle) broken wherever the line is full. */
function breakChars(ctx: Ctx, text: string, maxW: number): string[] {
    if (ctx.measureText(text).width <= maxW) return [text];
    const lines: string[] = [];
    let line = '';
    for (const ch of text) {
        if (line && ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ch; } else line += ch;
    }
    if (line) lines.push(line);
    return lines;
}

/**
 * `text` set at `size` frame pixels in at most `lines` lines of `maxW`, broken
 * between words (or anywhere, `chars`: a handle). `fit` shrinks it until it
 * fits, like the phone's adjustsFontSizeToFit; otherwise what doesn't fit is
 * cut with an ellipsis. Its lines keep the height of the size asked for.
 */
function block(ctx: Ctx, f: ReturnType<typeof fonts>, text: string, o: { size: number; weight: number; spacing?: number; maxW: number; lines?: number; fit?: boolean; chars?: boolean; lineH?: number }): Block {
    const max = o.lines ?? 1, spacing = o.spacing ?? 0;
    track(ctx, spacing);
    let size = o.size, lines: string[];
    for (;;) {
        ctx.font = font(o.weight, size, f.sans);
        lines = o.chars ? breakChars(ctx, text, o.maxW) : wrap(ctx, text, o.maxW, Infinity);
        const fits = lines.length <= max && lines.every((l) => ctx.measureText(l).width <= o.maxW);
        if (fits || !o.fit || size <= o.size * 0.4) break;
        size *= 0.94;
    }
    if (lines.length > max) {
        lines = lines.slice(0, max);
        const last = lines[max - 1];
        lines[max - 1] = `${o.chars ? last.slice(0, -1) : last.replace(/\s*\S+$/, '') || last}…`;
    }
    const w = Math.min(o.maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)));
    const lineH = o.size * (o.lineH ?? 1.2);
    return { text, font: ctx.font, spacing, lines, sep: o.chars ? 0 : 1, lineH, w, h: lines.length * lineH, maxW: o.maxW };
}

/** Draws a block from `top`, centred on `x` or starting at it. A line still typing keeps its place, drawn from where its full width starts. */
function paintBlock(pen: Pen, b: Block, x: number, top: number, align: 'center' | 'left', color: string, chars: number | null, glow?: Glow) {
    const { ctx, k } = pen;
    ctx.font = b.font;
    track(ctx, b.spacing);
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    if (glow) {
        ctx.shadowColor = glow.color;
        ctx.shadowBlur = glow.blur * k;
        ctx.shadowOffsetY = (glow.dy ?? 0) * k;
    }
    let left = chars ?? Infinity;
    b.lines.forEach((line, i) => {
        const shown = line.slice(0, Math.max(0, left));
        left -= line.length + b.sep;
        if (!shown) return;
        const typing = shown.length < line.length;
        ctx.textAlign = align === 'center' && !typing ? 'center' : 'left';
        const lx = align === 'center' && typing ? x - Math.min(b.maxW, ctx.measureText(line).width) / 2 : x;
        const y = top + b.lineH * (i + 0.5);
        ctx.fillText(shown, lx, y, b.maxW);
        if (glow?.twice) ctx.fillText(shown, lx, y, b.maxW);
    });
}

function textPart(pen: Pen, id: CardElement, b: Block, x: number, top: number, align: 'center' | 'left', color: string, glow?: Glow): Part {
    return {
        id, length: b.text.length,
        rect: { x: align === 'center' ? x - b.w / 2 : x, y: top, w: b.w, h: b.h },
        paint: (chars) => paintBlock(pen, b, x, top, align, color, chars, glow),
    };
}

function buttonPart(pen: Pen, b: Block, rect: Rect, look: Button): Part {
    return {
        id: 'cta', rect, length: b.text.length,
        paint: (chars) => {
            const { ctx } = pen;
            ctx.beginPath();
            if (look.outline) {
                const lw = 2 * PX;
                ctx.roundRect(rect.x + lw / 2, rect.y + lw / 2, rect.w - lw, rect.h - lw, look.radius);
                ctx.lineWidth = lw;
                ctx.strokeStyle = look.outline;
                ctx.stroke();
            } else {
                ctx.roundRect(rect.x, rect.y, rect.w, rect.h, look.radius);
                ctx.fillStyle = look.bg ?? '#FFFFFF';
                ctx.fill();
            }
            paintBlock(pen, b, rect.x + rect.w / 2, rect.y + (rect.h - b.h) / 2, 'center', look.ink, chars, look.glow);
        },
    };
}

function facePart(pen: Pen, cx: number, cy: number, size: number, ring: string | null, fill: string): Part {
    return { id: 'avatar', length: 0, rect: { x: cx - size / 2, y: cy - size / 2, w: size, h: size }, paint: () => drawFace(pen, cx, cy, size, ring, fill) };
}

/**
 * The phone's Avatar (components/hand/reel-overlay.tsx): a ring in the
 * layout's colour (else Instagram's story gradient), a dark gap, and the photo
 * in it — or, without one or until it has loaded, the initial on `fill`.
 */
function drawFace(pen: Pen, cx: number, cy: number, size: number, ring: string | null, fill: string) {
    const { ctx, p, f } = pen;
    const width = Math.max(2.5 * PX, size * 0.055), gap = Math.max(2 * PX, size * 0.045);
    const inner = size - 2 * (width + gap);
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, TAU);
    if (ring) {
        ctx.fillStyle = ring;
    } else {
        const g = ctx.createLinearGradient(cx - size / 2, cy + size / 2, cx + size / 2, cy - size / 2);
        STORY_RING.forEach((c, i) => g.addColorStop(i / (STORY_RING.length - 1), c));
        ctx.fillStyle = g;
    }
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2 - width, 0, TAU);
    ctx.fillStyle = '#0A0A0A';
    ctx.fill();
    const img = p.avatarUrl ? picture(p.avatarUrl) : null;
    if (!img) { avatar(ctx, cx, cy, inner, p.handle, fill, f); return; }
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, inner / 2, 0, TAU);
    ctx.clip();
    drawCover(ctx, img, cx - inner / 2, cy - inner / 2, inner, inner);
    ctx.restore();
}

/** "@felix", or nothing without a handle (its room stays). */
function handleOf(p: RenderProfile): string {
    const h = p.handle.replace(/^@/, '').trim();
    return h ? `@${h}` : '';
}

// ── End card: layouts ──
// Each is the phone's (end-card.tsx), its 360×640 canvas pixels times PX.

/** The column the centred layouts share (the phone's Centred): avatar, @handle, button, line, from `top` down. */
function column(pen: Pen, o: { top: number; face: number; gap: number; handle: number; ring: string | null; fill: string; ink: string; button: Omit<Button, 'radius'>; line: string; shadow?: Glow; glow?: Glow }): Laid {
    const { ctx, p, f } = pen;
    const cx = W / 2, maxW = W - 60 * PX;
    const parts: Part[] = [facePart(pen, cx, o.top + o.face / 2, o.face, o.ring, o.fill)];
    let y = o.top + o.face + o.gap + 6 * PX;
    const handle = handleOf(p);
    const hb = block(ctx, f, handle || '@', { size: o.handle * PX, weight: 800, spacing: -0.6 * PX, maxW, fit: true });
    if (handle) parts.push(textPart(pen, 'handle', hb, cx, y, 'center', o.ink, o.glow ?? o.shadow));
    y += hb.h + o.gap;
    const cta = p.cta.trim().toUpperCase();
    if (cta) {
        const b = block(ctx, f, cta, { size: 17 * PX, weight: 700, spacing: 0.3 * PX, maxW: maxW - 28 * PX, lines: 2 });
        const w = b.w + 28 * PX, h = b.h + 14 * PX;
        parts.push(buttonPart(pen, b, { x: cx - w / 2, y, w, h }, { ...o.button, radius: 8 * PX }));
        y += h + o.gap;
    }
    const line = p.platforms.trim().toUpperCase();
    if (line) {
        const b = block(ctx, f, line, { size: 14 * PX, weight: 700, spacing: 0.4 * PX, maxW, lines: 2 });
        parts.push(textPart(pen, 'line', b, cx, y + 4 * PX, 'center', o.line, o.shadow));
    }
    return { parts };
}

const COLUMN = { top: 0.27 * H, face: 124 * PX, gap: 14 * PX, handle: 32 };

/** A white profile card over the blurred frame, the avatar over its top edge, the button full width like a follow button. */
function cardLayout(pen: Pen): Laid {
    const { ctx, p, f } = pen;
    const x = 30 * PX, w = W - 60 * PX, top = 0.33 * H, pad = 22 * PX, inner = w - 2 * pad, cx = W / 2;
    const parts: Part[] = [facePart(pen, cx, top, 116 * PX, null, p.primary)];
    let y = top + 66 * PX;
    const handle = handleOf(p);
    const hb = block(ctx, f, handle || '@', { size: 27 * PX, weight: 800, spacing: -0.6 * PX, maxW: inner, fit: true });
    if (handle) parts.push(textPart(pen, 'handle', hb, cx, y, 'center', '#11142A'));
    y += hb.h;
    const line = p.platforms.trim().toUpperCase();
    if (line) {
        const b = block(ctx, f, line, { size: 12 * PX, weight: 700, spacing: 0.4 * PX, maxW: inner, lines: 2 });
        parts.push(textPart(pen, 'line', b, cx, y + 8 * PX, 'center', '#6B7088'));
        y += 8 * PX + b.h;
    }
    const cta = p.cta.trim().toUpperCase();
    if (cta) {
        const b = block(ctx, f, cta, { size: 17 * PX, weight: 700, spacing: 0.3 * PX, maxW: inner - 28 * PX, lines: 2 });
        const r = { x: x + pad, y: y + 18 * PX, w: inner, h: b.h + 22 * PX };
        parts.push(buttonPart(pen, b, r, { bg: p.primary, ink: onColor(p.primary), radius: 14 * PX }));
        y = r.y + r.h;
    }
    // The avatar sits over the card's top edge, drawn after it.
    const h = y + pad - top;
    return { parts, panel: () => { ctx.beginPath(); ctx.roundRect(x, top, w, h, 26 * PX); ctx.fillStyle = '#FFFFFF'; ctx.fill(); } };
}

/** The frame stays sharp; a bar low on it with the avatar, the handle and line beside it, the button under them. */
function lowerLayout(pen: Pen): Laid {
    const { ctx, p, f } = pen;
    const x = 18 * PX, w = W - 36 * PX, top = 0.555 * H, pad = 14 * PX, inner = w - 2 * pad, face = 58 * PX;
    const colX = x + pad + face + 12 * PX, colW = inner - face - 12 * PX;
    const handle = handleOf(p);
    const hb = block(ctx, f, handle || '@', { size: 23 * PX, weight: 800, spacing: -0.6 * PX, maxW: colW, fit: true });
    const line = p.platforms.trim().toUpperCase();
    const lb = line ? block(ctx, f, line, { size: 11 * PX, weight: 700, spacing: 0.4 * PX, maxW: colW, lines: 2 }) : null;
    const colH = hb.h + (lb ? 2 * PX + lb.h : 0);
    const rowTop = top + pad, rowH = Math.max(face, colH), colTop = rowTop + (rowH - colH) / 2;
    const parts: Part[] = [facePart(pen, x + pad + face / 2, rowTop + rowH / 2, face, null, p.primary)];
    if (handle) parts.push(textPart(pen, 'handle', hb, colX, colTop, 'left', '#FFFFFF'));
    if (lb) parts.push(textPart(pen, 'line', lb, colX, colTop + hb.h + 2 * PX, 'left', p.secondary));
    let y = rowTop + rowH;
    const cta = p.cta.trim().toUpperCase();
    if (cta) {
        const b = block(ctx, f, cta, { size: 17 * PX, weight: 700, spacing: 0.3 * PX, maxW: inner - 28 * PX, lines: 2 });
        const r = { x: x + pad, y: y + 12 * PX, w: inner, h: b.h + 14 * PX };
        parts.push(buttonPart(pen, b, r, { bg: p.primary, ink: onColor(p.primary), radius: 10 * PX }));
        y = r.y + r.h;
    }
    const h = y + pad - top;
    return { parts, panel: () => { ctx.beginPath(); ctx.roundRect(x, top, w, h, 20 * PX); ctx.fillStyle = 'rgba(10, 10, 12, 0.82)'; ctx.fill(); } };
}

/** Type first, left-aligned: the line, the handle huge, a rule in the primary colour, the call to action, the avatar small. */
function posterLayout(pen: Pen): Laid {
    const { ctx, p, f } = pen;
    const x = 28 * PX, w = W - 74 * PX, gap = 10 * PX;
    const parts: Part[] = [];
    let y = 0.2 * H;
    const line = p.platforms.trim().toUpperCase();
    if (line) {
        const b = block(ctx, f, line, { size: 13 * PX, weight: 700, spacing: 0.4 * PX, maxW: w, lines: 2 });
        parts.push(textPart(pen, 'line', b, x, y, 'left', p.secondary));
        y += b.h + gap;
    }
    const handle = handleOf(p).toUpperCase();
    const hb = block(ctx, f, handle || '@', { size: 48 * PX, weight: 800, spacing: -1.5 * PX, maxW: w, lines: 2, fit: true, chars: true, lineH: 52 / 48 });
    if (handle) parts.push(textPart(pen, 'handle', hb, x, y, 'left', '#FFFFFF'));
    y += hb.h + gap;
    const rule = y + 4 * PX;
    y = rule + 10 * PX + gap;
    const cta = p.cta.trim().toUpperCase();
    if (cta) {
        const b = block(ctx, f, cta, { size: 25 * PX, weight: 800, spacing: -0.2 * PX, maxW: w, lines: 3, lineH: 29 / 25 });
        parts.push(textPart(pen, 'cta', b, x, y, 'left', '#FFFFFF'));
        y += b.h + gap;
    }
    const face = 64 * PX;
    parts.push(facePart(pen, x + face / 2, y + 18 * PX + face / 2, face, null, p.primary));
    return { parts, panel: () => { ctx.beginPath(); ctx.roundRect(x, rule, 64 * PX, 6 * PX, 3 * PX); ctx.fillStyle = p.primary; ctx.fill(); } };
}

const LAYOUTS: Record<EndCardLayout, (pen: Pen) => Laid> = {
    // The last frame, blurred and dimmed; the avatar in the story ring, the handle, the button.
    spotlight: (pen) => column(pen, { ...COLUMN, ring: null, fill: pen.p.primary, ink: '#FFFFFF', button: { bg: pen.p.primary, ink: onColor(pen.p.primary) }, line: pen.p.secondary }),
    // The same on black, as creators cut it by hand.
    black: (pen) => column(pen, { ...COLUMN, ring: null, fill: pen.p.primary, ink: '#FFFFFF', button: { bg: pen.p.primary, ink: onColor(pen.p.primary) }, line: pen.p.secondary }),
    // The whole frame in the primary colour; the button in the secondary.
    brand: (pen) => {
        const { primary, secondary } = pen.p, on = onColor(primary);
        return column(pen, { ...COLUMN, ring: on, fill: secondary, ink: on, button: { bg: secondary, ink: onColor(secondary) }, line: alpha(on, 0.85) });
    },
    // Primary into secondary, corner to corner; a white button.
    gradient: (pen) => column(pen, { ...COLUMN, ring: '#FFFFFF', fill: pen.p.primary, ink: '#FFFFFF', button: { bg: '#FFFFFF', ink: onColor('#FFFFFF') }, line: '#FFFFFF', shadow: SHADOW }),
    card: cardLayout,
    lower: lowerLayout,
    poster: posterLayout,
    // The frame on top, sharp; the bottom half in the primary colour with the avatar on the seam.
    split: (pen) => {
        const { ctx } = pen, { primary, secondary } = pen.p, on = onColor(primary);
        const laid = column(pen, { top: H / 2 - 58 * PX, face: 116 * PX, gap: 12 * PX, handle: 30, ring: on, fill: secondary, ink: on, button: { bg: secondary, ink: onColor(secondary) }, line: alpha(on, 0.85) });
        return { ...laid, panel: () => { ctx.fillStyle = primary; ctx.fillRect(0, H / 2, W, H / 2); } };
    },
    // Near black, the handle glowing in the primary colour, an outlined button in the secondary.
    neon: (pen) => {
        const { primary, secondary } = pen.p;
        return column(pen, { ...COLUMN, handle: 36, ring: primary, fill: '#14162A', ink: primary, glow: glowOf(primary), button: { outline: secondary, ink: secondary, glow: glowOf(secondary) }, line: 'rgba(255, 255, 255, 0.75)' });
    },
};

// ── End card: extras and effects ──

/** A text or picture on top of the card, centred on its point, as its own animation has it; its box is the phone's (extraSize). */
function paintExtra(pen: Pen, x: CardExtra, d: EndCardDesign, t: number | undefined): CardBox {
    const { ctx, p, f } = pen;
    const text = (x.text ?? '').toUpperCase();
    const st = animState(x.anim, t, d.duration, text.length);
    const cx = x.x * W, cy = x.y * H;
    const image = x.kind === 'image';
    const w = (image ? 150 : 300) * x.scale * PX;
    const h = image ? w / (x.aspect && x.aspect > 0 ? x.aspect : 1) : 80 * x.scale * PX;
    const rect = { x: cx - w / 2, y: cy - h / 2, w, h };
    if (st.opacity > 0 && st.scale > 0) {
        ctx.save();
        ctx.globalAlpha = st.opacity;
        ctx.translate(cx + st.translateX * PX, cy + st.translateY * PX);
        ctx.scale(st.scale, st.scale);
        ctx.rotate((st.rotate * Math.PI) / 180);
        ctx.translate(-cx, -cy);
        if (image) {
            const src = extraSrc(p, x);
            const img = src ? picture(src) : null;
            if (img) drawContain(ctx, img, rect.x, rect.y, w, h);
        } else if (text.trim()) {
            const b = block(ctx, f, text, { size: 26 * x.scale * PX, weight: 800, spacing: 0.2 * PX, maxW: w, lines: 2, fit: true });
            paintBlock(pen, b, cx, cy - b.h / 2, 'center', x.color ?? '#FFFFFF', st.chars, EXTRA_SHADOW);
        }
        ctx.restore();
    }
    return { id: `extra:${x.id}`, ...frac(rect) };
}

/** A fixed pseudo-random number in [0, 1) for particle `i` and a salt: the same every frame, so preview and export match. */
const rand = (i: number, salt: number) => {
    const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
    return x - Math.floor(x);
};
const frac01 = (v: number) => v - Math.floor(v);

/** How many of each particle at full strength. */
const FX_COUNT: Record<Exclude<BgFx, 'glow'>, number> = { embers: 34, sparkles: 26, snow: 46, smoke: 9, rain: 40 };

/**
 * The effects over the art at moment `t` (the phone's Ambient,
 * components/hand/end-card-bg.tsx): a glow rising from the bottom in the
 * primary colour, and particles, every one placed and moved from `t` alone.
 */
function drawAmbient(pen: Pen, bg: CardBg, t: number) {
    if (!bg.fx.length) return;
    const { ctx, p } = pen;
    const a = ctx.globalAlpha;
    if (bg.fx.includes('glow')) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
        const g = ctx.createLinearGradient(0, 0.35 * H, 0, H);
        g.addColorStop(0, alpha(p.primary, 0));
        g.addColorStop(1, p.primary);
        ctx.globalAlpha = a * (0.25 + 0.35 * pulse) * (0.5 + bg.strength / 2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0.35 * H, W, 0.65 * H);
    }
    for (const fx of bg.fx) {
        if (fx === 'glow') continue;
        const n = Math.max(4, Math.round(FX_COUNT[fx] * (0.35 + bg.strength * 0.65)));
        for (let i = 0; i < n; i++) particle(pen, fx, i, t, a);
    }
    ctx.globalAlpha = a;
    ctx.shadowColor = 'transparent';
}

function particle(pen: Pen, fx: Exclude<BgFx, 'glow'>, i: number, t: number, a: number) {
    const { ctx, k } = pen;
    const dot = (cx: number, cy: number, d: number, color: string, opacity: number) => {
        ctx.globalAlpha = a * clamp01(opacity);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, d / 2, 0, TAU);
        ctx.fill();
    };
    switch (fx) {
        // Rising and swaying, flickering orange to gold.
        case 'embers': {
            const y = 1 - frac01(rand(i, 2) + t * (0.06 + rand(i, 1) * 0.1));
            const x = rand(i, 3) + Math.sin(t * (0.8 + rand(i, 4)) + i) * 0.03;
            const d = (3 + rand(i, 5) * 6) * PX;
            const flicker = 0.55 + 0.45 * Math.sin(t * (6 + rand(i, 6) * 6) + i);
            const color = rand(i, 7) > 0.5 ? '#FFB13B' : '#FF6A1A';
            ctx.shadowColor = alpha(color, 0.9);
            ctx.shadowBlur = d * 1.5 * k;
            dot(x * W + d / 2, y * H + d / 2, d, color, flicker * (y < 0.15 ? y / 0.15 : 1));
            ctx.shadowColor = 'transparent';
            return;
        }
        // Still points that twinkle in and out.
        case 'sparkles': {
            const tw = Math.max(0, Math.sin(t * (2 + rand(i, 1) * 3) + rand(i, 2) * 6.3));
            if (tw <= 0) return;
            const d = (4 + rand(i, 3) * 8) * PX;
            ctx.save();
            ctx.globalAlpha = a * tw;
            ctx.translate(rand(i, 4) * W + d / 2, rand(i, 5) * H + d / 2);
            ctx.rotate(Math.PI / 4);
            ctx.scale(0.6 + tw * 0.6, 0.6 + tw * 0.6);
            ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
            ctx.shadowBlur = 6 * PX * k;
            ctx.beginPath();
            ctx.roundRect(-d / 2, -d / 2, d, d, 2 * PX);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.restore();
            return;
        }
        // Falling slowly, drifting side to side.
        case 'snow': {
            const y = frac01(rand(i, 1) + t * (0.05 + rand(i, 2) * 0.07));
            const x = rand(i, 3) + Math.sin(t * (0.6 + rand(i, 4)) + i) * 0.025;
            const d = (3 + rand(i, 5) * 5) * PX;
            dot(x * W + d / 2, y * H + d / 2, d, '#FFFFFF', 0.55 + rand(i, 6) * 0.4);
            return;
        }
        // Big soft puffs rising and fading (soft-edged here, where the phone's are plain discs).
        case 'smoke': {
            const life = frac01(rand(i, 1) + t * 0.05);
            const d = (160 + rand(i, 2) * 160 + life * 120) * PX;
            const x = (rand(i, 3) * 360 + Math.sin(t * 0.4 + i) * 20) * PX;
            const y = H * (1.05 - life * 0.9);
            const o = 0.1 * Math.sin(life * Math.PI);
            if (o <= 0) return;
            const g = ctx.createRadialGradient(x, y, 0, x, y, d / 2);
            g.addColorStop(0, alpha('#C9CCD6', Math.min(1, o * 1.6)));
            g.addColorStop(1, alpha('#C9CCD6', 0));
            ctx.globalAlpha = a;
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(x, y, d / 2, 0, TAU);
            ctx.fill();
            return;
        }
        // Thin streaks falling fast, each a little further right the lower it is.
        case 'rain': {
            const y = frac01(rand(i, 1) + t * (0.9 + rand(i, 2) * 0.5));
            const len = (26 + rand(i, 3) * 30) * PX;
            ctx.globalAlpha = a * (0.25 + rand(i, 5) * 0.3);
            ctx.fillStyle = '#DCE6FF';
            ctx.beginPath();
            ctx.roundRect(frac01(rand(i, 4) + y * 0.08) * W, y * H - len, 2 * PX, len, PX);
            ctx.fill();
            return;
        }
    }
}

// ── Safe area (editor only) ───────────────────────────────────────────

function drawSafeArea(ctx: Ctx, id: Exclude<SafeArea, 'off'>, boxes: Rect[], f: ReturnType<typeof fonts>) {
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
