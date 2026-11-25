// GENERATED from apps/web/src/lib/reel/render.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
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
//
// How it looks comes from the reel's style (ReelDoc.style, lib/reel/style.ts):
// the hook's font, caps, box or shadow and opacities; the plates', runout's
// and action chips' background, text, accent, win colour and radius; the
// stamp's colours. A reel without a style draws as it always has, the hook in
// the creator's primary colour. In a style kit (ReelDoc.kitId, laid out by
// lib/reel/kit-layout.ts) the plates, board, bubbles and stickers are the
// kit's PNG art from `profile.reelKit` (or `profile.kit.def`) with the hand drawn in code inside the
// boxes the backend measured on each piece, as the phone's kit-overlay.tsx
// does; until a piece's art is in, the layer draws as code. How busy
// (ReelDoc.density, lib/reel/density.ts) hides the least important kit layers,
// shrinks the rest towards their anchor and shortens callouts. Audio layers
// are never drawn.

import type { CreatorProfile, EndCardLayout } from './web-types';
import type { KitPart, ReadResult, ReelDoc, ReelDraft, ReelLayer, SafeArea, Street } from './types';
import type { Box, KitDef } from './kit';
import { BLURRED, PX, animState, bgMotion, designFor, normalizeDesign, overlayOf, type BgFx, type CardBg, type CardElement, type CardExtra, type CardPlace, type EndCardDesign } from './end-card';
import { actionLabel, boardAt, equityAt, seats, streetAt } from './hand';
import { FRAME_H, FRAME_W, coverage, safeFor, zonesOf, type Rect } from './platforms';
import { normalizeStyle, type HookFont, type ReelStyle } from './style';
import { densityOf, presentLayers, shownScale } from './density';
import { ASPECT, KIT_W, PLATE_GAP, pieceAspect, platesHeight, type BubbleKind } from './kit-layout';
import { REPLAY_BADGE_TOP, drawReplay, onTable, replayLength, replayPictures } from './replay';

export { FRAME_H, FRAME_W };

/** What the renderer reads of the creator profile. The end card's design, avatar, style kit and How busy are optional: a reel without them draws as it always has. */
export type RenderProfile = Pick<CreatorProfile, 'handle' | 'platforms' | 'cta' | 'primary' | 'secondary' | 'endCard' | 'badgeOn'>
    & Partial<Pick<CreatorProfile, 'avatarUrl' | 'endCardDesign'>>
    & {
        /**
         * The style kit: piece name → public PNG URL ("endcard", "mascot", …) for
         * the end card when its design names it, and `def` (pieces with their
         * boxes) for a reel drawn in it (ReelDoc.kitId the same id).
         */
        kit?: { id: string; pieces: Record<string, string>; def?: KitDef } | null;
        /**
         * The style kit the reel itself is drawn in, when it isn't `kit` (the
         * editor carries the doc's kit here, so the end card keeps the brand's).
         */
        reelKit?: KitDef | null;
        /** The creator's default How busy, for a reel without its own (ReelDoc.density). */
        density?: number;
        /** The creator's default auto-sound level, for a reel without its own (ReelDoc.sounds); the exports read it. */
        sounds?: number;
    };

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
    /** The layer selected in the editor: shown whatever How busy says. Never set it for an export. */
    keep?: string | null;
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

/** The clip's length: a table replay's own, else the draft's, else the video's, else 20 s. */
export function clipLength(draft: Pick<ReelDraft, 'clipDuration'> & { doc?: Pick<ReelDoc, 'replay'> }, video?: HTMLVideoElement | null): number {
    if (draft.doc?.replay) return replayLength(draft.doc.replay);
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

type Fonts = ReturnType<typeof fonts>;

/**
 * The colours the overlays are drawn in, worked out once a frame from the
 * reel's style. A reel without a style gets today's: the creator's primary
 * for the hook and the loud action chips, dark glass plates, green for the
 * leader. The radius is in frame pixels (the style's are the phone's points,
 * scaled so the default style's 20 is today's 30).
 */
interface Look {
    styled: boolean;
    style: ReelStyle;
    primary: string;
    secondary: string;
    plate: string;
    text: string;
    muted: string;
    accent: string;
    win: string;
    radius: number;
    alpha: number;
    slotFill: string;
    slotLine: string;
}

function lookOf(doc: Pick<ReelDoc, 'style'>, profile: Pick<RenderProfile, 'primary' | 'secondary'>): Look {
    const style = normalizeStyle(doc.style);
    const base = { style, primary: profile.primary, secondary: profile.secondary };
    if (!doc.style) {
        return {
            ...base, styled: false, plate: PLATE_BG, text: '#FFFFFF', muted: 'rgba(255, 255, 255, 0.6)', accent: profile.primary, win: GREEN,
            radius: 30, alpha: 1, slotFill: 'rgba(255, 255, 255, 0.07)', slotLine: 'rgba(255, 255, 255, 0.42)',
        };
    }
    const o = style.overlay;
    return {
        ...base, styled: true, plate: alpha(o.bg, clamp01(o.opacity)), text: o.text, muted: o.muted, accent: o.accent, win: o.win,
        radius: Math.max(0, o.radius) * 1.5, alpha: clamp01(o.alpha), slotFill: alpha(o.text, 0.07), slotLine: alpha(o.text, 0.42),
    };
}

/** A hook font as the canvas can draw it: the backend has only the bundled faces, so serif and marker fall back to the sans there. */
interface Face { family: string; weight: number; italic: boolean; squeeze: number }

function faceOf(id: HookFont, f: Fonts): Face {
    switch (id) {
        case 'serif': return { family: "Georgia, 'Times New Roman', 'Schibsted Grotesk', 'Noto Sans Symbols 2', serif", weight: 400, italic: true, squeeze: 1 };
        case 'mono': return { family: f.mono, weight: 600, italic: false, squeeze: 1 };
        case 'marker': return { family: "'Marker Felt', 'Comic Sans MS', 'Schibsted Grotesk', 'Noto Sans Symbols 2', cursive", weight: 700, italic: false, squeeze: 1 };
        // The phone's condensed extra bold: the heaviest sans, drawn narrower.
        case 'bold': return { family: f.sans, weight: 900, italic: false, squeeze: 0.86 };
        default: return { family: f.sans, weight: 700, italic: false, squeeze: 1 };
    }
}

const faceFont = (fc: Face, size: number) => `${fc.italic ? 'italic ' : ''}${font(fc.weight, size, fc.family)}`;

/** One line of text, narrowed by `squeeze` about where it's anchored. */
function fillLine(ctx: Ctx, text: string, x: number, y: number, squeeze: number) {
    if (squeeze === 1) { ctx.fillText(text, x, y); return; }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(squeeze, 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
}

/** What every layer's painter shares this frame. */
interface Env {
    draft: RenderDraft;
    look: Look;
    /** The style kit the reel is drawn in, when the profile carries its pieces. */
    kit: KitDef | null;
    f: Fonts;
    still: boolean;
}

/** The reel's style kit, when the profile carries it: as `reelKit`, or as `kit` with its pieces. */
function kitOf(doc: Pick<ReelDoc, 'kitId'>, profile?: Pick<RenderProfile, 'kit' | 'reelKit'> | null): KitDef | null {
    if (!doc.kitId || !profile) return null;
    if (profile.reelKit?.id === doc.kitId) return profile.reelKit;
    return profile.kit?.id === doc.kitId ? profile.kit.def ?? null : null;
}

function envOf(draft: RenderDraft, profile: Pick<RenderProfile, 'primary' | 'secondary' | 'kit' | 'reelKit'>, f: Fonts, still: boolean): Env {
    return { draft, look: lookOf(draft.doc, profile), kit: kitOf(draft.doc, profile), f, still };
}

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
        if (o.draft.doc.replay) drawReplay(ctx, o.draft.doc.replay, t, f, picture);
        else drawClip(ctx, o.video ?? null);
        const e = envOf(o.draft, o.profile, f, !!o.still);
        boxes = drawLayers(ctx, e, densityOf(o.draft.doc, o.profile.density), t, o.keep ?? null);
        boxes.push(...drawCaptions(ctx, e, t));
        if (o.profile.badgeOn && o.profile.handle) drawBadge(ctx, o.profile, badgeTop(e), f);
    }
    // A strip on screen carries the brand itself, as on the phone.
    const stripOn = o.t < clip && !!o.draft.read && o.draft.doc.layers.some((l) => l.kind === 'runout' && l.variant === 'strip' && o.t >= l.from && o.t < l.until);
    if (o.draft.doc.watermark && !stripOn) drawWatermark(ctx, f);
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
 * against each platform's zones. Layers How busy hides are left out and the
 * ones it shrinks are measured shrunk; given the profile, a kit reel's pieces
 * are measured as drawn in the kit. Audio layers have no box. Measures text on
 * `ctx`, or on a canvas of its own when there is a document.
 */
export function layerBoxes(draft: RenderDraft, ctx?: Ctx | null, profile?: Pick<RenderProfile, 'primary' | 'secondary' | 'kit' | 'reelKit' | 'density'> | null): LayerBox[] {
    const c = ctx ?? (typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null);
    const e = envOf(draft, profile ?? { primary: '#7C5CFF', secondary: '#F5A524' }, fonts(), true);
    const density = densityOf(draft.doc, profile?.density);
    const out: LayerBox[] = [];
    for (const l of presentLayers(draft.doc.layers, density)) {
        if (l.kind === 'audio') {
            // Subtitles have a box: their widest line, where they sit.
            const r = c && captionsOn(l) ? captionRestRect(c, l, e) : null;
            if (r) out.push({ id: l.id, kind: l.kind, ...frac(r) });
            continue;
        }
        let r = restRect(c, l, e);
        const g = r ? shownScale(l, density) : null;
        if (r && g) r = scaleAbout(r, { x: r.x + r.w * g.ax, y: r.y + r.h * g.ay }, g.s);
        if (r) out.push({ id: l.id, kind: l.kind, ...frac(r) });
    }
    return out;
}

const frac = (r: Rect): Rect => ({ x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H });

/** A box scaled by `s` about a point. */
const scaleAbout = (r: Rect, p: { x: number; y: number }, s: number): Rect => ({ x: p.x + (r.x - p.x) * s, y: p.y + (r.y - p.y) * s, w: r.w * s, h: r.h * s });

/** A layer's box at its place and at rest, as drawn now (in the kit's art once it's in), in frame pixels. */
function restRect(ctx: Ctx | null, l: ReelLayer, e: Env): Rect | null {
    const { draft, kit, look, f } = e;
    const art = pieceArt(l, kit);
    switch (l.kind) {
        case 'players': return draft.read ? (art ? kitPlatesRect(l, kit, draft.read) : playersRect(draft.read, l)) : null;
        case 'runout': return draft.read ? (art ? kitRect(l, pieceAspect(kit, 'board', ASPECT.board), KIT_W.board, RUNOUT.cy) : l.variant === 'strip' ? stripRect(draft.read, l, draft.doc.watermark) : runoutRect(l)) : null;
        case 'text': {
            if (art) return kitRect(l, pieceAspect(kit, l.kitPart as BubbleKind, ASPECT.bubble), KIT_W.bubble, 0.42);
            if (!ctx) return null;
            const lay = layoutText(ctx, l, look, f);
            return { x: lay.cx - lay.w / 2, y: lay.cy - lay.h / 2, w: lay.w, h: lay.h };
        }
        case 'stamp': return ctx ? stampLayout(ctx, l, f).rect : null;
        case 'action':
            if (art) return kitRect(l, pieceAspect(kit, l.kitPart as BubbleKind, ASPECT.bubble), KIT_W.bubble, 0.42);
            return ctx ? actionLayout(ctx, l, draft, f).rect : null;
        case 'image': return imageRect(l);
        default: return null;
    }
}

/** The layers showing at `t`, at `density`, bottom first; their boxes as drawn, top last. */
function drawLayers(ctx: Ctx, e: Env, density: number, t: number, keep: string | null): LayerBox[] {
    const out: LayerBox[] = [];
    for (const l of presentLayers(e.draft.doc.layers, density, keep)) {
        if (l.kind === 'audio' || t < l.from || t >= l.until) continue;
        // A shrunk layer is drawn at full size about its anchor point, scaled down.
        const g = shownScale(l, density);
        const rest = g ? restRect(ctx, l, e) : null;
        const pivot = g && rest ? { x: rest.x + rest.w * g.ax, y: rest.y + rest.h * g.ay } : null;
        ctx.save();
        if (g && pivot) {
            ctx.translate(pivot.x, pivot.y);
            ctx.scale(g.s, g.s);
            ctx.translate(-pivot.x, -pivot.y);
        }
        let r = paintLayer(ctx, l, e, t);
        ctx.restore();
        if (r && g && pivot) r = scaleAbout(r, pivot, g.s);
        if (r) out.push({ id: l.id, kind: l.kind, ...frac(r) });
    }
    return out;
}

// ── Subtitles ─────────────────────────────────────────────────────────

type CaptionWord = NonNullable<NonNullable<ReelLayer['sound']>['words']>[number];

/**
 * Where subtitles sit when not moved, and how big: above every platform's
 * caption area; on a replay, across the felt in the free row between the side
 * seats, under the game line, a little smaller (the badge has the row below
 * the table).
 */
const CAPTION_Y = 0.68;
const CAPTION_SIZE = 74;
const CAPTION_Y_REPLAY = 0.401;
const CAPTION_SIZE_REPLAY = 60;
/** A line of subtitles: at most this many words and characters, and it breaks at a pause or the end of a sentence. */
const CAPTION_WORDS = 3;
const CAPTION_CHARS = 18;
const CAPTION_PAUSE = 0.35;

const captionsOn = (l: ReelLayer) => l.kind === 'audio' && !!l.sound?.words?.length && l.sound.captions !== false;

/** The words in lines as they're shown, each with when it's on screen (seconds into the file). */
export function captionLines(words: CaptionWord[]): { words: CaptionWord[]; from: number; to: number }[] {
    const lines: { words: CaptionWord[]; from: number; to: number }[] = [];
    let cur: CaptionWord[] = [];
    const flush = () => { if (cur.length) lines.push({ words: cur, from: cur[0].from, to: cur[cur.length - 1].to }); cur = []; };
    words.forEach((w, i) => {
        const chars = cur.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
        if (cur.length && (cur.length >= CAPTION_WORDS || chars > CAPTION_CHARS)) flush();
        cur.push(w);
        const next = words[i + 1];
        if (/[.!?;:,]$/.test(w.text) || (next && next.from - w.to > CAPTION_PAUSE)) flush();
    });
    flush();
    // Each line stays up until the next begins (a short pause keeps it), never far past its last word.
    return lines.map((x, i) => ({ ...x, to: Math.min(lines[i + 1]?.from ?? Infinity, x.to + 0.6) }));
}

function captionPlace(l: ReelLayer, e: Env): { cx: number; cy: number } {
    const replay = e.draft.doc.replay;
    // On a replay, the felt's free row wherever the player moved the table.
    const y = l.y != null ? l.y * H : replay ? onTable(replay, W / 2, CAPTION_Y_REPLAY * H)[1] : CAPTION_Y * H;
    return { cx: (l.x ?? 0.5) * W, cy: y };
}

/** A line's words laid out: the size that fits the frame, each word's width. */
function captionLayout(ctx: Ctx, text: string[], e: Env): { size: number; widths: number[]; space: number; w: number; h: number } {
    const f = e.f;
    let size = e.draft.doc.replay ? CAPTION_SIZE_REPLAY : CAPTION_SIZE;
    for (;;) {
        ctx.font = font(900, size, f.sans);
        const widths = text.map((x) => ctx.measureText(x).width);
        const space = ctx.measureText(' ').width;
        const w = widths.reduce((a, b) => a + b, 0) + space * (text.length - 1);
        if (w <= W - 140 || size <= 44) return { size, widths, space, w, h: size * 1.3 };
        size -= 4;
    }
}

function captionRestRect(ctx: Ctx, l: ReelLayer, e: Env): Rect | null {
    const lines = captionLines(l.sound!.words!);
    let widest: { w: number; h: number } | null = null;
    for (const x of lines) {
        const lay = captionLayout(ctx, x.words.map((w) => w.text), e);
        if (!widest || lay.w > widest.w) widest = lay;
    }
    if (!widest) return null;
    const { cx, cy } = captionPlace(l, e);
    return { x: cx - widest.w / 2 - 20, y: cy - widest.h / 2, w: widest.w + 40, h: widest.h };
}

/** The subtitles of every voice-over playing at `t`: the line being said, the word being said in the secondary colour. */
function drawCaptions(ctx: Ctx, e: Env, t: number): LayerBox[] {
    const out: LayerBox[] = [];
    for (const l of e.draft.doc.layers) {
        if (!captionsOn(l) || t < l.from || t >= l.until) continue;
        const ft = t - l.from + (l.sound!.offset ?? 0);
        const line = captionLines(l.sound!.words!).find((x) => ft >= x.from && ft < x.to);
        if (!line) continue;
        const text = line.words.map((w) => w.text);
        const lay = captionLayout(ctx, text, e);
        const { cx, cy } = captionPlace(l, e);
        // Each line pops in.
        const k = e.still ? 1 : Math.min(1, (ft - line.from) / 0.12);
        const s = 0.9 + 0.1 * k;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.font = font(900, lay.size, e.f.sans);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = lay.size * 0.16;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 4;
        let x = -lay.w / 2;
        line.words.forEach((w, i) => {
            const next = line.words[i + 1];
            const saying = ft >= w.from && (next ? ft < next.from : true);
            ctx.strokeText(w.text, x, 0);
            ctx.fillStyle = saying ? e.look.secondary : '#FFFFFF';
            ctx.fillText(w.text, x, 0);
            x += lay.widths[i] + lay.space;
        });
        ctx.restore();
        out.push({ id: l.id, kind: l.kind, ...frac({ x: cx - lay.w / 2 - 20, y: cy - lay.h / 2, w: lay.w + 40, h: lay.h }) });
    }
    return out;
}

/** One layer as it is at `t`, in the kit's art when it has some; its box as drawn. */
function paintLayer(ctx: Ctx, l: ReelLayer, e: Env, t: number): Rect | null {
    const { draft, look, f, still } = e;
    const art = pieceArt(l, e.kit);
    if (l.kind === 'players' && draft.read) return art ? drawKitPlates(ctx, l, e, t, art) : drawPlayers(ctx, draft.read, l, t, look, f, draft.doc.players);
    if (l.kind === 'runout' && draft.read) {
        if (art) return drawKitBoard(ctx, l, e, t, art);
        return l.variant === 'strip' ? drawStrip(ctx, draft.read, l, t, look, f, draft.doc.players, draft.doc.watermark) : drawRunout(ctx, draft.read, l, t, look);
    }
    if (l.kind === 'text') return art ? drawBubble(ctx, l, l.text ?? '', e, t, art) : drawText(ctx, l, t, look, f, still);
    if (l.kind === 'stamp') return drawStamp(ctx, l, t, look, f, still);
    if (l.kind === 'action') {
        if (!art) return drawAction(ctx, l, draft, t, look, f, still);
        const names = draft.read ? seats(draft.read, draft.doc.players).map((s) => s.label) : [];
        return drawBubble(ctx, l, actionLabel(l, names), e, t, art);
    }
    if (l.kind === 'image') return l.kitPart ? drawKitImage(ctx, l, e, t) : drawImage(ctx, l, t, still);
    return null;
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
function drawCard(ctx: Ctx, card: string | null, x: number, y: number, w: number, h: number, f: Fonts, opts: { ring?: string; flip?: number; look?: Look } = {}) {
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
        ctx.fillStyle = opts.look?.slotFill ?? 'rgba(255, 255, 255, 0.07)';
        ctx.fill();
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = opts.look?.slotLine ?? 'rgba(255, 255, 255, 0.42)';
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

/**
 * The order the plates and the strip list the seats in, as the phone does
 * (apps/mobile lib/hand/timeline.ts): opponents first, the filmer last.
 * Indices into seats().
 */
function plateOrder(read: ReadResult, n: number): number[] {
    const all = Array.from({ length: n }, (_, i) => i);
    return read.hero ? [...all.slice(1), 0] : all;
}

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

/** Where the badge goes: under the plates (in their default place; a kit's, where its layout put them). */
function badgeTop(e: Env): number {
    const { read, doc } = e.draft;
    if (doc.replay) return onTable(doc.replay, 0, REPLAY_BADGE_TOP)[1];
    const kitPlates = read ? doc.layers.find((l) => l.kind === 'players' && pieceArt(l, e.kit)) : undefined;
    const r = kitPlates && read ? kitPlatesRect(kitPlates, e.kit, read) : read ? playersRect(read, {}) : { y: PLATE.top, h: 2 * PLATE.h + PLATE.gap };
    return r.y + r.h + 26;
}

function drawPlayers(ctx: Ctx, read: ReadResult, l: ReelLayer, t: number, look: Look, f: Fonts, names?: string[]): Rect {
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

    ctx.save();
    ctx.globalAlpha *= look.alpha;
    plateOrder(read, list.length).forEach((i, row) => {
        const seat = list[i];
        const x = rect.x, y = rect.y + row * (PLATE.h + PLATE.gap);
        ctx.beginPath();
        ctx.roundRect(x, y, PLATE.w, PLATE.h, look.radius);
        ctx.fillStyle = look.plate;
        ctx.fill();
        // The winner in the win colour; with a style, the filmer's own row in the accent until then.
        if (winIdx === i || (look.styled && read.hero && i === 0)) {
            ctx.lineWidth = winIdx === i ? 5 : 4.5;
            ctx.strokeStyle = winIdx === i ? look.win : look.accent;
            ctx.stroke();
        }
        const cy = y + PLATE.h / 2;
        const cardY = cy - PLATE.cardH / 2;
        seat.cards.slice(0, 2).forEach((c, k) => drawCard(ctx, c, x + 18 + k * (PLATE.cardW + 10), cardY, PLATE.cardW, PLATE.cardH, f, { look }));
        const tx = x + 18 + 2 * PLATE.cardW + 10 + 28;
        const sub = riverOut ? handName(i) : undefined;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = look.text;
        ctx.font = font(700, 44, f.sans);
        ctx.fillText(seat.label, tx, sub ? cy - 20 : cy);
        if (sub) {
            ctx.font = font(500, 30, f.mono);
            ctx.fillStyle = look.muted;
            ctx.fillText(sub, tx, cy + 26);
        }
        const p = pct[i];
        if (p != null) {
            ctx.save();
            ctx.textAlign = 'right';
            ctx.font = font(600, 54, f.mono);
            ctx.fillStyle = leader === i ? look.win : look.text;
            if (winIdx >= 0 && winIdx !== i) ctx.globalAlpha *= 0.45;
            ctx.fillText(`${Math.round(p)}%`, x + PLATE.w - 30, cy);
            ctx.restore();
        }
    });
    ctx.restore();
    return rect;
}

/** Each seat's equity on the street showing at `t`, which one leads, and who has won once the river is out. */
function equities(read: ReadResult, t: number, n: number) {
    const street = streetAt(read, t);
    const two = equityAt(read, street);
    const others = read.equity?.streets.find((s) => s.street === street)?.others ?? [];
    const pct = Array.from({ length: n }, (_, i) => (i === 0 ? two?.near : i === 1 ? two?.far : others[i - 2]) ?? null);
    const known = pct.filter((p): p is number => p != null);
    const best = known.length ? Math.max(...known) : null;
    return { street, pct, best };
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

function drawRunout(ctx: Ctx, read: ReadResult, l: ReelLayer, t: number, look: Look): Rect {
    const rect = runoutRect(l);
    const street: Street = streetAt(read, t);
    const board = boardAt(read, street);
    ctx.save();
    ctx.globalAlpha *= look.alpha;
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, look.radius);
    ctx.fillStyle = look.plate;
    ctx.fill();
    const f = fonts();
    board.forEach((c, i) => {
        const x = rect.x + RUNOUT.pad + i * (RUNOUT.cardW + RUNOUT.gap);
        const ring = i === 4 && street === 'river' && read.equity ? look.win : undefined;
        drawCard(ctx, c, x, rect.y + RUNOUT.pad, RUNOUT.cardW, RUNOUT.cardH, f, { flip: flipAt(read, i, c, t), ring, look });
    });
    ctx.restore();
    return rect;
}

/** A board card turns over as its street is dealt: how far over it is at `t`. */
function flipAt(read: ReadResult, i: number, card: string | null, t: number): number {
    const at = read.reveals[REVEAL_OF[i]]?.t;
    return card && at != null && t >= at ? easeOut((t - at) / 0.28) : 1;
}

// ── The strip ─────────────────────────────────────────────────────────
//
// The phone's runout strip (apps/mobile components/hand/reel-overlay.tsx Strip),
// a runout layer with variant 'strip': the brand on top, then the board and each
// hand with its equity on one row; a multiway pot puts the hands on a row under
// the board. Laid out in the phone's canvas points, scaled by the layer's width,
// so a strip looks the same in both apps. It sits where the phone's goes until
// moved: across the safe area, on its lower edge.

/** The strip in phone points: its width, its height with the brand, the brand line, and the multiway hands row. */
const STRIP = { w: 340, h: 64, head: 19, handsRow: 28 };
/**
 * The phone's default strip (apps/mobile lib/hand/store.ts DEFAULT_LAYOUT.strip) as a width and a
 * centre: across the phone's safe area and on its lower edge. Its numbers, not this app's safeFor,
 * whose safe area differs a little, so a strip made here sits where one made there does.
 */
const STRIP_AT = { width: 0.7852, cx: 0.4259, cy: 0.6959 };

function stripRect(read: ReadResult, l: Pick<ReelLayer, 'x' | 'y' | 'width'>, head: boolean): Rect {
    const k = ((l.width ?? STRIP_AT.width) * W) / STRIP.w;
    const w = STRIP.w * k, h = (STRIP.h - (head ? 0 : STRIP.head) + (plateCount(read) > 2 ? STRIP.handsRow : 0)) * k;
    return { x: (l.x ?? STRIP_AT.cx) * W - w / 2, y: (l.y ?? STRIP_AT.cy) * H - h / 2, w, h };
}

/** The four-pointed sparkle the brand line starts with. */
function sparkle(ctx: Ctx, cx: number, cy: number, r: number, color: string) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx, cy, cx + r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy + r);
    ctx.quadraticCurveTo(cx, cy, cx - r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy - r);
    ctx.fillStyle = color;
    ctx.fill();
}

function drawStrip(ctx: Ctx, read: ReadResult, l: ReelLayer, t: number, look: Look, f: Fonts, names: string[] | undefined, head: boolean): Rect {
    const rect = stripRect(read, l, head);
    const k = rect.w / STRIP.w;
    const list = seats(read, names);
    const { street, pct, best } = equities(read, t, list.length);
    const board = boardAt(read, street);
    const multi = list.length > 2;
    const card = { w: 16 * k, h: 22 * k, gap: 2 * k };
    const handCards = 2 * card.w + card.gap;
    ctx.save();
    ctx.globalAlpha *= look.alpha;
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, Math.min(look.radius / 1.5, 16) * k);
    ctx.fillStyle = look.plate;
    ctx.fill();
    ctx.lineWidth = k;
    ctx.strokeStyle = look.text.startsWith('#') ? alpha(look.text, 0.12) : 'rgba(255, 255, 255, 0.12)';
    ctx.stroke();

    const left = rect.x + 9 * k, right = rect.x + rect.w - 9 * k;
    let y = rect.y + 7 * k;
    if (head) {
        const cy = y + 6.5 * k;
        sparkle(ctx, left + 5.5 * k, cy, 5.5 * k, look.accent);
        ctx.font = font(600, 10.5 * k, f.sans);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = look.text;
        ctx.fillText('PokerCreator.ai', left + 16.5 * k, cy);
        y += STRIP.head * k;
    }
    const drawBoard = (x0: number, top: number) => board.forEach((c, i) => {
        drawCard(ctx, c, x0 + i * (card.w + card.gap), top, card.w, card.h, f, { flip: flipAt(read, i, c, t), look });
    });
    if (multi) {
        drawBoard(left, y);
        y += card.h + 6 * k;
    }

    // Each hand: its cards, then its equity over its name; the row spreads them out like the phone's.
    const rowH = 28 * k, cy = y + rowH / 2;
    const label = (i: number) => {
        ctx.font = font(400, 8.5 * k, f.sans);
        return fit(ctx, list[i].label, 52 * k);
    };
    const cols = list.map((_, i) => {
        ctx.font = font(500, 13 * k, f.mono);
        const eq = ctx.measureText(pct[i] != null ? `${Math.round(pct[i]!)}%` : '—').width;
        const nm = (ctx.font = font(400, 8.5 * k, f.sans), ctx.measureText(label(i)).width);
        return Math.max(30 * k, eq, nm);
    });
    const order = plateOrder(read, list.length);
    const widths = [...(multi ? [] : [5 * card.w + 4 * card.gap]), ...order.map((i) => handCards + 5 * k + cols[i])];
    const gap = widths.length > 1 ? (right - left - widths.reduce((a, b) => a + b, 0)) / (widths.length - 1) : 0;
    let x = left;
    if (!multi) {
        drawBoard(x, cy - card.h / 2);
        x += widths[0] + gap;
    }
    plateOrder(read, list.length).forEach((i) => {
        const seat = list[i], p = pct[i];
        ctx.save();
        if (p === 0) ctx.globalAlpha *= 0.4;
        seat.cards.slice(0, 2).forEach((c, j) => drawCard(ctx, c, x + j * (card.w + card.gap), cy - card.h / 2, card.w, card.h, f, { look }));
        const tx = x + handCards + 5 * k;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(500, 13 * k, f.mono);
        ctx.fillStyle = p != null && p === best && best > 0 ? look.win : look.text;
        ctx.fillText(p != null ? `${Math.round(p)}%` : '—', tx, cy + 1 * k);
        ctx.fillStyle = look.muted;
        ctx.fillText((ctx.font = font(400, 8.5 * k, f.sans), label(i)), tx, cy + 11 * k);
        ctx.restore();
        x += cols[i] + handCards + 5 * k + gap;
    });
    ctx.restore();
    return rect;
}

// ── Text ──────────────────────────────────────────────────────────────

interface TextLayout { lines: string[]; size: number; padX: number; padY: number; lineH: number; w: number; h: number; cx: number; cy: number; face: Face }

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

/** A text layer in the style's hook font, wrapped to at most three lines (in capitals when the style says so). */
function layoutText(ctx: Ctx, l: ReelLayer, look: Look, f: Fonts): TextLayout {
    const hook = look.style.hook;
    const face = faceOf(hook.font, f);
    const size = l.size ?? DEFAULT_TEXT_SIZE;
    const padX = size * 0.5, padY = size * 0.34, lineH = size * 1.2;
    const text = (l.text ?? '').trim() || ' ';
    ctx.font = faceFont(face, size);
    const lines = wrap(ctx, hook.caps ? text.toUpperCase() : text, (TEXT_MAX_W - 2 * padX) / face.squeeze);
    const w = Math.min(TEXT_MAX_W, Math.max(...lines.map((s) => ctx.measureText(s).width)) * face.squeeze + 2 * padX);
    const h = lines.length * lineH + 2 * padY;
    return { lines, size, padX, padY, lineH, w, h, cx: (l.x ?? 0.5) * W, cy: (l.y ?? 0.42) * H, face };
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

/**
 * A text layer as the style's hook: in a box (the layer's own colour, else the
 * style's, else — without a style — the creator's primary) at the box's
 * opacity, or with no box and a shadow under the words when the style has
 * none; the whole of it at the hook's opacity.
 */
function drawText(ctx: Ctx, l: ReelLayer, t: number, look: Look, f: Fonts, still: boolean): Rect {
    const hook = look.style.hook;
    const lay = layoutText(ctx, l, look, f);
    const m = motion(l, t, still);
    const box = l.color ?? (look.styled ? hook.bg : look.primary);
    const ink = l.color ? onColor(l.color) : look.styled ? hook.color : onColor(look.primary);
    const rect = { x: lay.cx - lay.w / 2, y: lay.cy - lay.h / 2, w: lay.w, h: lay.h };
    ctx.save();
    ctx.globalAlpha = m.a * clamp01(hook.alpha);
    ctx.translate(lay.cx + m.dx, lay.cy);
    ctx.scale(m.s, m.s);
    ctx.translate(-lay.cx, -lay.cy);
    if (box) {
        const opacity = clamp01(hook.bgOpacity);
        ctx.shadowColor = `rgba(0, 0, 0, ${0.28 * opacity})`;
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 6;
        ctx.beginPath();
        ctx.roundRect(rect.x, rect.y, rect.w, rect.h, Math.min(lay.size * 0.5, rect.h / 2));
        ctx.fillStyle = opacity < 1 ? alpha(box, opacity) : box;
        ctx.fill();
        ctx.shadowColor = 'transparent';
    } else {
        // No box: the phone's shadow under the words (0 2 8 at 3×).
        ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 6;
    }
    ctx.fillStyle = ink;
    ctx.font = faceFont(lay.face, lay.size);
    ctx.textBaseline = 'middle';
    const sq = lay.face.squeeze;
    let chars = Math.floor(lay.lines.join(' ').length * m.typed);
    lay.lines.forEach((line, i) => {
        const shown = line.slice(0, Math.max(0, chars));
        chars -= line.length + 1;
        if (!shown) return;
        // While typing, the line keeps its place: draw from where its full width starts.
        const full = ctx.measureText(line).width * sq;
        ctx.textAlign = shown.length < line.length ? 'left' : 'center';
        const x = shown.length < line.length ? lay.cx - full / 2 : lay.cx;
        fillLine(ctx, shown, x, rect.y + lay.padY + lay.lineH * (i + 0.5), sq);
    });
    ctx.restore();
    return rect;
}

// ── Stamp ─────────────────────────────────────────────────────────────

function stampLayout(ctx: Ctx, l: ReelLayer, f: Fonts): { text: string; rect: Rect } {
    const text = (l.text ?? 'WIN').toUpperCase();
    ctx.font = font(900, 92, f.sans);
    const w = ctx.measureText(text).width + 80, h = 140;
    const cy = (l.y ?? 0.56) * H;
    return { text, rect: { x: (l.x ?? 0.5) * W - w / 2, y: cy - h / 2, w, h } };
}

/** The stamp: without a style, outlined in the creator's secondary colour on dark glass; with one, solid in the style's stamp colours. */
function drawStamp(ctx: Ctx, l: ReelLayer, t: number, look: Look, f: Fonts, still: boolean): Rect {
    const { text, rect } = stampLayout(ctx, l, f);
    const m = motion({ ...l, animation: l.animation ?? 'pop' }, t, still);
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const st = look.style.stamp;
    ctx.save();
    ctx.globalAlpha = m.a * (look.styled ? clamp01(st.alpha) : 1);
    ctx.translate(cx, cy);
    ctx.rotate(-0.12);
    ctx.scale(m.s, m.s);
    ctx.beginPath();
    ctx.roundRect(-rect.w / 2, -rect.h / 2, rect.w, rect.h, 22);
    if (look.styled) {
        ctx.fillStyle = st.bg;
        ctx.fill();
    } else {
        ctx.fillStyle = 'rgba(12, 12, 22, 0.55)';
        ctx.fill();
        ctx.lineWidth = 9;
        ctx.strokeStyle = look.secondary;
        ctx.stroke();
    }
    ctx.fillStyle = look.styled ? st.color : look.secondary;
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
function actionLayout(ctx: Ctx, l: ReelLayer, draft: RenderDraft, f: Fonts): { text: string; rect: Rect } {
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

function drawAction(ctx: Ctx, l: ReelLayer, draft: RenderDraft, t: number, look: Look, f: Fonts, still: boolean): Rect {
    const { text, rect } = actionLayout(ctx, l, draft, f);
    const m = motion({ ...l, animation: l.animation ?? 'pop' }, t, still);
    // Money going in is the accent (the brand's colour without a style); a call or check is the text colour; a fold fades back.
    const loud = !l.move || l.move === 'bet' || l.move === 'raise' || l.move === 'all-in';
    const bg = loud ? look.accent : l.move === 'fold' ? look.plate : look.text;
    const ink = loud ? onColor(look.accent) : l.move === 'fold' ? (look.styled ? look.muted : 'rgba(255, 255, 255, 0.82)') : onColor(look.text);
    ctx.save();
    ctx.globalAlpha = m.a * look.alpha;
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

/** Every picture the reel can show — and, given the profile, its style kit's art and its end card — by URL. */
export function picturesFor(doc: ReelDoc, profile?: RenderProfile): string[] {
    const card = profile && doc.endCard ? cardPictures(profile, cardDesign(doc, profile)) : [];
    const kit = kitOf(doc, profile);
    const art = kit ? kitPictures(doc, kit) : [];
    const table = doc.replay ? replayPictures(doc.replay) : [];
    return [...new Set([...doc.layers.flatMap((l) => (l.kind === 'image' && l.src ? [l.src] : [])), ...art, ...card, ...table])];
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

// ── Style kit pieces ──────────────────────────────────────────────────
//
// The phone's kit-overlay.tsx at 3×: each piece's PNG stretched over its box,
// the hand drawn in code inside the boxes measured on it (card slots, the
// name, the equity bar, a bubble's words).

const KIT_RED = '#D63B2E';
const KIT_BLACK = '#0A0A0A';
const BAR = { lead: '#3FCF5A', mid: '#F2C230', low: '#E8483B' } as const;
/** A playing card's width ÷ height. */
const CARD_ASPECT = 5 / 7;

const isBubble = (p: KitPart | undefined): p is BubbleKind => p === 'check' || p === 'bet' || p === 'allin';

/** The kit art a plates, board or bubble layer is drawn in, once it's loaded; null draws the layer in code. */
function pieceArt(l: ReelLayer, kit: KitDef | null): HTMLImageElement | null {
    if (!kit || !l.kitPart) return null;
    const p = kit.pieces;
    const piece = l.kind === 'players' ? (l.kitPart === 'nameplate' ? p.nameplate : undefined)
        : l.kind === 'runout' ? (l.kitPart === 'board' ? p.board : undefined)
        : (l.kind === 'text' || l.kind === 'action') && isBubble(l.kitPart) ? p[l.kitPart] : undefined;
    return piece?.url ? picture(piece.url) : null;
}

/** The darkest colour of the kit, for words drawn on its light parts. */
function inkOf(kit: KitDef): string {
    const lum = (hex: string) => { const c = rgb(hex); return c ? 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] : Infinity; };
    return [...kit.palette].filter((c) => rgb(c)).sort((a, b) => lum(a) - lum(b))[0] ?? '#1B1F4B';
}

/** A kit piece's box: centred on its x and y, `width` of the frame wide (`w0` px unset), as tall as its art says. */
function kitRect(l: Pick<ReelLayer, 'x' | 'y' | 'width'>, aspect: number, w0: number, y0: number): Rect {
    const w = (l.width ?? w0 / W) * W, h = w * aspect;
    return { x: (l.x ?? 0.5) * W - w / 2, y: (l.y ?? y0) * H - h / 2, w, h };
}

/** The kit's plates, one per player, stacked: unmoved, where the code-drawn ones start. */
function kitPlatesRect(l: Pick<ReelLayer, 'x' | 'y' | 'width'>, kit: KitDef | null, read: ReadResult): Rect {
    const w = (l.width ?? KIT_W.plate / W) * W, h = platesHeight(kit, plateCount(read), w);
    return { x: (l.x ?? 0.5) * W - w / 2, y: l.y != null ? l.y * H - h / 2 : PLATE.top, w, h };
}

/** A box measured on a piece, where that piece is drawn. */
const inside = (b: Box, r: Rect): Rect => ({ x: r.x + b.x * r.w, y: r.y + b.y * r.h, w: b.w * r.w, h: b.h * r.h });

/** `text` cut to fit `maxW` with an ellipsis, in the font already set. */
function fit(ctx: Ctx, text: string, maxW: number): string {
    if (ctx.measureText(text).width <= maxW) return text;
    let s = text;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
}

/**
 * One card slot of a piece: the card, white with rank over suit, or the kit's
 * card back while it isn't out — card-shaped inside the slot whatever its
 * shape, so a near-square slot doesn't squash it.
 */
function drawKitSlot(ctx: Ctx, slot: Rect, card: string | null, back: HTMLImageElement | null, f: Fonts, flip = 1) {
    const ch = Math.min(slot.h * 1.02, (slot.w * 0.98) / CARD_ASPECT), cw = ch * CARD_ASPECT;
    const fw = cw * 0.92, fh = ch * 0.94, r = Math.min(fw, fh) * 0.12;
    const cx = slot.x + slot.w / 2, cy = slot.y + slot.h / 2;
    const x = cx - fw / 2, y = cy - fh / 2;
    ctx.save();
    if (flip < 1) {
        ctx.translate(cx, 0);
        ctx.scale(Math.max(0.02, flip), 1);
        ctx.translate(-cx, 0);
    }
    ctx.beginPath();
    ctx.roundRect(x, y, fw, fh, r);
    if (!card) {
        if (back) {
            ctx.clip();
            drawCover(ctx, back, x, y, fw, fh);
        } else {
            ctx.fillStyle = 'rgba(10, 12, 40, 0.55)';
            ctx.fill();
        }
        ctx.restore();
        return;
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, fw * 0.015);
    ctx.strokeStyle = 'rgba(10, 10, 10, 0.25)';
    ctx.stroke();
    const suit = card.slice(-1);
    const rank = card.slice(0, -1).replace('T', '10');
    const size = Math.min(fh * 0.36, fw * 0.55);
    ctx.fillStyle = suit === '♥' || suit === '♦' ? KIT_RED : KIT_BLACK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(600, rank.length > 1 ? size * 0.82 : size, f.sans);
    ctx.fillText(rank, cx, cy - size * 0.52);
    // U+FE0E keeps ♥ and ♦ from turning into emoji.
    ctx.font = font(400, size, f.sans);
    ctx.fillText(`${suit}︎`, cx, cy + size * 0.55);
    ctx.restore();
}

/** How much of a kit layer shows: its fade when it has one, else all of it (as the code-drawn plates and runout). */
const kitFade = (l: ReelLayer, t: number, still: boolean) => (l.animation ? motion(l, t, still).a : 1);

/**
 * The kit's plates, one per player: hole cards in the slots (the card back
 * while a hand is hidden), the name in the kit's ink, and an equity bar that
 * fills to the street's equity, green for the leader. A hand that lost at the
 * river fades back.
 */
function drawKitPlates(ctx: Ctx, l: ReelLayer, e: Env, t: number, art: HTMLImageElement): Rect {
    const read = e.draft.read!, kit = e.kit!, np = kit.pieces.nameplate!;
    const rect = kitPlatesRect(l, kit, read);
    const list = seats(read, e.draft.doc.players);
    const { street, pct, best } = equities(read, t, list.length);
    const k = rect.w / KIT_W.plate;
    const h1 = rect.w * pieceAspect(kit, 'nameplate', ASPECT.nameplate), gap = PLATE_GAP * k, pad = 18 * k;
    const back = kit.pieces.cardBack?.url ? picture(kit.pieces.cardBack.url) : null;
    const ink = inkOf(kit);
    ctx.save();
    ctx.globalAlpha *= kitFade(l, t, e.still);
    plateOrder(read, list.length).forEach((i, row) => {
        const seat = list[i];
        const r = { x: rect.x, y: rect.y + row * (h1 + gap), w: rect.w, h: h1 };
        const p = pct[i];
        ctx.save();
        if (street === 'river' && p === 0) ctx.globalAlpha *= 0.55;
        ctx.drawImage(art, r.x, r.y, r.w, r.h);
        np.slots.slice(0, 2).forEach((b, j) => drawKitSlot(ctx, inside(b, r), seat.cards[j] ?? null, back, e.f));

        const nb = inside(np.name, r);
        ctx.font = font(700, nb.h * 0.8, e.f.sans);
        ctx.fillStyle = ink;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(fit(ctx, seat.label, nb.w - 2 * pad), nb.x + pad, nb.y + nb.h / 2);

        const bb = inside(np.bar, r);
        const fill = p == null ? 0 : Math.max(0, Math.min(100, p));
        if (fill > 0) {
            const bw = bb.w * 0.96 * (fill / 100), bh = bb.h * 0.72;
            ctx.beginPath();
            ctx.roundRect(bb.x + bb.w * 0.02, bb.y + bb.h * 0.14, bw, bh, Math.min(bh / 2, bw / 2));
            ctx.fillStyle = p === best && fill > 0 ? BAR.lead : fill >= 25 ? BAR.mid : BAR.low;
            ctx.fill();
        }
        ctx.font = font(700, bb.h * 0.95, e.f.sans);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'right';
        ctx.shadowColor = 'rgba(10, 12, 40, 0.9)';
        ctx.shadowBlur = 9;
        ctx.fillText(p != null ? `${Math.round(p)}%` : '—', bb.x + bb.w - pad, bb.y + bb.h / 2);
        ctx.restore();
    });
    ctx.restore();
    return rect;
}

/** The kit's board with the board cards in its five slots, the card back until a street is out. */
function drawKitBoard(ctx: Ctx, l: ReelLayer, e: Env, t: number, art: HTMLImageElement): Rect {
    const read = e.draft.read!, kit = e.kit!;
    const rect = kitRect(l, pieceAspect(kit, 'board', ASPECT.board), KIT_W.board, RUNOUT.cy);
    const board = boardAt(read, streetAt(read, t));
    const back = kit.pieces.cardBack?.url ? picture(kit.pieces.cardBack.url) : null;
    ctx.save();
    ctx.globalAlpha *= kitFade(l, t, e.still);
    ctx.drawImage(art, rect.x, rect.y, rect.w, rect.h);
    (kit.pieces.board?.slots ?? []).slice(0, 5).forEach((b, i) => {
        const c = board[i] ?? null;
        drawKitSlot(ctx, inside(b, rect), c, back, e.f, flipAt(read, i, c, t));
    });
    ctx.restore();
    return rect;
}

/**
 * A kit bubble with its words in capitals, in the style's hook font, as big as
 * fits its box: the longest line across, at most three lines down (a word
 * longer than a line sets the size instead, so it never breaks mid-word). Dark
 * ink on the light check bubble, white on the bet, yellow on the all-in.
 */
function drawBubble(ctx: Ctx, l: ReelLayer, text: string, e: Env, t: number, art: HTMLImageElement): Rect {
    const kit = e.kit!, kind = l.kitPart as BubbleKind, piece = kit.pieces[kind]!;
    const rect = kitRect(l, pieceAspect(kit, kind, ASPECT.bubble), KIT_W.bubble, 0.42);
    const m = motion(l.kind === 'action' ? { ...l, animation: l.animation ?? 'pop' } : l, t, e.still);
    const tb = inside(piece.text, rect);
    const words = text.trim().toUpperCase() || ' ';
    const face = faceOf(e.look.style.hook.font, e.f);
    const guess = Math.min(3, Math.max(1, Math.ceil(words.length / 11)));
    const longest = Math.max(...words.split(/[\s-]+/).map((x) => x.length));
    const first = Math.min(tb.h / (guess * 1.08), tb.w / (Math.max(Math.min(words.length, 11), longest) * 0.56));
    // Shrinks a little rather than cut off, as the phone's adjustsFontSizeToFit does.
    let size = first, lines: string[] = [];
    for (;;) {
        ctx.font = faceFont(face, size);
        lines = wrap(ctx, words, tb.w / face.squeeze, 3);
        const wide = Math.max(...lines.map((s) => ctx.measureText(s).width)) * face.squeeze;
        if ((wide <= tb.w && lines.length * size * 1.02 <= tb.h) || size <= first * 0.6) break;
        size *= 0.92;
    }
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    ctx.save();
    ctx.globalAlpha *= m.a;
    ctx.translate(cx + m.dx, cy);
    ctx.scale(m.s, m.s);
    ctx.translate(-cx, -cy);
    ctx.drawImage(art, rect.x, rect.y, rect.w, rect.h);
    ctx.fillStyle = kind === 'check' ? inkOf(kit) : kind === 'allin' ? '#FFE14A' : '#FFFFFF';
    if (kind !== 'check') {
        ctx.shadowColor = 'rgba(10, 12, 40, 0.95)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 3;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lineH = size * 1.02;
    const top = tb.y + tb.h / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, i) => fillLine(ctx, line, tb.x + tb.w / 2, top + i * lineH, face.squeeze));
    ctx.restore();
    return rect;
}

/** A kit picture — a sticker, the mascot, the card back — whole in its box (no rounded crop), stickers tilted as the phone has them. */
function drawKitImage(ctx: Ctx, l: ReelLayer, e: Env, t: number): Rect {
    const rect = imageRect(l);
    const st = l.sticker ? e.kit?.pieces.stickers?.find((s) => s.name === l.sticker) : undefined;
    const src = l.src ?? st?.url;
    const img = src ? picture(src) : null;
    if (!img) return rect;
    const m = motion({ ...l, animation: l.animation ?? 'fade' }, t, e.still);
    const tilt = l.kitPart === 'sticker' ? ((st?.role === 'lose' ? -10 : -6) * Math.PI) / 180 : 0;
    ctx.save();
    ctx.globalAlpha *= m.a;
    ctx.translate(rect.x + rect.w / 2 + m.dx, rect.y + rect.h / 2);
    ctx.rotate(tilt);
    ctx.scale(m.s, m.s);
    drawContain(ctx, img, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
    ctx.restore();
    return rect;
}

/** The kit art a reel's layers are drawn in, for an export to load before its first frame. */
function kitPictures(doc: ReelDoc, kit: KitDef): string[] {
    const p = kit.pieces;
    const out: (string | undefined)[] = [];
    for (const l of doc.layers) {
        if (!l.kitPart || l.kind === 'audio') continue;
        if (l.kind === 'players') out.push(p.nameplate?.url, p.cardBack?.url);
        else if (l.kind === 'runout') out.push(p.board?.url, p.cardBack?.url);
        else if ((l.kind === 'text' || l.kind === 'action') && isBubble(l.kitPart)) out.push(p[l.kitPart]?.url);
        else if (l.kind === 'image' && !l.src && l.sticker) out.push(p.stickers?.find((s) => s.name === l.sticker)?.url);
    }
    return out.filter((s): s is string => !!s);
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
