// constants/design.ts
//
// Design tokens for Poker Creator. The palette follows Pokerbase: a violet
// accent (#5D3BE7) on near-white surfaces with navy text, green for profit and
// red for loss, plus a dark mode on deep indigo-black. Type is Schibsted
// Grotesk, with Geist Mono for numbers.
//
// Screens read the active palette through useTheme() (hooks/use-theme.tsx).
// `color` and `type` below are the dark values, kept for the screens that
// always render dark (the cameras).

import type { TextStyle } from 'react-native';

export type Palette = {
    canvas: string;
    sunken: string;
    surface: string;
    raised: string;
    overlay: string;
    glass: string;
    borderSubtle: string;
    borderStrong: string;
    text: string;
    textSecondary: string;
    textTertiary: string;
    /** Text and icons on an accent fill. */
    onAccent: string;
    /** The brand violet, as a fill: primary buttons, the capture button, selected states. */
    accent: string;
    accentSoft: string;
    /** The accent as text, icon or outline; lighter in dark mode so it reads on black. */
    accentInk: string;
    /** Money won, stacks up. */
    positive: string;
    positiveSoft: string;
    amber: string;
    amberSoft: string;
    negative: string;
    negativeSoft: string;
    warning: string;
    /** Dividers inside a grouped surface; fainter than borderSubtle. */
    hairline: string;
    /** The segmented control: its track and the selected thumb. */
    segmentTrack: string;
    segmentThumb: string;
};

const dark = {
    canvas: '#0C0C16',
    sunken: '#07070E',
    surface: '#161625',
    raised: '#1F1F33',
    overlay: 'rgba(0,0,0,0.6)',
    glass: 'rgba(12,12,22,0.7)',
    borderSubtle: 'rgba(255,255,255,0.07)',
    borderStrong: 'rgba(255,255,255,0.14)',
    text: '#F3F3FA',
    textSecondary: '#A7A9C0',
    textTertiary: '#6F7290',
    onAccent: '#FFFFFF',
    accent: '#6A4BF0',
    accentSoft: 'rgba(124,92,255,0.18)',
    accentInk: '#A08CFF',
    positive: '#34D27B',
    positiveSoft: 'rgba(52,210,123,0.14)',
    amber: '#F5A524',
    amberSoft: 'rgba(245,165,36,0.16)',
    negative: '#FF6B6B',
    negativeSoft: 'rgba(255,107,107,0.14)',
    warning: '#F5B841',
    hairline: 'rgba(255,255,255,0.06)',
    segmentTrack: '#161625',
    segmentThumb: '#1F1F33',
};

const light = {
    canvas: '#F5F6FA',
    sunken: '#ECEEF4',
    surface: '#FFFFFF',
    raised: '#F1F2F7',
    overlay: 'rgba(15,18,34,0.4)',
    glass: 'rgba(255,255,255,0.8)',
    borderSubtle: 'rgba(15,18,34,0.07)',
    borderStrong: 'rgba(15,18,34,0.13)',
    text: '#11142A',
    textSecondary: '#565B73',
    textTertiary: '#8E93A8',
    onAccent: '#FFFFFF',
    accent: '#5D3BE7',
    accentSoft: 'rgba(93,59,231,0.1)',
    accentInk: '#5D3BE7',
    positive: '#16A34A',
    positiveSoft: 'rgba(22,163,74,0.1)',
    amber: '#F08C00',
    amberSoft: 'rgba(240,140,0,0.12)',
    negative: '#E5484D',
    negativeSoft: 'rgba(229,72,77,0.1)',
    warning: '#D97706',
    hairline: 'rgba(15,18,34,0.07)',
    segmentTrack: '#E7E9EF',
    segmentThumb: '#FFFFFF',
};

export const palettes: Record<'dark' | 'light', Palette> = {
    dark,
    light,
};

/** Dark palette, for screens that have not moved to useTheme() yet. */
export const color = palettes.dark;

/** Chip colours used by illustrations. */
export const chipColor = {
    white: '#EDEBE4',
    red: '#D9443B',
    blue: '#2F6FE0',
    green: '#2E9E5B',
    black: '#26272A',
    purple: '#7E57C2',
    yellow: '#F2C230',
    orange: '#EE7B2F',
    pink: '#E46AA7',
} as const;

/**
 * Font family names, as registered with useFonts in app/_layout.tsx. `serif`
 * and `serifItalic` predate the rebrand; they now point at Schibsted Grotesk
 * so the screens that still name them follow the new type.
 */
export const font = {
    display: 'SchibstedGrotesk_700Bold',
    serif: 'SchibstedGrotesk_700Bold',
    serifItalic: 'SchibstedGrotesk_700Bold',
    sans: 'SchibstedGrotesk_400Regular',
    sansMedium: 'SchibstedGrotesk_500Medium',
    sansSemiBold: 'SchibstedGrotesk_600SemiBold',
    mono: 'GeistMono_400Regular',
    monoMedium: 'GeistMono_500Medium',
} as const;

export const radius = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28, full: 999 } as const;

const t = (fontFamily: string, fontSize: number, lineHeight: number, letterSpacingPct = 0, extra: TextStyle = {}): TextStyle => ({
    fontFamily,
    fontSize,
    lineHeight,
    letterSpacing: (fontSize * letterSpacingPct) / 100,
    ...extra,
});

/** Text styles without a colour; useTheme() adds the palette's text colour. */
export const typeShape = {
    displayXL: t(font.display, 52, 54, -4),
    displayL: t(font.display, 38, 42, -3.5),
    displayM: t(font.display, 30, 34, -3),
    titleL: t(font.sansSemiBold, 22, 28, -2),
    titleM: t(font.sansSemiBold, 17, 22, -1),
    bodyL: t(font.sans, 17, 24, -0.5),
    bodyM: t(font.sans, 15, 21, -0.5),
    bodyS: t(font.sans, 13, 18),
    labelL: t(font.sansSemiBold, 17, 22, -0.5),
    labelM: t(font.sansMedium, 15, 20, -0.5),
    labelS: t(font.sansMedium, 13, 16),
    overline: t(font.monoMedium, 11, 14, 8, { textTransform: 'uppercase' }),
    /** Small sentence-case label: timeline meta, stat captions. */
    caption: t(font.sansMedium, 12, 16),
    /** The stack on Live. */
    numHero: t(font.monoMedium, 64, 68, -5),
    numXL: t(font.monoMedium, 40, 44, -4),
    numL: t(font.monoMedium, 26, 30, -3),
    numM: t(font.monoMedium, 17, 22, -1),
    numS: t(font.mono, 13, 16),
} as const;

export type TypeName = keyof typeof typeShape;
export type TypeScale = Record<TypeName, TextStyle>;

export function typeFor(p: Palette): TypeScale {
    return Object.fromEntries(Object.entries(typeShape).map(([k, v]) => [k, { ...v, color: p.text }])) as TypeScale;
}

/** Dark text styles, for screens that have not moved to useTheme() yet. */
export const type = typeFor(palettes.dark);
