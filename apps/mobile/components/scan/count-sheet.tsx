// components/scan/count-sheet.tsx
//
// The bottom sheet the processing screen raises over the captured photo
// (Figma "v2 · Counting" and "v2 · Count error"), with the step list the
// counting state walks through. Follows the app theme, unlike the camera.

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { radius } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import type { Palette } from '@/constants/design';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';

/** Bottom sheet that slides up once on mount. */
export function ScanSheet({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    const insets = useSafeAreaInsets();
    const s = useStyles(makeStyles);
    const slide = useRef(new Animated.Value(1)).current;
    useEffect(() => {
        Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 3 }).start();
    }, [slide]);
    return (
        <Animated.View
            style={[
                s.sheet,
                { paddingBottom: insets.bottom + 16 },
                { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 500] }) }] },
                style,
            ]}
        >
            <SheetGrabber />
            {children}
        </Animated.View>
    );
}

export type StepStatus = 'done' | 'active' | 'pending';

/** One line of the counting checklist: lime tick, spinning dashed ring, or an empty ring. */
export function ProgressStep({ label, status }: { label: string; status: StepStatus }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <View style={s.step}>
            {status === 'done' ? (
                <View style={[s.stepDot, { backgroundColor: c.accent }]}>
                    <Icon name="check" size={14} color={c.onAccent} />
                </View>
            ) : status === 'active' ? (
                <DashedSpinner size={22} />
            ) : (
                <View style={[s.stepDot, { borderWidth: 1.5, borderColor: c.borderStrong }]} />
            )}
            <Text style={[t.bodyM, { color: status === 'pending' ? c.textTertiary : c.text }]}>{label}</Text>
        </View>
    );
}

/** A dashed ring in accent ink, turning. */
export function DashedSpinner({ size = 22, stroke = 2 }: { size?: number; stroke?: number }) {
    const { c } = useTheme();
    const spin = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true }));
        loop.start();
        return () => loop.stop();
    }, [spin]);
    const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
    const r = size / 2 - stroke;
    const dash = (2 * Math.PI * r) / 12;
    return (
        <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
            <Svg width={size} height={size}>
                <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.accentInk} strokeWidth={stroke} strokeDasharray={`${dash * 1.2} ${dash * 0.8}`} strokeLinecap="round" fill="none" />
            </Svg>
        </Animated.View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: {
        position: 'absolute', left: 0, right: 0, bottom: 0,
        paddingTop: 10, paddingHorizontal: 24, gap: 18,
        backgroundColor: c.surface,
        borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        borderWidth: 1, borderBottomWidth: 0, borderColor: c.borderSubtle,
    },
    step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    stepDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
