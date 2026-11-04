// app/(tabs)/events.tsx
//
// Events (Figma "v2 · Events — results & history"): lifetime net, ROI, cashes
// and buy-ins over every finished event, a filter by game type, and one row
// per event with its result. Rows open event-detail.

import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button } from '@/components/cs/controls';
import { Card, Pill, StatePanel, abbreviate } from '@/components/cs/layout';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import {
    fetchEventsWithSnapshots, isLive, latestSnapshot, lifetimeStats, money, netResult, ordinal,
    type EventWithSnapshots, type GameType,
} from '@/services/events';

type Filter = 'all' | GameType;
const FILTERS: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'tournament', label: 'Tournaments' },
    { key: 'cash', label: 'Cash' },
    { key: 'home', label: 'Home' },
];

export default function EventsScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [events, setEvents] = useState<EventWithSnapshots[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');

    const load = useCallback(async () => {
        try {
            setError(null);
            setEvents(await fetchEventsWithSnapshots());
        } catch {
            setError('Failed to load events.');
        } finally {
            setRefreshing(false);
        }
    }, []);
    useFocusEffect(useCallback(() => { void load(); }, [load]));

    const refresh = <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={c.accentInk} />;
    const header = (
        <View style={s.title}>
            <Text style={t.displayL}>Events</Text>
            <Button label="New" icon="plus" size="sm" variant="secondary" onPress={() => router.push('/add-event')} />
        </View>
    );

    if (!events) {
        return (
            <View style={[s.container, { paddingTop: insets.top }]}>
                {header}
                <View style={s.centered}>
                    {error ? (
                        <StatePanel kind="error" title="Something went wrong" body={error} actionLabel="Try again" actionIcon="rotate" onAction={() => void load()} />
                    ) : <ActivityIndicator color={c.accentInk} />}
                </View>
            </View>
        );
    }

    if (events.length === 0) {
        return (
            <ScrollView style={s.container} contentContainerStyle={[s.content, { paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]} refreshControl={refresh}>
                {header}
                {/* First run (Figma "v2 · Events — first run"): a teaser of the net chart, then the ask. */}
                <Card style={s.teaser}>
                    <Text style={[t.overline, { color: c.textTertiary }]}>Your net, event by event</Text>
                    <TeaserChart color={c.accentInk} />
                </Card>
                <View style={{ gap: 8 }}>
                    <Text style={t.titleL}>Every buy-in, every result</Text>
                    <Text style={[t.bodyM, { color: c.textSecondary }]}>
                        Log tournaments, cash sessions and home games. Finish each with a result and Poker Creator keeps your profit, ROI and cashes.
                    </Text>
                </View>
                <Button label="Add your first event" icon="plus" onPress={() => router.push('/add-event')} />
                <Button label="Add a past result" variant="ghost" onPress={() => router.push('/add-event')} />
            </ScrollView>
        );
    }

    const stats = lifetimeStats(events);
    const shown = filter === 'all' ? events : events.filter((e) => e.game_type === filter);

    return (
        <ScrollView style={s.container} contentContainerStyle={[s.content, { paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]} refreshControl={refresh} showsVerticalScrollIndicator={false}>
            {header}
            <Card style={s.lifetime}>
                <Text style={[t.overline, { color: c.textTertiary }]}>All events · {stats.currency}</Text>
                <View style={s.lifetimeTop}>
                    <View style={{ gap: 2, flex: 1 }}>
                        <Text style={[t.numXL, { color: stats.finished === 0 ? c.textTertiary : stats.net >= 0 ? c.positive : c.negative }]} adjustsFontSizeToFit numberOfLines={1}>
                            {stats.finished === 0 ? '—' : money(stats.net, stats.currency, true)}
                        </Text>
                        <Text style={[t.bodyS, { color: c.textTertiary }]}>
                            {stats.finished === 0 ? 'Finish an event to see your profit' : `Net profit · ${stats.finished} finished`}
                        </Text>
                    </View>
                    <ResultBars values={stats.perEvent} />
                </View>
                <View style={s.statRow}>
                    <Mini value={stats.roi == null ? '—' : `${Math.round(stats.roi)}%`} label="ROI" />
                    <Mini value={`${stats.cashes} / ${stats.finished}`} label="Cashes" />
                    <Mini value={stats.buyIns ? money(stats.buyIns, stats.currency) : '—'} label="Buy-ins" />
                </View>
            </Card>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {FILTERS.map((f) => <Pill key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />)}
            </ScrollView>

            <View style={{ gap: 10 }}>
                {shown.map((e) => <EventRow key={e.id} e={e} onPress={() => router.push({ pathname: '/event-detail', params: { id: e.id } })} />)}
                {shown.length === 0 ? <Text style={[t.bodyM, { color: c.textTertiary }]}>No events of this kind yet.</Text> : null}
            </View>
        </ScrollView>
    );
}

function EventRow({ e, onPress }: { e: EventWithSnapshots; onPress: () => void }) {
    const { c, t } = useTheme();
    const d = new Date(e.date ?? e.created_at);
    const net = netResult(e);
    const last = latestSnapshot(e);
    const live = isLive(e);
    const badge = e.result === 'busted'
        ? { label: 'Busted', tone: 'negative' as const }
        : e.result
            ? { label: e.finish_place ? `${e.result === 'won' ? 'Won' : 'Cashed'} ${ordinal(e.finish_place)}` : e.result === 'won' ? 'Won' : 'Cashed', tone: 'positive' as const }
            : live ? { label: 'Live', tone: 'accent' as const } : { label: 'No result', tone: 'neutral' as const };
    const right = net != null
        ? { text: money(net, e.currency, true), color: net >= 0 ? c.positive : c.negative }
        : last ? { text: `${abbreviate(last.total_value)} chips`, color: c.textSecondary } : null;
    return (
        <Card onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 }}>
            <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={[t.overline, { color: c.textTertiary }]}>{d.toLocaleDateString('en-US', { month: 'short' })}</Text>
                <Text style={t.numM}>{d.getDate()}</Text>
            </View>
            <View style={{ flex: 1, gap: 4 }}>
                <Text style={t.titleM} numberOfLines={1}>{e.name}</Text>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>
                    {[e.location, e.buy_in != null ? money(e.buy_in, e.currency) : null].filter(Boolean).join(' · ') || ' '}
                </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Badge label={badge.label} tone={badge.tone} dot={!e.result && live} />
                {right ? <Text style={[t.numS, { color: right.color }]}>{right.text}</Text> : null}
            </View>
        </Card>
    );
}

function Mini({ value, label }: { value: string; label: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: c.raised }}>
            <Text style={t.numM} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
        </View>
    );
}

/** Up/down bar per finished event, newest on the right. */
function ResultBars({ values }: { values: number[] }) {
    const { c } = useTheme();
    const shown = values.slice(-11);
    if (shown.length === 0) return null;
    const max = Math.max(...shown.map(Math.abs)) || 1;
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 44 }}>
            {shown.map((v, i) => {
                const h = Math.max(3, (Math.abs(v) / max) * 20);
                return (
                    <View key={i} style={{ height: 44, justifyContent: 'center' }}>
                        <View style={{ width: 6, height: h, borderRadius: 2, backgroundColor: v >= 0 ? c.positive : c.negative, opacity: v >= 0 ? 1 : 0.75, marginTop: v >= 0 ? -h : h }} />
                    </View>
                );
            })}
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    teaser: { padding: 18, gap: 12, borderRadius: radius.xl },
    content: { paddingHorizontal: 20, gap: 16 },
    title: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, minHeight: 64 },
    lifetime: { padding: 20, gap: 14, borderRadius: radius.xl },
    lifetimeTop: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
    statRow: { flexDirection: 'row', gap: 8 },
});

/** A made-up rising net line, dashed, for the empty state. */
function TeaserChart({ color }: { color: string }) {
    const pts = [[0, 78], [12, 72], [24, 76], [36, 62], [48, 66], [60, 46], [72, 50], [84, 30], [100, 14]];
    return (
        <Svg width="100%" height={96} viewBox="0 0 104 92" preserveAspectRatio="none">
            <Polyline points={pts.map(([x, y]) => `${x},${y}`).join(' ')} fill="none" stroke={color} strokeWidth={1.6} strokeDasharray="4 3" strokeLinejoin="round" />
            <Circle cx={100} cy={14} r={3} fill={color} />
        </Svg>
    );
}
