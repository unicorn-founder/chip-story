// constants/design.ts
//
// Tokens for the redesign ("night felt, lime spots, lamp light"). They mirror
// the variables and text styles in the Figma file "Chips Story — App Redesign"
// (Foundations page), so a value changed there should be changed here too.
//
// The older screens still carry their own per-file palettes; new and redesigned
// screens read from here.

import type { TextStyle } from 'react-native';

export const color = {
    canvas: '#0B0E0C',
    sunken: '#060807',
    surface: '#121714',
    raised: '#1A211C',
    overlay: 'rgba(0,0,0,0.6)',
    glass: 'rgba(6,8,7,0.62)',
    borderSubtle: 'rgba(255,255,255,0.07)',
    borderStrong: 'rgba(255,255,255,0.14)',
    text: '#F2F1EA',
    textSecondary: '#A2A99F',
    textTertiary: '#6A726A',
    onAccent: '#0B0E0C',
    lime: '#D4E815',
    limeSoft: 'rgba(212,232,21,0.12)',
    amber: '#E8A44A',
    amberSoft: 'rgba(232,164,74,0.14)',
    negative: '#FF6B5E',
    negativeSoft: 'rgba(255,107,94,0.12)',
    warning: '#F5B841',
} as const;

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

/** Font family names, as registered with useFonts in app/_layout.tsx. */
export const font = {
    serif: 'InstrumentSerif_400Regular',
    serifItalic: 'InstrumentSerif_400Regular_Italic',
    sans: 'Geist_400Regular',
    sansMedium: 'Geist_500Medium',
    sansSemiBold: 'Geist_600SemiBold',
    mono: 'GeistMono_400Regular',
    monoMedium: 'GeistMono_500Medium',
} as const;

export const radius = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28, full: 999 } as const;

const t = (fontFamily: string, fontSize: number, lineHeight: number, letterSpacingPct = 0, extra: TextStyle = {}): TextStyle => ({
    fontFamily,
    fontSize,
    lineHeight,
    letterSpacing: (fontSize * letterSpacingPct) / 100,
    color: color.text,
    ...extra,
});

/** Text styles — same names as the Figma text styles. */
export const type = {
    displayXL: t(font.serif, 60, 60, -2),
    displayL: t(font.serif, 44, 46, -1.5),
    displayM: t(font.serif, 34, 38, -1),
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
