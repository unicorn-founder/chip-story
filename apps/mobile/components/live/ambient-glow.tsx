// components/live/ambient-glow.tsx
//
// The soft violet wash behind the top of Live, Events and Profile (Figma v2):
// a radial gradient centred above the screen. Fainter in light mode.

import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '@/hooks/use-theme';

export function AmbientGlow({ strength = 1 }: { strength?: number }) {
    const { width } = useWindowDimensions();
    const { c, scheme } = useTheme();
    const opacity = (scheme === 'light' ? 0.16 : 0.32) * strength;
    const w = width * 1.75, h = 560;
    return (
        <Svg pointerEvents="none" width={w} height={h} style={[styles.glow, { left: -(w - width) / 2 }]}>
            <Defs>
                <RadialGradient id="glow" cx="50%" cy="50%" rx="50%" ry="50%">
                    <Stop offset="0" stopColor={c.accent} stopOpacity={opacity} />
                    <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
                </RadialGradient>
            </Defs>
            <Rect width={w} height={h} fill="url(#glow)" />
        </Svg>
    );
}

const styles = StyleSheet.create({
    glow: { position: 'absolute', top: -320 },
});
