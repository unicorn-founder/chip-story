// app/capture.tsx
//
// The Capture sheet (Figma "v2 · Capture sheet"), opened by the lime + in the
// tab bar: every way to add something to an event. Scan and Type go to the
// live event when there is one; otherwise the event picker comes first.

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { fetchEventsWithSnapshots, pickLiveEvent, type EventWithSnapshots } from '@/services/events';
import { HAND_REEL_ROUTE } from '@/lib/hand/routes';

export default function CaptureRoute() {
    return (
        <AppThemeProvider>
            <CaptureSheet />
        </AppThemeProvider>
    );
}

function CaptureSheet() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const [live, setLive] = useState<EventWithSnapshots | null>(null);
    const slide = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
        fetchEventsWithSnapshots().then((e) => setLive(pickLiveEvent(e))).catch(() => {});
    }, [slide]);

    const close = () => router.back();
    const go = (path: Parameters<typeof router.replace>[0]) => {
        void Haptics.selectionAsync();
        router.replace(path);
    };

    return (
        <View style={StyleSheet.absoluteFill}>
            <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={close} accessibilityLabel="Close" />
            <Animated.View
                style={[
                    styles.sheet,
                    { backgroundColor: c.raised, paddingBottom: insets.bottom + 24 },
                    { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 600] }) }] },
                ]}
            >
                <SheetGrabber />
                <View style={styles.head}>
                    <View style={{ flex: 1, gap: 2 }}>
                        <Text style={t.titleL}>Capture</Text>
                        <Text style={[t.bodyS, { color: c.textSecondary }]} numberOfLines={1}>
                            {live ? `Adds to ${live.name}` : 'Pick the event next'}
                        </Text>
                    </View>
                    <IconButton icon="close" variant="plain" onPress={close} accessibilityLabel="Close" />
                </View>
                <Option
                    icon="scan" primary title="Scan your stack" sub="Photo of your chips, counted in about 6 seconds"
                    onPress={() => go(live ? { pathname: '/select-event', params: { eventId: live.id } } : '/select-event')}
                />
                <Option
                    icon="pencil" title="Type your stack" sub="Just the number. Three taps, no camera"
                    onPress={() => go(live ? { pathname: '/type-stack', params: { eventId: live.id } } : '/type-stack')}
                />
                <Option icon="zap" title="Make a hand reel" sub="Any hand you filmed → reel with cards, action and equity" onPress={() => go(HAND_REEL_ROUTE)} />
                <Option
                    icon="image" title="Add a moment" sub="Photo or note for tonight's story"
                    onPress={live && live.stack_snapshots.length > 0 ? () => go({ pathname: '/editor', params: { eventId: live.id, template: 'story', sheet: 'media' } }) : undefined}
                />
                <Button label="New event" icon="plus" variant="secondary" onPress={() => go('/add-event')} />
            </Animated.View>
        </View>
    );
}

function Option({ icon, title, sub, onPress, primary = false, badge }: {
    icon: IconName; title: string; sub: string; onPress?: () => void; primary?: boolean; badge?: string;
}) {
    const { c, t } = useTheme();
    const disabled = !onPress;
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            style={({ pressed }) => [
                styles.option,
                { backgroundColor: c.surface, borderColor: primary ? c.accentInk : c.borderSubtle },
                disabled && { opacity: 0.55 },
                pressed && { opacity: 0.85 },
            ]}
        >
            <View style={[styles.tile, { backgroundColor: primary ? c.accent : c.raised }]}>
                <Icon name={icon} size={22} color={primary ? c.onAccent : c.text} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={t.titleM}>{title}</Text>
                    {badge ? <Badge label={badge} tone="neutral" /> : null}
                </View>
                <Text style={[t.bodyS, { color: c.textTertiary }]}>{sub}</Text>
            </View>
            {!disabled ? <Icon name="chevron-right" size={18} color={c.textTertiary} /> : null}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    sheet: {
        position: 'absolute', left: 0, right: 0, bottom: 0,
        borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20, gap: 12,
    },
    head: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
    option: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: radius.lg, borderWidth: 1 },
    tile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
