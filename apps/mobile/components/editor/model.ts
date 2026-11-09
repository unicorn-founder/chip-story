// components/editor/model.ts
//
// The editor's document: which template is on the canvas, its variant, and
// the layer of text, stickers and GIFs on top. Positions are stored as the
// element's centre in canvas fractions (0..1), so a layout survives a change
// of canvas size, device or format and exports at any resolution.

import { t } from '@/lib/i18n';
import type { EventResult } from '@/services/events';

export type Template = 'story' | 'chart' | 'recap';
export type Format = 'story' | 'post' | 'square';
export const FORMATS: Format[] = ['story', 'post', 'square'];
export type Tool = 'templates' | 'text' | 'stats' | 'stickers' | 'media' | 'gif';

/** Canvas height ÷ width per format. */
export const ASPECT: Record<Format, number> = { story: 16 / 9, post: 5 / 4, square: 1 };
/** Exported pixel size per format. */
export const OUTPUT: Record<Format, { w: number; h: number }> = {
    story: { w: 1080, h: 1920 },
    post: { w: 1080, h: 1350 },
    square: { w: 1080, h: 1080 },
};
export const FORMAT_RATIO: Record<Format, string> = { story: '9:16', post: '4:5', square: '1:1' };
/** "Story 9:16", in the app's language. */
export const FORMAT_LABEL: Record<Format, string> = {
    get story() { return `${t.editor.formats.story} ${FORMAT_RATIO.story}`; },
    get post() { return `${t.editor.formats.post} ${FORMAT_RATIO.post}`; },
    get square() { return `${t.editor.formats.square} ${FORMAT_RATIO.square}`; },
};

/** Stickers and text are laid out for a canvas this wide and scaled to the real one. */
export const BASE_W = 300;

export type StickerTheme = 'ink' | 'paper' | 'violet' | 'lavender';
export type ChartTheme = 'ink' | 'paper' | 'night' | 'violet';
export type StatKey = 'stack' | 'bb' | 'players' | 'avg' | 'chart';
export type StickerKind =
    | 'stack' | 'event' | 'graph' | 'bb' | 'players' | 'strip'
    | 'chips' | 'notes' | 'time' | 'result' | 'badge';
export type TextFont = 'grotesk' | 'serif' | 'mono' | 'marker' | 'bold';

type Placed = {
    id: string;
    /** Centre, as a fraction of canvas width and height. */
    cx: number;
    cy: number;
    scale: number;
    rotation: number;
};

export type TextEl = Placed & { type: 'text'; text: string; font: TextFont; color: string; bg: boolean };
export type GifEl = Placed & { type: 'gif'; uri: string };
export type StickerEl = Placed & { type: 'sticker'; kind: StickerKind; theme: StickerTheme; stats?: StatKey[]; label?: string };
export type El = TextEl | GifEl | StickerEl;

export type Doc = {
    template: Template;
    format: Format;
    elements: El[];
    /** Story: the snapshot whose photo and numbers fill the canvas. */
    snapshotId: string | null;
    /** Story: a photo from the library instead of the snapshot's. */
    photoUri: string | null;
    chartTheme: ChartTheme;
    /** Recap: the stamp, defaulting to the event's recorded result. */
    recapResult: EventResult;
    recapPhotos: number;
    watermark: boolean;
};

export function newId(): string {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function sticker(kind: StickerKind, at: { cx: number; cy: number }, theme: StickerTheme = 'ink', extra: Partial<StickerEl> = {}): StickerEl {
    return { id: newId(), type: 'sticker', kind, theme, scale: 1, rotation: 0, ...at, ...extra };
}

/** Badge texts in the app's language; a badge stores its text, so a saved one keeps the words it was made with. */
export const BADGES: string[] = Object.values(t.editor.badges);
export const STICKER_THEMES: StickerTheme[] = ['ink', 'paper', 'violet', 'lavender'];
export const CHART_THEMES: { key: ChartTheme; label: string }[] = [
    { key: 'ink', get label() { return t.editor.themes.ink; } },
    { key: 'paper', get label() { return t.editor.themes.paper; } },
    { key: 'night', get label() { return t.editor.themes.night; } },
    { key: 'violet', get label() { return t.editor.themes.violet; } },
];
export const TEXT_FONTS: { key: TextFont; label: string }[] = [
    { key: 'grotesk', get label() { return t.editor.fonts.grotesk; } },
    { key: 'serif', get label() { return t.editor.fonts.serif; } },
    { key: 'mono', get label() { return t.editor.fonts.mono; } },
    { key: 'marker', get label() { return t.editor.fonts.marker; } },
    { key: 'bold', get label() { return t.editor.fonts.bold; } },
];
export const TEXT_COLORS = ['#FFFFFF', '#7C5CFF', '#D4E815', '#F5A524', '#FF6B6B', '#11142A'];
