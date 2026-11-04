// app/(tabs)/index.tsx
//
// Live (Figma "v2 · Live — session running" and "Live — nothing running"):
// the event you are playing right now — current stack with BBs, average stack
// and players left, a sparkline, three quick actions (scan, type, end) and
// today's timeline. With nothing running it offers to start or repeat an event.

import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { Card, DeltaPill, SectionLabel, StatePanel, abbreviate, formatNumber } from '@/components/cs/layout';
import { Sparkline } from '@/components/cs/sparkline';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import {
    fetchEventsWithSnapshots, latestSnapshot, money, netResult, ordinal, pickLiveEvent,
    type EventWithSnapshots, type Snapshot,
} from '@/services/events';

function timeOf(iso: string) {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function LiveScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);

    const [events, setEvents] = useState<EventWithSnapshots[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [sparkWidth, setSparkWidth] = useState(0);

    const load = useCallback(async () => {
        try {
            setError(null);
            setEvents(await fetchEventsWithSnapshots());
        } catch {
            setError('Could not load your events.');
        } finally {
            setRefreshing(false);
        }
    }, []);

    useFocusEffect(useCallback(() => { void load(); }, [load]));

    // The event switcher (and a new event started live) hands back `eventId`. It
    // can outlive that event, so a finished or missing one falls back to the auto pick.
    const { eventId } = useLocalSearchParams<{ eventId?: string }>();
    const chosen = events?.find((e) => e.id === eventId && !e.result) ?? null;
    const live = chosen ?? (events ? pickLiveEvent(events) : null);
    const openSwitcher = () => router.push({ pathname: '/event-switcher', params: live ? { eventId: live.id } : {} });
    const lastFinished = events?.find((e) => e.result) ?? null;
    const refresh = <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={c.accentInk} />;

    if (!events && !error) {
        return <View style={[s.container, s.centered]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    if (error) {
        return (
            <View style={[s.container, s.centered]}>
                <StatePanel kind="error" title="Something went wrong" body={error} actionLabel="Try again" actionIcon="rotate" onAction={() => void load()} />
            </View>
        );
    }

    if (!live) {
        const repeat = events?.[0];
        return (
            <ScrollView style={s.container} contentContainerStyle={[s.content, { paddingTop: insets.top + 12, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]} refreshControl={refresh}>
                <Text style={t.displayM}>{greeting()}</Text>
                <Card style={s.hero}>
                    <Text style={[t.overline, { color: c.textTertiary }]}>Nothing running</Text>
                    <Text style={t.titleL}>Playing tonight?</Text>
                    <Text style={[t.bodyM, { color: c.textSecondary }]}>
                        Start an event and Live becomes your table companion: stack, blinds, field and every all-in.
                    </Text>
                    <Button label="Start an event" icon="plus" onPress={() => router.push('/add-event')} />
                </Card>
                <View style={s.quickRow}>
                    {repeat ? (
                        <QuickTile icon="layers" label={`Repeat ${repeat.name}`} onPress={() => router.push('/add-event')} />
                    ) : null}
                    <QuickTile icon="sparkles" label="Make a recap" onPress={() => router.push('/(tabs)/studio')} />
                </View>
                {lastFinished ? (
                    <Card style={s.lastRow} onPress={() => router.push({ pathname: '/event-detail', params: { id: lastFinished.id } })}>
                        <View style={{ flex: 1, gap: 2 }}>
                            <Text style={[t.overline, { color: c.textTertiary }]}>Last event</Text>
                            <Text style={t.labelM} numberOfLines={1}>
                                {lastFinished.name}
                                {lastFinished.finish_place ? ` · ${ordinal(lastFinished.finish_place)}` : ''}
                            </Text>
                        </View>
                        {netResult(lastFinished) != null ? (
                            <Text style={[t.numS, { color: (netResult(lastFinished) ?? 0) >= 0 ? c.positive : c.negative }]}>
                                {money(netResult(lastFinished)!, lastFinished.currency, true)}
                            </Text>
                        ) : null}
                    </Card>
                ) : null}
            </ScrollView>
        );
    }

    const snaps = live.stack_snapshots;
    const last = latestSnapshot(live);
    const prev = snaps.length > 1 ? snaps[snaps.length - 2] : null;
    const stack = last?.total_value ?? live.starting_stack ?? 0;
    const bb = last?.big_blind ?? null;
    const players = last?.players_remaining ?? null;
    const field = last?.total_players ?? live.field_size ?? null;
    const avg = players && field && live.starting_stack ? (field * live.starting_stack) / players : null;
    const series = [live.starting_stack ?? snaps[0]?.total_value ?? 0, ...snaps.map((x) => x.total_value)];
    const dayAgo = Date.now() - 24 * 3_600_000;
    const today = [...snaps].reverse().filter((x) => new Date(x.created_at).getTime() > dayAgo);

    return (
        <ScrollView style={s.container} contentContainerStyle={[s.content, { paddingTop: insets.top + 8, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]} refreshControl={refresh}>
            <Pressable style={s.header} onPress={openSwitcher} accessibilityHint="Switch event">
                <View style={s.metaRow}>
                    <Badge label="Live" tone="accent" dot />
                    {bb ? <Text style={[t.labelS, { color: c.textSecondary }]}>Blinds {abbreviate(bb / 2)}/{abbreviate(bb)}</Text> : null}
                </View>
                <View style={s.titleRow}>
                    <Text style={[t.displayM, { flexShrink: 1 }]} numberOfLines={2}>{live.name}</Text>
                    <Icon name="chevron-down" size={22} color={c.textTertiary} />
                </View>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>
                    {[live.location, live.buy_in != null ? `Buy-in ${money(live.buy_in, live.currency)}` : null].filter(Boolean).join(' · ')}
                </Text>
            </Pressable>

            <Card style={s.stackCard}>
                <View style={s.stackTop}>
                    <View style={{ gap: 2 }}>
                        <Text style={[t.overline, { color: c.textTertiary }]}>Current stack</Text>
                        <Text style={t.numXL}>{formatNumber(stack)}</Text>
                    </View>
                    {last && prev ? (
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                            <DeltaPill delta={last.total_value - prev.total_value} />
                            <Text style={[t.bodyS, { color: c.textTertiary }]}>since {timeOf(prev.created_at)}</Text>
                        </View>
                    ) : null}
                </View>
                <View onLayout={(e) => setSparkWidth(e.nativeEvent.layout.width)}>
                    <Sparkline values={series} width={sparkWidth} height={64} />
                </View>
                <View style={s.stats}>
                    <Stat value={bb ? (stack / bb).toFixed(1) : '—'} label="Big blinds" />
                    <Stat value={avg ? abbreviate(Math.round(avg)) : '—'} label="Avg stack" />
                    <Stat value={players ? formatNumber(players) : '—'} label="Left" />
                </View>
            </Card>

            <View style={s.quickRow}>
                <QuickTile icon="scan" label="Scan stack" primary onPress={() => router.push({ pathname: '/select-event', params: { eventId: live.id } })} />
                <QuickTile icon="pencil" label="Type stack" onPress={() => router.push({ pathname: '/type-stack', params: { eventId: live.id } })} />
                <QuickTile icon="trophy" label="End event" onPress={() => router.push({ pathname: '/finish-event', params: { eventId: live.id } })} />
            </View>

            <SectionLabel label="Today" action="See all" onAction={() => router.push({ pathname: '/event-detail', params: { id: live.id } })} />
            {today.length === 0 ? (
                <Text style={[t.bodyM, { color: c.textTertiary }]}>No updates in the last 24 hours. Scan or type your stack to start the timeline.</Text>
            ) : (
                <Card>
                    {today.map((snap, i) => {
                        const before = snaps[snaps.indexOf(snap) - 1];
                        return (
                            <TimelineRow
                                key={snap.id}
                                snap={snap}
                                delta={before ? snap.total_value - before.total_value : null}
                                last={i === today.length - 1}
                                // Scanned stacks edit on the confirm screen, with their chips; typed ones on the keypad.
                                onPress={() => router.push(snap.source === 'scan' && snap.photo_url
                                    ? { pathname: '/chip-detail', params: { snapshotId: snap.id, eventId: live.id } }
                                    : { pathname: '/type-stack', params: { eventId: live.id, snapshotId: snap.id } })}
                            />
                        );
                    })}
                </Card>
            )}
        </ScrollView>
    );
}

function Stat({ value, label }: { value: string; label: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: c.raised }}>
            <Text style={t.numM} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text style={[t.overline, { color: c.textTertiary }]} numberOfLines={1}>{label}</Text>
        </View>
    );
}

function QuickTile({ icon, label, onPress, primary = false }: { icon: IconName; label: string; onPress: () => void; primary?: boolean }) {
    const { c, t } = useTheme();
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            style={({ pressed }) => [
                { flex: 1, gap: 10, padding: 14, borderRadius: radius.lg, backgroundColor: primary ? c.accent : c.raised, minHeight: 84, justifyContent: 'space-between' },
                pressed && { opacity: 0.85 },
            ]}
        >
            <Icon name={icon} size={22} color={primary ? c.onAccent : c.text} />
            <Text style={[t.labelM, { color: primary ? c.onAccent : c.text }]} numberOfLines={2}>{label}</Text>
        </Pressable>
    );
}

function TimelineRow({ snap, delta, last, onPress }: { snap: Snapshot; delta: number | null; last: boolean; onPress: () => void }) {
    const { c, t } = useTheme();
    const bbs = snap.big_blind ? `${(snap.total_value / snap.big_blind).toFixed(1)} BB · ` : '';
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
                !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borderStrong },
                pressed && { backgroundColor: c.raised },
            ]}
        >
            <Text style={[t.numS, { color: c.textTertiary }]}>{timeOf(snap.created_at)}</Text>
            <View style={{ flex: 1, gap: 3 }}>
                <Text style={t.labelM}>{snap.total_value === 0 ? 'Busted' : `Stack ${formatNumber(snap.total_value)}`}</Text>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>
                    {bbs}{snap.source === 'typed' ? 'typed' : 'scanned'}{snap.notes ? ` · ${snap.notes}` : ''}
                </Text>
            </View>
            {delta != null && delta !== 0 ? (
                <Text style={[t.numS, { color: delta > 0 ? c.positive : c.negative }]}>
                    {delta > 0 ? '+' : '−'}{formatNumber(Math.abs(delta))}
                </Text>
            ) : null}
        </Pressable>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    centered: { alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: 20, gap: 18 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    header: { gap: 6 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    stackCard: { padding: 18, gap: 14, borderRadius: radius.xl },
    stackTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    stats: { flexDirection: 'row', gap: 8 },
    quickRow: { flexDirection: 'row', gap: 10 },
    hero: { padding: 20, gap: 12, borderRadius: radius.xl },
    lastRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
});
