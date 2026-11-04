// components/ui/custom-tab-bar.tsx
//
// The v2 tab bar (Figma "v2/Tab bar"): Live and Events on the left, Studio
// and You on the right, and the lime Capture button in the middle, which opens
// the Capture sheet — scan, type a stack, make a hand reel, add a moment or
// start an event.

import React, { useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Icon, type IconName } from '@/components/cs/icon';
import { useTheme } from '@/hooks/use-theme';

const BAR_HEIGHT = 64;
const CAPTURE_SIZE = 56;

const TAB_CONFIG: Record<string, { label: string; icon: IconName }> = {
    index: { label: 'Live', icon: 'chart-line' },
    events: { label: 'Events', icon: 'layers' },
    studio: { label: 'Studio', icon: 'sparkles' },
    profile: { label: 'You', icon: 'user' },
};

/** Space a tab screen should leave below its scroll content so the last row clears the bar. */
export const TAB_BAR_CLEARANCE = BAR_HEIGHT + 32;

export function CustomTabBar({ state, navigation }: BottomTabBarProps) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t, scheme } = useTheme();
    const scale = useRef(new Animated.Value(1)).current;
    const pressTo = (value: number) =>
        Animated.spring(scale, { toValue: value, useNativeDriver: true, speed: 40, bounciness: value === 1 ? 6 : 0 }).start();

    function renderTab(name: string) {
        const config = TAB_CONFIG[name];
        const route = state.routes.find((r) => r.name === name);
        if (!route || !config) return <View style={styles.tab} />;
        const focused = state.routes[state.index]?.name === name;
        const tint = focused ? c.text : c.textTertiary;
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
                <Icon name={config.icon} size={22} color={focused ? c.accentInk : c.textTertiary} />
                <Text style={[t.labelS, { color: tint }]}>{config.label}</Text>
            </Pressable>
        );
    }

    return (
        <View
            style={[
                styles.bar,
                {
                    height: BAR_HEIGHT + insets.bottom,
                    paddingBottom: insets.bottom,
                    backgroundColor: scheme === 'light' ? 'rgba(250,250,250,0.96)' : 'rgba(5,5,5,0.96)',
                    borderTopColor: c.borderSubtle,
                },
            ]}
        >
            {renderTab('index')}
            {renderTab('events')}
            <Animated.View style={[styles.captureWrap, { transform: [{ scale }], shadowColor: c.lime }]}>
                <Pressable
                    style={[styles.capture, { backgroundColor: c.lime }]}
                    accessibilityRole="button"
                    accessibilityLabel="Capture"
                    onPressIn={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        pressTo(0.92);
                    }}
                    onPressOut={() => pressTo(1)}
                    onPress={() => router.push('/capture')}
                >
                    <Icon name="plus" size={26} color={c.onAccent} />
                </Pressable>
            </Animated.View>
            {renderTab('studio')}
            {renderTab('profile')}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: {
        position: 'absolute', left: 0, right: 0, bottom: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around',
        paddingHorizontal: 12, borderTopWidth: StyleSheet.hairlineWidth,
    },
    tab: { alignItems: 'center', gap: 4, minWidth: 56, paddingTop: 4 },
    captureWrap: {
        width: CAPTURE_SIZE, height: CAPTURE_SIZE, borderRadius: CAPTURE_SIZE / 2, marginTop: -6,
        shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 },
    },
    capture: { flex: 1, borderRadius: CAPTURE_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
});
