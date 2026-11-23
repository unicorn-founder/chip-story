// src/components/brand/brand.ts
//
// The brand kit's rules, shared by the page, its dialogs, Settings and the save
// action: what a profile change may contain, the slider stops, the end card
// names, the built-in styles, and how a reel_kits row reads in the browser.
// Mirrors the phone (apps/mobile/lib/hand/creator.ts, density.ts,
// autosound.ts, kits.ts). No server imports: client components use it too.

import type { CreatorProfile, EndCardLayout, Kit } from '@/lib/data/profile';
import { readPieces } from '@/lib/reel/kit';

/** What a save may change; every field optional, as Settings saves a few at a time. */
export type ProfilePatch = Partial<Omit<CreatorProfile, 'saved'>>;

export type SaveResult = { ok: true } | { ok: false; error: string; missingTable?: boolean };

/** "@ felix " → "felix" (apps/mobile/lib/hand/creator.ts cleanHandle). */
export function cleanHandle(s: string): string {
    return s.trim().replace(/^@+/, '').replace(/\s+/g, '');
}

export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

/** "5d3be7" / "#5d3be7" → "#5D3BE7"; null when it isn't a colour yet. */
export function normalizeHex(s: string): string | null {
    const v = s.trim().startsWith('#') ? s.trim() : `#${s.trim()}`;
    return isHex(v) ? v.toUpperCase() : null;
}

/** Black or white, whichever reads on `hex` (the phone's onColor). */
export function onColor(hex: string): string {
    if (!isHex(hex)) return '#FFFFFF';
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#11142A' : '#FFFFFF';
}

/** How busy: the phone's stops (lib/hand/density.ts) and what each keeps. */
export const DENSITY_STOPS = [
    { value: 0.2, label: 'Clean', hint: 'Board and the hands. Callouts, stickers and extras stay off.' },
    { value: 0.5, label: 'Balanced', hint: 'Board, hands and the big moments. Extra bursts, stickers and cutaways stay off.' },
    { value: 1, label: 'Loud', hint: 'Everything the style has: every callout, card backs and both stickers.' },
] as const;

/** Sound effects: the phone's stops (lib/hand/autosound.ts). */
export const SOUND_STOPS = [
    { value: 0, label: 'Off' },
    { value: 0.35, label: 'Subtle' },
    { value: 0.6, label: 'Balanced' },
    { value: 1, label: 'Loud' },
] as const;

export function nearestStop<T extends { value: number }>(stops: readonly T[], v: number): T {
    return stops.reduce((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a));
}

export const END_CARD_NAME: Record<EndCardLayout, string> = {
    spotlight: 'Spotlight', black: 'Black', brand: 'Brand', gradient: 'Gradient', card: 'Card', lower: 'Lower', poster: 'Poster', split: 'Split', neon: 'Neon',
};

/** The nine layouts in the order the brand kit shows them (lib/data/profile.ts END_CARDS, which is server-only). */
export const END_CARD_ORDER = Object.keys(END_CARD_NAME) as EndCardLayout[];

/** Colour pairs to start from (Figma "Web · Brand kit" → Colours). */
export const SUGGESTED_PAIRS: [string, string][] = [
    ['#5D3BE7', '#F26B1D'],
    ['#11142A', '#D4E21A'],
    ['#B91C1C', '#F5C242'],
    ['#0EA5E9', '#F43F5E'],
];

/**
 * The reel styles that ship with the app (apps/mobile/lib/hand/style.ts
 * PRESETS). A profile only stores a kit id, so picking one of these stores
 * none (kit_id null); which of the three was picked is remembered in this
 * browser under BUILT_IN_KEY.
 */
export const BUILT_IN_STYLES = [
    { name: 'Poker Creator', word: 'All-in.', bg: 'linear-gradient(180deg, #23263F, #0C0D16)', plate: 'rgba(10, 10, 10, 0.86)', radius: 14, win: '#34D27B' },
    { name: 'Stream', word: 'LIVE', bg: 'linear-gradient(180deg, #3B0E6B, #0E7490)', plate: 'rgba(20, 22, 26, 0.82)', radius: 8, win: '#D4E815' },
    { name: 'Midnight', word: 'All-in.', bg: 'linear-gradient(180deg, #0B0C12, #1E2433)', plate: 'rgba(0, 0, 0, 0.7)', radius: 6, win: '#FFFFFF' },
] as const;
export type BuiltInStyle = (typeof BUILT_IN_STYLES)[number];
export const BUILT_IN_KEY = 'pc.brand.builtInStyle';

/** The nine pieces of a kit as the Create a style dialog shows them (backend lib/kits/prompts.ts PIECES, less the mascot). */
export const KIT_PIECES = [
    { key: 'board', label: 'Board' },
    { key: 'nameplate', label: 'Player plate' },
    { key: 'check', label: 'Check' },
    { key: 'bet', label: 'Bet' },
    { key: 'allin', label: 'All in' },
    { key: 'cardBack', label: 'Card back' },
    { key: 'cutaway', label: 'Cutaway' },
    { key: 'stickers', label: 'Stickers' },
    { key: 'endcard', label: 'End card' },
] as const;

/**
 * A reel_kits row as listKits returns it (lib/data/profile.ts), for rows the
 * browser polls. Stickers are a list in the row; the first one stands for them.
 */
export function kitFromRow(k: Record<string, unknown>): Kit {
    const raw = (k.pieces ?? {}) as Record<string, unknown>;
    const pieces: Record<string, string> = {};
    for (const [name, v] of Object.entries(raw)) {
        const url = typeof v === 'string' ? v : Array.isArray(v) ? (v[0] as { url?: string } | undefined)?.url : (v as { url?: string } | null)?.url;
        if (url) pieces[name] = url;
    }
    return {
        id: String(k.id), name: (k.name as string | null) ?? 'Your style', prompt: (k.prompt as string | null) ?? '',
        status: k.status as Kit['status'], progress: (k.progress as Kit['progress']) ?? null, pieces,
        error: (k.error as string | null) ?? null, createdAt: String(k.created_at ?? ''),
    };
}

/** The columns kitWithDef reads: kitFromRow's and the palette. */
export const KIT_COLUMNS = 'id, name, prompt, status, progress, pieces, palette, error, created_at';

/** A polled row with what a reel is drawn in (Kit.def), as listKits builds it: for a kit the editor puts on a reel once it's drawn. */
export function kitWithDef(k: Record<string, unknown>): Kit {
    const kit = kitFromRow(k);
    return { ...kit, def: { id: kit.id, name: kit.name, palette: Array.isArray(k.palette) ? (k.palette as string[]) : [], pieces: readPieces(k.pieces) } };
}

/** How many of the nine pieces have arrived. */
export const piecesDone = (kit: Kit) => KIT_PIECES.filter((p) => kit.pieces[p.key]).length;
