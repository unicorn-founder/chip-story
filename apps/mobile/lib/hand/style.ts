// lib/hand/style.ts
//
// How a hand reel looks, separate from what it shows: the hook's font, size
// and colours; the overlay's background, opacity, text, accent, win colour,
// corner radius and which parts it shows; the stamp's colours. A style is
// plain JSON, so built-in presets, a user's saved styles and (later) styles
// synced or shared through the backend are all the same shape.
//
// Saved styles live on the phone (AsyncStorage). The style applied or saved
// last becomes the default for the next reel.

import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { t } from '@/lib/i18n';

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
        /** Your row's outline, the street label, the location bar, the action chips. */
        accent: string;
        /** The leading equity and winning chips. */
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

/**
 * Built-in templates. Ids start with "preset:" so they can't be deleted or
 * overwritten. Named in the app's language, except the brand's own.
 */
export const PRESETS: ReelStyle[] = [
    { id: 'preset:creator', name: 'Poker Creator', ...base },
    {
        id: 'preset:stream', get name() { return t.reel.styles.stream; },
        hook: { ...base.hook, font: 'bold', bg: '#F26B1D', caps: true },
        overlay: { ...base.overlay, bg: '#14161A', opacity: 0.82, accent: '#D4E815', win: '#D4E815', radius: 12 },
        stamp: { ...base.stamp, bg: '#F26B1D' },
    },
    {
        id: 'preset:midnight', get name() { return t.reel.styles.midnight; },
        hook: { ...base.hook, font: 'serif', bg: null },
        overlay: { ...base.overlay, bg: '#000000', opacity: 0.7, muted: '#9A9A9A', accent: '#FFFFFF', win: '#FFFFFF', radius: 8 },
        stamp: { ...base.stamp, bg: '#FFFFFF', color: '#000000' },
    },
    {
        id: 'preset:paper', get name() { return t.reel.styles.paper; },
        hook: { ...base.hook, color: '#11142A', bg: '#FFFFFF', bgOpacity: 0.92 },
        overlay: { ...base.overlay, bg: '#FFFFFF', opacity: 0.94, text: '#11142A', muted: '#6B7088', accent: '#5D3BE7', win: '#16A34A', radius: 16 },
        stamp: { ...base.stamp, bg: '#11142A' },
    },
    {
        id: 'preset:lime', get name() { return t.reel.styles.felt; },
        hook: { ...base.hook, font: 'marker', color: '#0A0A0A', bg: '#D4E815' },
        overlay: { ...base.overlay, bg: '#0F2A1E', opacity: 0.88, muted: '#9FB8A8', accent: '#D4E815', win: '#D4E815', radius: 20 },
        stamp: { ...base.stamp, bg: '#D4E815', color: '#0A0A0A' },
    },
];

export const DEFAULT_STYLE = PRESETS[0];

/** Fills in fields a style saved by an older version doesn't have. */
export function normalizeStyle(s: ReelStyle): ReelStyle {
    return {
        ...DEFAULT_STYLE, ...s,
        hook: { ...DEFAULT_STYLE.hook, ...s.hook },
        overlay: { ...DEFAULT_STYLE.overlay, ...s.overlay },
        stamp: { ...DEFAULT_STYLE.stamp, ...s.stamp },
    };
}

export const SWATCHES = [
    '#FFFFFF', '#F3F3FA', '#8B8EA8', '#0A0A0A', '#14161A', '#0F2A1E',
    '#7C5CFF', '#5D3BE7', '#D4E815', '#34D27B', '#F5A524', '#F26B1D', '#FF6B6B', '#E1306C', '#2AABEE',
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

export function normalizeHex(s: string): string {
    const h = s.trim().replace('#', '');
    return `#${(h.length === 3 ? h.split('').map((x) => x + x).join('') : h).toUpperCase()}`;
}

// ── Saved styles ──────────────────────────────────────────────────────

const MINE_KEY = 'reel_styles_v1';
const DEFAULT_KEY = 'reel_style_default_v1';

let mine: ReelStyle[] = [];
let preferred: ReelStyle = DEFAULT_STYLE;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

void AsyncStorage.multiGet([MINE_KEY, DEFAULT_KEY]).then(([[, m], [, d]]) => {
    if (m) mine = (JSON.parse(m) as ReelStyle[]).map(normalizeStyle);
    if (d) preferred = normalizeStyle(JSON.parse(d) as ReelStyle);
    emit();
}).catch(() => {});

const persist = () => {
    void AsyncStorage.multiSet([[MINE_KEY, JSON.stringify(mine)], [DEFAULT_KEY, JSON.stringify(preferred)]]).catch(() => {});
};

/** The style new reels start with: whatever was applied or saved last. */
export function preferredStyle(): ReelStyle {
    return preferred;
}

export function setPreferredStyle(s: ReelStyle) {
    preferred = s;
    persist();
    emit();
}

/** Saves the style under a name and makes it the default. Same name overwrites. */
export function saveMyStyle(style: ReelStyle, name: string): ReelStyle {
    const existing = mine.find((x) => x.name.toLowerCase() === name.toLowerCase());
    const saved: ReelStyle = { ...style, id: existing?.id ?? `mine:${Date.now().toString(36)}`, name };
    mine = existing ? mine.map((x) => (x.id === existing.id ? saved : x)) : [...mine, saved];
    preferred = saved;
    persist();
    emit();
    return saved;
}

export function deleteMyStyle(id: string) {
    mine = mine.filter((x) => x.id !== id);
    if (preferred.id === id) preferred = DEFAULT_STYLE;
    persist();
    emit();
}

const snapshot = () => mine;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The creator's own styles, for code outside React (the hand chat). */
export function myStyles(): ReelStyle[] {
    return mine;
}

export function useMyStyles(): ReelStyle[] {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
