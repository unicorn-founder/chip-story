// GENERATED from apps/web/src/lib/reel/style.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/style.ts
//
// How a hand reel looks, separate from what it shows: the hook's font, size
// and colours; the overlay's background, opacity, text, accent, win colour,
// corner radius and which parts it shows; the stamp's colours. The phone's
// model (apps/mobile/lib/hand/style.ts), the same JSON, so a style made on
// either reads on both. A reel keeps its own copy (ReelDoc.style); editing it
// never changes a saved style. The renderer (render.ts) reads it for the
// hook, the player plates, the runout strip, the action chips and the stamp;
// a style kit (ReelDoc.kitId) draws those in its art instead.
//
// Saved styles ("mine:" ids) live in reel_styles, shared with the phone (components/editor/my-styles.ts).

export type HookFont = 'grotesk' | 'serif' | 'mono' | 'marker' | 'bold';

export interface ReelStyle {
    id: string;
    name: string;
    hook: {
        font: HookFont;
        color: string;
        /** null: no box behind the text, a shadow instead. */
        bg: string | null;
        /** The box's own opacity, 0..1. */
        bgOpacity: number;
        caps: boolean;
        /** The whole hook's opacity, 0..1. */
        alpha: number;
    };
    overlay: {
        bg: string;
        /** Background opacity, 0..1. */
        opacity: number;
        /** The whole element's opacity — cards, text and all — 0..1. */
        alpha: number;
        text: string;
        muted: string;
        /** Your row's outline, the street label, the action chips. */
        accent: string;
        /** The leading equity. */
        win: string;
        radius: number;
        event: boolean;
        location: boolean;
        stacks: boolean;
        pot: boolean;
    };
    stamp: { bg: string; color: string; alpha: number };
}

const base: Omit<ReelStyle, 'id' | 'name'> = {
    hook: { font: 'grotesk', color: '#FFFFFF', bg: '#7C5CFF', bgOpacity: 1, caps: false, alpha: 1 },
    overlay: {
        bg: '#0A0A0A', opacity: 0.86, alpha: 1, text: '#F3F3FA', muted: '#8B8EA8', accent: '#7C5CFF', win: '#34D27B',
        radius: 20, event: true, location: true, stacks: true, pot: true,
    },
    stamp: { bg: '#7C5CFF', color: '#FFFFFF', alpha: 1 },
};

/** Built-in templates. Ids start with "preset:" so they can't be deleted or overwritten. */
export const PRESETS: ReelStyle[] = [
    { id: 'preset:creator', name: 'Poker Creator', ...base },
    {
        id: 'preset:stream', name: 'Stream',
        hook: { ...base.hook, font: 'bold', bg: '#F26B1D', caps: true },
        overlay: { ...base.overlay, bg: '#14161A', opacity: 0.82, accent: '#D4E815', win: '#D4E815', radius: 12 },
        stamp: { ...base.stamp, bg: '#F26B1D' },
    },
    {
        id: 'preset:midnight', name: 'Midnight',
        hook: { ...base.hook, font: 'serif', bg: null },
        overlay: { ...base.overlay, bg: '#000000', opacity: 0.7, muted: '#9A9A9A', accent: '#FFFFFF', win: '#FFFFFF', radius: 8 },
        stamp: { ...base.stamp, bg: '#FFFFFF', color: '#000000' },
    },
    {
        id: 'preset:paper', name: 'Paper',
        hook: { ...base.hook, color: '#11142A', bg: '#FFFFFF', bgOpacity: 0.92 },
        overlay: { ...base.overlay, bg: '#FFFFFF', opacity: 0.94, text: '#11142A', muted: '#6B7088', accent: '#5D3BE7', win: '#16A34A', radius: 16 },
        stamp: { ...base.stamp, bg: '#11142A' },
    },
    {
        id: 'preset:lime', name: 'Felt',
        hook: { ...base.hook, font: 'marker', color: '#0A0A0A', bg: '#D4E815' },
        overlay: { ...base.overlay, bg: '#0F2A1E', opacity: 0.88, muted: '#9FB8A8', accent: '#D4E815', win: '#D4E815', radius: 20 },
        stamp: { ...base.stamp, bg: '#D4E815', color: '#0A0A0A' },
    },
];

export const DEFAULT_STYLE = PRESETS[0];

/** Fills in fields a style saved by an older version doesn't have. */
export function normalizeStyle(s: Partial<ReelStyle> | null | undefined): ReelStyle {
    if (!s) return DEFAULT_STYLE;
    return {
        ...DEFAULT_STYLE, ...s,
        hook: { ...DEFAULT_STYLE.hook, ...s.hook },
        overlay: { ...DEFAULT_STYLE.overlay, ...s.overlay },
        stamp: { ...DEFAULT_STYLE.stamp, ...s.stamp },
    } as ReelStyle;
}

export const SWATCHES = [
    '#FFFFFF', '#F3F3FA', '#8B8EA8', '#0A0A0A', '#14161A', '#0F2A1E',
    '#7C5CFF', '#5D3BE7', '#D4E815', '#34D27B', '#F5A524', '#F26B1D', '#FF6B6B', '#E1306C', '#2AABEE',
];

export const HOOK_FONTS: { id: HookFont; name: string }[] = [
    { id: 'grotesk', name: 'Grotesk' }, { id: 'bold', name: 'Bold' }, { id: 'serif', name: 'Serif' }, { id: 'mono', name: 'Mono' }, { id: 'marker', name: 'Marker' },
];

// ── Colour helpers ────────────────────────────────────────────────────

/** "#7C5CFF" → [124, 92, 255]; falls back to black for anything unreadable. */
function rgb(hex: string): [number, number, number] {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6);
    const n = parseInt(full, 16);
    return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function withAlpha(hex: string, a: number): string {
    const [r, g, b] = rgb(hex);
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`;
}

/** Black or white, whichever reads on this colour. */
export function onColor(hex: string): string {
    const [r, g, b] = rgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#0A0A0A' : '#FFFFFF';
}

export function isHex(s: string): boolean {
    return /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.trim());
}
