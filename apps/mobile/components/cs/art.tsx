// components/cs/art.tsx
//
// Small illustrative pieces of the redesign: the top-down poker chip, the soft
// lamp-light glow, and the lime corner brackets used to frame a shot.

import React from 'react';
import { View, type ViewStyle, type StyleProp } from 'react-native';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { chipColor, palettes } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';

/** A top-down poker chip: base colour, six edge spots, a dashed inlay ring. */
export function PokerChip({ size = 40, base = chipColor.red, spots = '#F2F1EA', style }: {
    size?: number;
    base?: string;
    spots?: string;
    style?: StyleProp<ViewStyle>;
}) {
    const edge = size * 0.125;
    const r = size / 2 - edge / 2;
    const dash = (2 * Math.PI * r) / 12;
    const inlay = size * 0.3;
    return (
        <View style={[{ width: size, height: size }, style]}>
            <Svg width={size} height={size}>
                <Defs>
                    <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.18} />
                        <Stop offset="1" stopColor="#000000" stopOpacity={0.25} />
                    </LinearGradient>
                </Defs>
                <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={base} />
                <Circle cx={size / 2} cy={size / 2} r={r} stroke={spots} strokeWidth={edge} strokeDasharray={`${dash} ${dash}`} fill="none" />
                <Circle cx={size / 2} cy={size / 2} r={inlay} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={size * 0.03} strokeDasharray={`${size * 0.05} ${size * 0.05}`} fill="none" />
                <Circle cx={size / 2} cy={size / 2} r={size / 2} fill="url(#shade)" />
            </Svg>
        </View>
    );
}

/** The brand chip: dark felt with lime spots, as on the app icon — the same in light mode. */
export function BrandChip({ size = 24, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
    return <PokerChip size={size} base={palettes.dark.raised} spots={palettes.dark.accent} style={style} />;
}

/** A soft radial glow — the table-lamp light behind headlines and cards. */
export function Glow({ width, height, tint, opacity = 0.3, style }: {
    width: number;
    height: number;
    tint?: string;
    opacity?: number;
    style?: StyleProp<ViewStyle>;
}) {
    const { c } = useTheme();
    const color = tint ?? c.amber;
    return (
        <View pointerEvents="none" style={[{ position: 'absolute', width, height }, style]}>
            <Svg width={width} height={height}>
                <Defs>
                    <RadialGradient id="glow" cx="50%" cy="50%" rx="50%" ry="50%">
                        <Stop offset="0" stopColor={color} stopOpacity={opacity} />
                        <Stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} />
                        <Stop offset="1" stopColor={color} stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} fill="url(#glow)" />
            </Svg>
        </View>
    );
}

/** Rounded corner brackets that frame a subject, as in the camera guides. */
export function FrameBrackets({ width, height, tint, arm = 24, stroke = 3, style }: {
    width: number;
    height: number;
    tint?: string;
    arm?: number;
    stroke?: number;
    style?: StyleProp<ViewStyle>;
}) {
    const { c } = useTheme();
    const color = tint ?? c.accentInk;
    const s = stroke / 2;
    const r = 8;
    const w = width - s;
    const h = height - s;
    const d = [
        `M${s} ${arm}V${s + r}a${r} ${r} 0 0 1 ${r} -${r}H${arm}`,
        `M${w - arm} ${s}H${w - r}a${r} ${r} 0 0 1 ${r} ${r}V${arm}`,
        `M${w} ${h - arm}V${h - r}a${r} ${r} 0 0 1 -${r} ${r}H${w - arm}`,
        `M${arm} ${h}H${s + r}a${r} ${r} 0 0 1 -${r} -${r}V${h - arm}`,
    ];
    return (
        <View pointerEvents="none" style={[{ width, height }, style]}>
            <Svg width={width} height={height}>
                {d.map((p) => <Path key={p} d={p} stroke={color} strokeWidth={stroke} strokeLinecap="round" fill="none" />)}
            </Svg>
        </View>
    );
}
