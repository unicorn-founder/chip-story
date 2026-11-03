// components/ui/custom-tab-bar.tsx
//
// Floating capsule tab bar (Figma "Tab bar"): Events and Profile either side
// of the lime Scan button, which opens select-event like the old FAB did. The
// bar sits over a fade to the canvas so list content scrolls out under it.

import React, { useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { color, radius, type } from '@/constants/design';
import { Icon, type IconName } from '@/components/cs/icon';

const CAPSULE_TOP = 26;
const CAPSULE_HEIGHT = 64;
const SCAN_SIZE = 68;

const TAB_CONFIG: { name: string; label: string; icon: IconName }[] = [
    { name: 'index', label: 'Events', icon: 'layers' },
    { name: 'profile', label: 'Profile', icon: 'user' },
];

/** Space a tab screen should leave below its scroll content so the last row clears the bar. */
export const TAB_BAR_CLEARANCE = CAPSULE_TOP + CAPSULE_HEIGHT + 40;

export function CustomTabBar({ state, navigation }: BottomTabBarProps) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const bottomGap = Math.max(insets.bottom - 6, 12);
    const scale = useRef(new Animated.Value(1)).current;

    const pressTo = (value: number) =>
        Animated.spring(scale, { toValue: value, useNativeDriver: true, speed: 40, bounciness: value === 1 ? 6 : 0 }).start();

    function renderTab(name: string) {
        const config = TAB_CONFIG.find((t) => t.name === name)!;
        const route = state.routes.find((r) => r.name === name);
        if (!route) return <View style={styles.tab} />;
        const focused = state.routes[state.index]?.name === name;
        const tint = focused ? color.text : color.textTertiary;
        return (
            <Pressable
                key={route.key}
                style={styles.tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={config.label}
                onPress={() => {
                    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
                }}
            >
                <Icon name={config.icon} size={22} color={tint} />
                <Text style={[type.labelS, { color: tint }]}>{config.label}</Text>
                <View style={[styles.dot, focused && { backgroundColor: color.lime }]} />
            </Pressable>
        );
    }

    return (
        <View style={[styles.container, { height: CAPSULE_TOP + CAPSULE_HEIGHT + bottomGap }]} pointerEvents="box-none">
            <LinearGradient
                pointerEvents="none"
                colors={['rgba(11,14,12,0)', 'rgba(11,14,12,0.92)', color.canvas]}
                locations={[0, 0.45, 1]}
                style={StyleSheet.absoluteFill}
            />
            <View style={styles.capsule}>
                {renderTab('index')}
                <View style={{ width: SCAN_SIZE + 4 }} />
                {renderTab('profile')}
            </View>
            <Animated.View style={[styles.scanWrap, { transform: [{ scale }] }]}>
                <Pressable
                    style={styles.scan}
                    accessibilityRole="button"
                    accessibilityLabel="Scan chip stacks"
                    onPressIn={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        pressTo(0.92);
                    }}
                    onPressOut={() => pressTo(1)}
                    onPress={() => router.push('/select-event')}
                >
                    <Icon name="scan" size={28} color={color.onAccent} />
                </Pressable>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    capsule: {
        position: 'absolute', top: CAPSULE_TOP, left: 32, right: 32, height: CAPSULE_HEIGHT,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 28,
        borderRadius: radius.full, backgroundColor: color.raised,
        borderWidth: 1, borderColor: color.borderSubtle,
        shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 16, shadowOffset: { width: 0, height: 12 },
    },
    tab: { alignItems: 'center', gap: 4, minWidth: 56, paddingTop: 6 },
    dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'transparent' },
    scanWrap: {
        position: 'absolute', top: 6, alignSelf: 'center',
        width: SCAN_SIZE, height: SCAN_SIZE, borderRadius: SCAN_SIZE / 2,
        shadowColor: color.lime, shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 10 },
    },
    scan: {
        flex: 1, borderRadius: SCAN_SIZE / 2, backgroundColor: color.lime,
        borderWidth: 5, borderColor: color.canvas,
        alignItems: 'center', justifyContent: 'center',
    },
});
