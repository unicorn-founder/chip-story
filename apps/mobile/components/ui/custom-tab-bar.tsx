// components/ui/custom-tab-bar.tsx
//
// The v2 tab bar (Figma "v2 · Components / Tab bar"): a floating glass capsule
// with Live, the violet + and Events, over a fade so content scrolls out under
// it. The + opens the Add sheet (app/capture.tsx), the only place anything is
// added to an event's timeline. Profile isn't a tab: it opens from the avatar
// on Live.

import React, { useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Icon, type IconName } from '@/components/cs/icon';
import { useTheme } from '@/hooks/use-theme';
import { t } from '@/lib/i18n';

const TAB_W = 88;
const TAB_H = 52;
const ADD_SIZE = 56;
const CAPSULE_H = TAB_H + 16;

// The Live tab is called Live in every language.
const TAB_CONFIG: Record<string, { label: string; icon: IconName }> = {
    index: { label: 'Live', icon: 'chart-line' },
    events: { get label() { return t.account.tabs.events; }, icon: 'layers' },
};

/** Space a tab screen should leave below its scroll content so the last row clears the bar. */
export const TAB_BAR_CLEARANCE = CAPSULE_H + 40;

export function CustomTabBar({ state, navigation }: BottomTabBarProps) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, scheme } = useTheme();
    const scale = useRef(new Animated.Value(1)).current;
    const pressTo = (value: number) =>
        Animated.spring(scale, { toValue: value, useNativeDriver: true, speed: 40, bounciness: value === 1 ? 6 : 0 }).start();
    const bottom = Math.max(insets.bottom - 6, 12);

    function renderTab(name: string) {
        const config = TAB_CONFIG[name];
        const route = state.routes.find((r) => r.name === name);
        if (!route || !config) return null;
        const focused = state.routes[state.index]?.name === name;
        const tint = focused ? c.text : c.textTertiary;
        return (
            <Pressable
                key={route.key}
                style={[styles.tab, focused && { backgroundColor: c.hairline }]}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={config.label}
                onPress={() => {
                    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
                }}
            >
                <Icon name={config.icon} size={22} color={tint} />
                <Text style={[styles.label, { color: tint }]}>{config.label}</Text>
            </Pressable>
        );
    }

    return (
        <View pointerEvents="box-none" style={[styles.wrap, { height: CAPSULE_H + bottom + 44 }]}>
            <LinearGradient
                pointerEvents="none"
                colors={[`${c.canvas}00`, `${c.canvas}EB`, c.canvas]}
                locations={[0, 0.55, 1]}
                style={StyleSheet.absoluteFill}
            />
            {/* The shadow sits on an outer view: the capsule clips its blur, and a clipped view drops its shadow. */}
            <View style={[styles.shadow, { bottom, shadowOpacity: scheme === 'light' ? 0.12 : 0.45 }]}>
                <View style={[styles.capsule, { borderColor: c.borderSubtle }]}>
                    <BlurView intensity={40} tint={scheme === 'light' ? 'light' : 'dark'} style={[StyleSheet.absoluteFill, { backgroundColor: c.glass }]} />
                    {renderTab('index')}
                    <Animated.View style={{ transform: [{ scale }] }}>
                        <Pressable
                            style={[styles.add, { backgroundColor: c.accent, shadowColor: c.accent }]}
                            accessibilityRole="button"
                            accessibilityLabel={t.account.tabs.add}
                            onPressIn={() => {
                                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                                pressTo(0.92);
                            }}
                            onPressOut={() => pressTo(1)}
                            onPress={() => router.push('/capture')}
                        >
                            <Icon name="plus" size={24} color={c.onAccent} />
                        </Pressable>
                    </Animated.View>
                    {renderTab('events')}
                </View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
    shadow: {
        position: 'absolute', borderRadius: CAPSULE_H / 2,
        shadowColor: '#000', shadowRadius: 32, shadowOffset: { width: 0, height: 12 },
    },
    capsule: {
        flexDirection: 'row', alignItems: 'center', gap: 4, padding: 8,
        height: CAPSULE_H, borderRadius: CAPSULE_H / 2, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden',
    },
    tab: { width: TAB_W, height: TAB_H, borderRadius: TAB_H / 2, alignItems: 'center', justifyContent: 'center', gap: 3 },
    label: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 11, lineHeight: 13 },
    add: {
        width: ADD_SIZE, height: ADD_SIZE, borderRadius: ADD_SIZE / 2, alignItems: 'center', justifyContent: 'center',
        shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 },
    },
});
