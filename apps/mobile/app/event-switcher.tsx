// app/event-switcher.tsx
//
// Event switcher sheet (Figma 59:1018 / light 63:4033), opened from the Live
// header: "Which event?" over the dimmed Live screen, listing unfinished
// events — live ones first — with the current one outlined, and "New event".
//
// Contract: open with router.push({ pathname: '/event-switcher', params:
// { eventId: <event Live shows> } }). Picking an event pops back to Live with
// router.dismissTo({ pathname: '/', params: { eventId } }), so Live reads the
// choice from useLocalSearchParams<{ eventId?: string }>(). Close and the
// backdrop just go back, leaving Live's params as they were.

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { formatDate, t as i18n } from '@/lib/i18n';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber, formatNumber } from '@/components/cs/layout';
import {
    fetchEventsWithSnapshots, isLive, lastActivity, latestSnapshot, pickLiveEvent,
    type EventWithSnapshots,
} from '@/services/events';
import { GAME_ICON } from '@/components/event/game';

export default function EventSwitcherRoute() {
    return (
        <AppThemeProvider>
            <EventSwitcher />
        </AppThemeProvider>
    );
}

function EventSwitcher() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const { eventId } = useLocalSearchParams<{ eventId?: string }>();
    const [events, setEvents] = useState<EventWithSnapshots[] | null>(null);
    const [current, setCurrent] = useState<string | null>(eventId ?? null);
    const slide = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        Animated.timing(slide, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        fetchEventsWithSnapshots().then((all) => {
            const open = all.filter((e) => !e.result);
            // Live first, then the rest; most recently active first within each.
            open.sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || lastActivity(b) - lastActivity(a));
            setEvents(open.slice(0, 8));
            if (!eventId) setCurrent(pickLiveEvent(all)?.id ?? null);
        }).catch(() => setEvents([]));
    }, [slide, eventId]);

    // Slides down and fades the backdrop before the screen goes, like every sheet (cs/sheet-modal).
    const close = () => Animated.timing(slide, { toValue: 1, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => router.back());

    function pick(e: EventWithSnapshots) {
        void Haptics.selectionAsync();
        router.dismissTo({ pathname: '/', params: { eventId: e.id } });
    }

    return (
        <View style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay, opacity: slide.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
                <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={i18n.common.close} />
            </Animated.View>
            <Animated.View
                style={[
                    s.sheet,
                    { paddingBottom: insets.bottom + 20 },
                    { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 600] }) }] },
                ]}
            >
                <SheetGrabber />
                <View style={s.head}>
                    <Text style={[t.titleL, { flex: 1 }]}>{i18n.events.shared.whichEvent}</Text>
                    <IconButton icon="close" variant="plain" onPress={close} accessibilityLabel={i18n.common.close} />
                </View>

                {!events ? (
                    <ActivityIndicator color={c.accentInk} style={{ marginVertical: 32 }} />
                ) : events.length === 0 ? (
                    <Text style={[t.bodyM, { color: c.textTertiary, paddingVertical: 12 }]}>{i18n.events.switcher.nothingRunning}</Text>
                ) : (
                    <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false}>
                        {events.map((e) => <Row key={e.id} e={e} selected={e.id === current} onPress={() => pick(e)} />)}
                    </ScrollView>
                )}

                <Button
                    label={i18n.events.shared.newEvent}
                    icon="plus"
                    variant="secondary"
                    onPress={() => { void Haptics.selectionAsync(); router.replace('/add-event'); }}
                />
            </Animated.View>
        </View>
    );
}

function Row({ e, selected, onPress }: { e: EventWithSnapshots; selected: boolean; onPress: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const live = isLive(e);
    const last = latestSnapshot(e);
    const sub = live
        ? `Live${last ? ` · ${formatNumber(last.total_value)}` : e.starting_stack != null ? ` · ${formatNumber(e.starting_stack)}` : ''}`
        : i18n.events.switcher.lastPlayed(formatDate(lastActivity(e), { month: 'short', day: 'numeric' }));
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [s.row, selected && { borderColor: c.accentInk, borderWidth: 1.5 }, pressed && { opacity: 0.85 }]}
        >
            <View style={[s.tile, { backgroundColor: selected ? c.accentSoft : c.raised }]}>
                <Icon name={GAME_ICON[e.game_type] ?? 'trophy'} size={20} color={selected ? c.accentInk : c.textSecondary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <Text style={t.labelL} numberOfLines={1}>{e.name}</Text>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{sub}</Text>
            </View>
            {live ? <Badge label="Live" tone="accent" dot /> : null}
        </Pressable>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    sheet: {
        position: 'absolute', left: 0, right: 0, bottom: 0, gap: 12,
        paddingTop: 10, paddingHorizontal: 20,
        backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    },
    head: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: radius.lg,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    tile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
