// components/hand/equity-text.tsx
//
// An equity percentage on the reel, animating the way the creator picked
// (lib/hand/motion.ts) while it changes: shared by the runout card and strip
// (reel-overlay.tsx) and a style kit's player plates (kit-overlay.tsx).

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import type { OverlayRow } from '@/lib/hand/timeline';
import type { EquityAnim } from '@/lib/hand/motion';

/** The equity a row shows right now, mid-animation too: the leader's colour follows it. */
export function shown(r: OverlayRow, mode: EquityAnim): number {
    if (r.equity === null) return -1;
    if (!r.change || mode === 'none') return r.equity;
    const { from, p } = r.change;
    return mode === 'count' ? Math.round(from + (r.equity - from) * p) : p < 0.5 ? from : r.equity;
}

/**
 * An equity, animating from `change.from` while it changes: counting with a
 * small pop, rolling like an odometer, popping in, or cross-fading.
 */
export function Equity({ value, change, mode, style, color, lineH }: {
    value: number; change?: OverlayRow['change']; mode: EquityAnim; style: StyleProp<TextStyle>; color: string; lineH: number;
}) {
    const base = [style, { color }];
    if (!change || mode === 'none') return <Text style={base}>{value}%</Text>;
    const { from, p } = change;
    if (mode === 'count') {
        return <Text style={[base, { transform: [{ scale: 1 + 0.18 * (1 - p) }] }]}>{Math.round(from + (value - from) * p)}%</Text>;
    }
    if (mode === 'pop') {
        return <Text style={[base, { opacity: Math.min(1, 0.25 + p), transform: [{ scale: 1 + 0.4 * (1 - p) }] }]}>{value}%</Text>;
    }
    const line = { lineHeight: lineH };
    if (mode === 'fade') {
        return (
            <View>
                <Text style={[base, line, { opacity: p }]}>{value}%</Text>
                <Text style={[base, line, styles.under, { opacity: 1 - p }]}>{from}%</Text>
            </View>
        );
    }
    // Roll: the old number slides up and out as the new one comes up from below.
    const up = value >= from ? 1 : -1;
    return (
        <View style={{ height: lineH, overflow: 'hidden' }}>
            <Text style={[base, line, { transform: [{ translateY: up * lineH * (1 - p) }] }]}>{value}%</Text>
            <Text style={[base, line, styles.under, { transform: [{ translateY: -up * lineH * p }] }]}>{from}%</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    under: { position: 'absolute', left: 0, right: 0, top: 0 },
});
