// components/live/stack-area-chart.tsx
//
// The stack chart on Live and Event detail (Figma "v2 · Live — Stats"): a
// smooth line through every stack, a violet wash under it fading to nothing,
// the starting stack as a dashed baseline, and a haloed dot on the latest
// stack. Edge to edge; the caller gives it the full width.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '@/hooks/use-theme';
import { formatNumber } from '@/components/cs/layout';
import { t } from '@/lib/i18n';

const PAD_TOP = 12;
const PAD_BOTTOM = 8;
const PAD_RIGHT = 16;

/** A Catmull-Rom curve through the points, as cubic Béziers. */
function smoothPath(pts: [number, number][]): string {
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${p2[0]} ${p2[1]}`;
    }
    return d;
}

export function StackAreaChart({ values, start, width, height = 140 }: {
    /** Stacks oldest → newest; the first is usually the starting stack. */
    values: number[];
    start: number | null;
    width: number;
    height?: number;
}) {
    const { c } = useTheme();
    if (width <= 0 || values.length === 0) return <View style={{ height }} />;
    const series = values.length === 1 ? [values[0], values[0]] : values;
    const all = start != null ? [...series, start] : series;
    const lo = Math.min(...all), hi = Math.max(...all);
    const span = hi - lo || Math.max(hi, 1);
    const plotW = width - PAD_RIGHT;
    // A flat run sits in the middle rather than on the floor.
    const y = (v: number) => hi === lo
        ? height / 2
        : PAD_TOP + (1 - (v - lo + span * 0.1) / (span * 1.2)) * (height - PAD_TOP - PAD_BOTTOM);
    const pts = series.map((v, i) => [(i / (series.length - 1)) * plotW, y(v)] as [number, number]);
    const line = smoothPath(pts);
    const end = pts[pts.length - 1];
    const baseY = start != null ? y(start) : null;
    return (
        <View style={{ width, height }}>
            <Svg width={width} height={height}>
                <Defs>
                    <LinearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor={c.accent} stopOpacity={0.38} />
                        <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
                    </LinearGradient>
                </Defs>
                <Path d={`${line} L${plotW} ${height} L0 ${height} Z`} fill="url(#wash)" />
                {baseY != null ? (
                    <Line x1={20} x2={width - 20} y1={baseY} y2={baseY} stroke={c.borderStrong} strokeWidth={1} strokeDasharray="3 4" />
                ) : null}
                <Path d={line} fill="none" stroke={c.accentInk} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                <Circle cx={end[0]} cy={end[1]} r={11} fill={c.accentInk} opacity={0.22} />
                <Circle cx={end[0]} cy={end[1]} r={4.5} fill={c.accentInk} />
            </Svg>
            {baseY != null && start != null ? (
                <Text style={[styles.baseLabel, { top: baseY + 5, color: c.textTertiary }]}>{t.events.chartStart(formatNumber(start))}</Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    baseLabel: { position: 'absolute', right: 20, fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12, lineHeight: 16 },
});
