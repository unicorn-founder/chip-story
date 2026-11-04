// constants/design.ts
//
// Design tokens for Poker Creator. The palette follows the landing page
// (apps/landing/src/app/globals.css): neutral blacks and greys with lime as
// the only accent, in a dark and a light mode. Type is Schibsted Grotesk, with
// Geist Mono for numbers.
//
// Screens read the active palette through useTheme() (hooks/use-theme.tsx).
// `color` and `type` below are the dark values, kept for the screens that have
// not been redesigned yet and always render dark (the scan flow, the editor).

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
    onAccent: string;
    lime: string;
    limeSoft: string;
    /** Lime used as text, icon or outline. Same as lime in dark; deep olive in light, where lime on white is unreadable. */
    accentInk: string;
    amber: string;
    amberSoft: string;
    negative: string;
    negativeSoft: string;
    warning: string;
};

export const palettes: Record<'dark' | 'light', Palette> = {
    dark: {
        canvas: '#0A0A0A',
        sunken: '#050505',
        surface: '#121212',
        raised: '#1A1A1A',
        overlay: 'rgba(0,0,0,0.6)',
        glass: 'rgba(10,10,10,0.62)',
        borderSubtle: 'rgba(255,255,255,0.07)',
        borderStrong: 'rgba(255,255,255,0.14)',
        text: '#F5F5F5',
        textSecondary: '#A3A3A3',
        textTertiary: '#6E6E6E',
        onAccent: '#0A0A0A',
        lime: '#D4E815',
        limeSoft: 'rgba(212,232,21,0.12)',
        accentInk: '#D4E815',
        amber: '#E8A44A',
        amberSoft: 'rgba(232,164,74,0.14)',
        negative: '#FF6B5E',
        negativeSoft: 'rgba(255,107,94,0.12)',
        warning: '#F5B841',
    },
    light: {
        canvas: '#FAFAFA',
        sunken: '#F2F2F2',
        surface: '#FFFFFF',
        raised: '#F5F5F5',
        overlay: 'rgba(0,0,0,0.35)',
        glass: 'rgba(255,255,255,0.72)',
        borderSubtle: 'rgba(0,0,0,0.08)',
        borderStrong: 'rgba(0,0,0,0.14)',
        text: '#0A0A0A',
        textSecondary: '#525252',
        textTertiary: '#8A8A8A',
        onAccent: '#0A0A0A',
        lime: '#D4E815',
        limeSoft: 'rgba(116,132,0,0.12)',
        accentInk: '#5C6900',
        amber: '#B86A12',
        amberSoft: 'rgba(232,164,74,0.2)',
        negative: '#D63B2E',
        negativeSoft: 'rgba(214,59,46,0.1)',
        warning: '#C98A0E',
    },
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
