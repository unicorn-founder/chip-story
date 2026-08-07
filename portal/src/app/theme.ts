// src/app/theme.ts
//
// Colour tokens for the portal, matching the marketing site in app/page.tsx.
// Kept as a plain object rather than Tailwind classes because the landing page
// already styles inline this way, and one consistent approach beats two.

export const COLORS = {
    bg: '#0B0E0F',
    bgCard: '#131819',
    bgCardHover: '#1a1f21',
    bgInput: 'rgba(255,255,255,0.03)',
    border: '#1f2729',
    borderHover: '#2a3634',
    green: '#1B8C5A',
    greenLight: '#22B573',
    greenDim: '#15704A',
    greenGlow: 'rgba(27, 140, 90, 0.15)',
    gold: '#C9A84C',
    goldDim: 'rgba(201, 168, 76, 0.12)',
    red: '#D44B4B',
    redDim: 'rgba(212, 75, 75, 0.12)',
    white: '#E8EAE9',
    grey: '#7A8584',
    greyLight: '#9EAAA8',
    greyDark: '#3a4544',
} as const;

export const FONT_STACK = "'Outfit', 'Sora', system-ui, sans-serif";
export const MONO_STACK = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, monospace";

/** Compact number formatting for the usage tiles. */
export function formatCount(n: number): string {
    if (n < 1000) return String(n);
    if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
    return `${(n / 1_000_000).toFixed(1)}M`;
}

export function formatDateTime(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}
