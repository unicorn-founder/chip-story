// app/(tabs)/index.tsx
//
// The events list (Figma "Events", "Events — Empty", "Events — Error"). Each
// card shows the event's status, date, name, buy-in, starting stack and chip
// colours, and opens event-detail.

import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '@/services/supabase';
import { color, type } from '@/constants/design';
import { Badge, Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Glow } from '@/components/cs/art';
import { Card, ChipStackRow, Divider, LargeTitle, StatCell, StatePanel, formatNumber } from '@/components/cs/layout';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_EVENTS, DEMO_LATEST } from '@/services/screenshot-fixtures';

interface Event {
    id: string;
    name: string;
    date: string;
    buy_in: number;
    starting_stack: number;
    currency: string | null;
    created_at: string;
    event_chips: { color: string | null }[];
    /** Latest snapshot only (the query limits the embed to one row). */
    stack_snapshots: { total_value: number; created_at: string }[];
}

type Status = 'live' | 'busted' | 'finished';

/** An event counts as live while it has had activity in the last two days. */
const LIVE_WINDOW_MS = 48 * 3_600_000;

function statusOf(event: Event): Status {
    const latest = event.stack_snapshots[0];
    if (latest && latest.total_value === 0) return 'busted';
    const lastActivity = new Date(latest?.created_at ?? event.created_at).getTime();
    return Date.now() - lastActivity < LIVE_WINDOW_MS ? 'live' : 'finished';
}

const STATUS_BADGE: Record<Status, { label: string; tone: 'lime' | 'negative' | 'neutral' }> = {
    live: { label: 'Live', tone: 'lime' },
    busted: { label: 'Busted', tone: 'negative' },
    finished: { label: 'Finished', tone: 'neutral' },
};

function formatDate(iso: string) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function EventsScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [events, setEvents] = useState<Event[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function fetchEvents() {
        try {
            setError(null);
            if (SCREENSHOT_MODE) {
                setEvents(DEMO_EVENTS.map((e) => ({ ...e, stack_snapshots: [DEMO_LATEST[e.id]] })));
                return;
            }
            const { data, error: sbError } = await supabase
                .from('events')
                .select('id, name, date, buy_in, starting_stack, currency, created_at, event_chips(color), stack_snapshots(total_value, created_at)')
                .is('archived_at', null)
                .order('created_at', { ascending: false })
                .order('created_at', { referencedTable: 'stack_snapshots', ascending: false })
                .limit(1, { referencedTable: 'stack_snapshots' });

            if (sbError) throw sbError;
            setEvents((data as Event[] | null) ?? []);
        } catch {
            setError('Failed to load events.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }

    // Reload whenever the tab comes into focus (e.g. after add-event dismisses)
    useFocusEffect(
        useCallback(() => {
            setLoading(true);
            void fetchEvents();
        }, [])
    );

    const handleRefresh = () => {
        setRefreshing(true);
        void fetchEvents();
    };

    const refresh = <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={color.lime} />;

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <Glow width={260} height={160} opacity={0.22} style={{ right: -47, top: insets.top - 114 }} />
            <LargeTitle
                title="Events"
                action={<Button label="New event" icon="plus" size="sm" onPress={() => router.push('/add-event')} />}
            />

            {loading && !refreshing ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={color.lime} />
                </View>
            ) : error ? (
                <View style={styles.centered}>
                    <StatePanel
                        kind="error"
                        title="Something went wrong"
                        body={error}
                        actionLabel="Try again"
                        actionIcon="rotate"
                        onAction={() => {
                            setLoading(true);
                            void fetchEvents();
                        }}
                    />
                </View>
            ) : events.length === 0 ? (
                <ScrollView contentContainerStyle={styles.centeredScroll} refreshControl={refresh}>
                    <StatePanel title="No events yet" body={'Tap “New event” to add your first tournament.'} />
                </ScrollView>
            ) : (
                <ScrollView
                    contentContainerStyle={[styles.list, { paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]}
                    showsVerticalScrollIndicator={false}
                    refreshControl={refresh}
                >
                    <Text style={[type.overline, styles.meta]}>
                        {events.length} {events.length === 1 ? 'event' : 'events'}
                    </Text>
                    {events.map((event) => {
                        const badge = STATUS_BADGE[statusOf(event)];
                        return (
                            <Card
                                key={event.id}
                                onPress={() => router.push({ pathname: '/event-detail', params: { id: event.id } })}
                            >
                                <View style={styles.cardTop}>
                                    <View style={styles.cardMeta}>
                                        <Badge label={badge.label} tone={badge.tone} dot />
                                        <Text style={[type.numS, { color: color.textTertiary, flex: 1 }]} numberOfLines={1}>
                                            {formatDate(event.date)}
                                        </Text>
                                        <Icon name="chevron-right" size={18} color={color.textTertiary} />
                                    </View>
                                    <Text style={type.displayM} numberOfLines={2}>{event.name}</Text>
                                </View>
                                <Divider />
                                <View style={styles.cardStats}>
                                    <StatCell
                                        label="Buy-in"
                                        value={event.buy_in ? `${formatNumber(event.buy_in)} ${event.currency ?? 'USD'}` : '—'}
                                        style={{ flex: 1.15 }}
                                    />
                                    <StatCell
                                        label="Stack"
                                        value={event.starting_stack ? formatNumber(event.starting_stack) : '—'}
                                        style={{ flex: 1 }}
                                    />
                                    <View style={styles.chipsCell}>
                                        <Text style={[type.overline, { color: color.textTertiary }]}>Chips</Text>
                                        <ChipStackRow colors={event.event_chips.map((c) => c.color)} size={20} />
                                    </View>
                                </View>
                            </Card>
                        );
                    })}
                </ScrollView>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: color.canvas, overflow: 'hidden' },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: TAB_BAR_CLEARANCE / 2 },
    centeredScroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: TAB_BAR_CLEARANCE / 2 },
    list: { paddingHorizontal: 24, gap: 12 },
    meta: { color: color.textTertiary, marginLeft: -4, marginBottom: 2 },
    cardTop: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16, gap: 10 },
    cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    cardStats: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 16, gap: 12 },
    chipsCell: { alignItems: 'flex-end', gap: 6 },
});
