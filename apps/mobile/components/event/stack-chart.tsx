// components/event/stack-chart.tsx
//
// The stack chart of Event detail — timeline (Figma 51:420 / light 63:2326):
// a smoothed lime line with a soft fill, a dashed line at the starting stack,
// a dot per stack update, a ring on the peak and a filled dot on the latest.

import React from 'react';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '@/hooks/use-theme';

const PAD = { top: 14, bottom: 10, x: 8 };

function smooth(pts: [number, number][]): string {
    let d = `M${pts[0][0]},${pts[0][1]}`;
    if (pts.length === 2) return `${d} L${pts[1][0]},${pts[1][1]}`;
    // Catmull-Rom → cubic Bézier, so the line reads as a trend rather than a zigzag.
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    return d;
}

/**
 * `values` are the stack updates oldest first. `start` is drawn as the
 * dashed baseline and, with `leadIn`, as the line's first point.
 */
export function StackChart({ values, start, leadIn = false, width, height = 150 }: {
    values: number[];
    start: number | null;
    leadIn?: boolean;
    width: number;
    height?: number;
}) {
    const { c } = useTheme();
    if (width <= 0 || values.length === 0) return null;
    const series = leadIn && start != null ? [start, ...values] : values;
    const offset = series.length - values.length;
    const all = start != null ? [...series, start] : series;
    const min = Math.min(...all), max = Math.max(...all);
    const span = max - min || Math.max(max, 1);
    const lo = max === min ? min - span / 2 : min;
    const y = (v: number) => PAD.top + (1 - (v - lo) / span) * (height - PAD.top - PAD.bottom);
    const x = (i: number) => (series.length === 1 ? width / 2 : PAD.x + (i / (series.length - 1)) * (width - PAD.x * 2));
    const pts = series.map((v, i) => [x(i), y(v)] as [number, number]);
    const peak = values.indexOf(Math.max(...values)) + offset;
    const lastI = pts.length - 1;
    const line = pts.length > 1 ? smooth(pts) : null;

    return (
        <Svg width={width} height={height}>
            <Defs>
                <LinearGradient id="stack-fill" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={c.accent} stopOpacity={0.24} />
                    <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
                </LinearGradient>
            </Defs>
            {start != null ? (
                <Line x1={0} x2={width} y1={y(start)} y2={y(start)} stroke={c.borderStrong} strokeWidth={1} strokeDasharray="3 5" />
            ) : null}
            {line ? (
                <>
                    <Path d={`${line} L${pts[lastI][0]},${height} L${pts[0][0]},${height} Z`} fill="url(#stack-fill)" />
                    <Path d={line} fill="none" stroke={c.accentInk} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                </>
            ) : null}
            {pts.map(([px, py], i) => {
                if (i < offset || i === lastI || i === peak) return null;
                return <Circle key={i} cx={px} cy={py} r={2.5} fill={c.accentInk} />;
            })}
            {peak !== lastI ? (
                <Circle cx={pts[peak][0]} cy={pts[peak][1]} r={5} fill={c.surface} stroke={c.accentInk} strokeWidth={2} />
            ) : null}
            <Circle cx={pts[lastI][0]} cy={pts[lastI][1]} r={9} fill={c.accent} opacity={0.2} />
            <Circle cx={pts[lastI][0]} cy={pts[lastI][1]} r={4.5} fill={c.accentInk} />
        </Svg>
    );
}
