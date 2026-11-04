// components/cs/sparkline.tsx
//
// A smoothed stack line with a soft fill under it, for the Live stack card and
// event rows. Values are plotted evenly spaced, oldest first.

import React from 'react';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '@/hooks/use-theme';

export function Sparkline({ values, width, height, strokeWidth = 2.5 }: {
    values: number[];
    width: number;
    height: number;
    strokeWidth?: number;
}) {
    const { c } = useTheme();
    if (values.length < 2 || width <= 0) return null;
    const min = Math.min(...values), max = Math.max(...values);
    const span = max - min || 1;
    const pad = strokeWidth + 2;
    const pts = values.map((v, i) => [
        (i / (values.length - 1)) * width,
        pad + (1 - (v - min) / span) * (height - pad * 2),
    ]);
    // Catmull-Rom → cubic Bézier, so the line reads as a trend rather than a zigzag.
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
    }
    const area = `${d} L${width},${height} L0,${height} Z`;
    return (
        <Svg width={width} height={height}>
            <Defs>
                <LinearGradient id="spark" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={c.accent} stopOpacity={0.28} />
                    <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
                </LinearGradient>
            </Defs>
            <Path d={area} fill="url(#spark)" />
            <Path d={d} fill="none" stroke={c.accentInk} strokeWidth={strokeWidth} strokeLinecap="round" />
        </Svg>
    );
}
