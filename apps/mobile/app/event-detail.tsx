// app/event-detail.tsx
//
// Event detail — timeline (Figma 51:420 / light 63:2326): the event name with
// place, dates and buy-in; the result banner (tap to edit it on Finish event);
// the stack chart with its peak, latest stack and a per-day filter; then
// Timeline (every stack, typed or scanned, each editable), Chips and Media
// tabs; and a bottom bar — scan, type and finish while it runs, the recap once
// it is finished. Share opens the chart poster; the more menu manages chips
// and deletes (archives) the event.

import React, { useCallback, useState } from 'react';
import {
    ActivityIndicator, Alert, Dimensions, Image, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { analytics } from '@/services/mixpanel';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { demoEvent, demoSnapshotsFor } from '@/services/screenshot-fixtures';
import {
    fetchEvent, isLive, money, netResult, ordinal,
    type EventWithSnapshots, type Snapshot,
} from '@/services/events';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, Pill, StatePanel, formatNumber } from '@/components/cs/layout';
import type { SavedChip } from '@/components/event/chip-capture';
import { formatChipValue } from '@/components/event/chip-capture';
import { ChipThumb } from '@/components/event/chip-row';
import { StackChart } from '@/components/event/stack-chart';

export default function EventDetailRoute() {
    return (
        <AppThemeProvider>
            <EventDetail />
        </AppThemeProvider>
    );
}

type Tab = 'timeline' | 'chips' | 'media';

const SIDE = 20;
const MEDIA_GAP = 8;
const MEDIA_SIZE = (Dimensions.get('window').width - SIDE * 2 - MEDIA_GAP * 2) / 3;

/** "2026-10-24" as a local date (new Date() would read it as UTC midnight). */
function localDate(ymd: string): Date {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d);
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const dayKey = (iso: string) => new Date(iso).toDateString();

/** "Oct 24", "Oct 24 – 25", "Oct 30 – Nov 2". */
function dateRange(from: Date, to: Date): string {
    const md = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (from.toDateString() === to.toDateString() || to < from) return md(from);
    return from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()
        ? `${md(from)} – ${to.getDate()}`
        : `${md(from)} – ${md(to)}`;
}

function demoDetail(id: string | undefined): { event: EventWithSnapshots; chips: SavedChip[] } {
    const d = demoEvent(id);
    return {
        event: {
            ...d, game_type: 'tournament', field_size: null, result: null, finish_place: null, payout: null, finished_at: null,
            stack_snapshots: demoSnapshotsFor(d.id).map((x) => ({
                id: x.id, event_id: x.event_id, total_value: x.total_value, big_blind: x.big_blind,
                players_remaining: x.players_remaining, total_players: x.total_players, notes: x.notes,
                photo_url: x.photo_url, source: 'scan', created_at: x.created_at,
            })),
        },
        chips: [...d.event_chips].sort((a, b) => a.value - b.value),
    };
}

function EventDetail() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);

    const [event, setEvent] = useState<EventWithSnapshots | null>(null);
    const [chips, setChips] = useState<SavedChip[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<Tab>('timeline');
    const [day, setDay] = useState<number | null>(null);
    const [chartWidth, setChartWidth] = useState(0);
    const [archiving, setArchiving] = useState(false);

    const load = useCallback(async () => {
        if (SCREENSHOT_MODE) {
            const demo = demoDetail(id);
            setEvent(demo.event);
            setChips(demo.chips);
            setLoaded(true);
            return;
        }
        try {
            setError(null);
            const [e, chipsRes] = await Promise.all([
                fetchEvent(id),
                supabase.from('event_chips').select('id, value, color, color_name, photo_url').eq('event_id', id).order('value', { ascending: true }),
            ]);
            if (chipsRes.error) throw chipsRes.error;
            if (!e) throw new Error('Event not found.');
            setEvent(e);
            setChips((chipsRes.data ?? []) as SavedChip[]);
        } catch (e) {
            setError(e instanceof Error && e.message === 'Event not found.' ? e.message : 'Failed to load event.');
        } finally {
            setLoaded(true);
        }
    }, [id]);

    useFocusEffect(useCallback(() => { void load(); }, [load]));

    if (!loaded) {
        return <View style={[s.fill, s.centered]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    if (error || !event) {
        return (
            <View style={[s.fill, { paddingTop: insets.top }]}>
                <View style={s.header}><IconButton icon="chevron-left" onPress={() => router.back()} accessibilityLabel="Back" /></View>
                <View style={s.centered}>
                    <StatePanel kind="error" title="Something went wrong" body={error ?? 'Event not found.'} actionLabel="Try again" actionIcon="rotate" onAction={() => void load()} />
                </View>
            </View>
        );
    }

    const ev = event;
    const snaps = ev.stack_snapshots;
    const days = [...new Set(snaps.map((x) => dayKey(x.created_at)))];
    const dayOf = (x: Snapshot) => days.indexOf(dayKey(x.created_at)) + 1;
    const multiDay = days.length > 1;
    const shownDay = day != null && day <= days.length ? day : null;
    const chartSnaps = shownDay ? snaps.filter((x) => dayOf(x) === shownDay) : snaps;
    const values = chartSnaps.map((x) => x.total_value);
    const last = snaps[snaps.length - 1] ?? null;
    const peak = values.length ? Math.max(...values) : null;
    const chartLast = chartSnaps[chartSnaps.length - 1] ?? null;
    const net = netResult(ev);
    const finished = !!ev.result;
    const live = isLive(ev);
    const start = ev.date ? localDate(ev.date) : new Date(ev.created_at);
    const end = ev.finished_at ? new Date(ev.finished_at) : last ? new Date(last.created_at) : start;
    const subtitle = [ev.location, dateRange(start, end), ev.buy_in != null ? money(ev.buy_in, ev.currency) : null].filter(Boolean).join(' · ');
    const photos = [...snaps].reverse().filter((x) => x.photo_url);
    const timeline = [...snaps].reverse();
    const snapshotIds = timeline.map((x) => x.id).join(',');

    const openSnapshot = (x: Snapshot) => router.push({ pathname: '/snapshot-detail', params: { snapshotId: x.id, snapshotIds } });
    const editSnapshot = (x: Snapshot) => router.push({ pathname: '/type-stack', params: { eventId: ev.id, snapshotId: x.id } });
    const openFinish = () => router.push({ pathname: '/finish-event', params: { eventId: ev.id } });
    const openChips = () => router.push({ pathname: '/event-chips', params: { eventId: ev.id } });

    function archive() {
        Alert.alert(
            'Delete event?',
            `"${ev.name}" will be removed from your events list. Your ${snaps.length} snapshot${snaps.length === 1 ? '' : 's'} will be preserved in case you want to restore it later.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete', style: 'destructive', onPress: async () => {
                        if (SCREENSHOT_MODE || archiving) return;
                        setArchiving(true);
                        try {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                            const { error: e } = await supabase.from('events').update({ archived_at: new Date().toISOString() }).eq('id', ev.id);
                            if (e) throw e;
                            analytics.track('event_archived', { event_id: ev.id, snapshot_count: snaps.length });
                            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                            router.back();
                        } catch (e) {
                            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                            Alert.alert('Delete failed', e instanceof Error ? e.message : 'Something went wrong. Please try again.');
                            setArchiving(false);
                        }
                    },
                },
            ],
        );
    }

    function more() {
        Alert.alert(ev.name, undefined, [
            { text: 'Manage chips', onPress: openChips },
            { text: finished ? 'Edit result' : 'Finish event', onPress: openFinish },
            { text: 'Delete event', style: 'destructive', onPress: archive },
            { text: 'Cancel', style: 'cancel' },
        ]);
    }

    const recapLabel = ev.result === 'busted' ? 'Make a bust recap' : ev.result === 'won' ? 'Make a win recap' : 'Make a cash recap';

    return (
        <View style={[s.fill, { paddingTop: insets.top }]}>
            <View style={s.header}>
                <IconButton icon="chevron-left" onPress={() => { if (!archiving) router.back(); }} accessibilityLabel="Back" />
                <View style={{ flex: 1 }} />
                {archiving ? (
                    <ActivityIndicator color={c.negative} style={{ width: 44 }} />
                ) : (
                    <>
                        <IconButton icon="share" onPress={() => router.push({ pathname: '/event-chart-share', params: { id: ev.id } })} accessibilityLabel="Share chart" />
                        <IconButton icon="more" onPress={more} accessibilityLabel="More" />
                    </>
                )}
            </View>

            <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 110 }]} showsVerticalScrollIndicator={false}>
                <View style={{ gap: 6 }}>
                    {!finished && live ? <Badge label="Live" tone="accent" dot /> : null}
                    <Text style={t.displayM}>{ev.name}</Text>
                    {subtitle ? <Text style={[t.bodyS, { color: c.textTertiary }]}>{subtitle}</Text> : null}
                </View>

                {finished ? (
                    <Pressable
                        onPress={openFinish}
                        accessibilityRole="button"
                        accessibilityLabel="Edit result"
                        style={({ pressed }) => [s.result, { borderColor: ev.result === 'busted' ? c.negative : c.accentInk }, pressed && { opacity: 0.85 }]}
                    >
                        <Badge label={ev.result === 'busted' ? 'Busted' : ev.result === 'won' ? 'Won' : 'Cashed'} tone={ev.result === 'busted' ? 'negative' : 'solid'} />
                        <Text style={[t.labelL, { flex: 1 }]} numberOfLines={1}>
                            {ev.finish_place ? `${ordinal(ev.finish_place)}${ev.field_size ? ` of ${formatNumber(ev.field_size)}` : ''}` : 'Result recorded'}
                        </Text>
                        {net != null ? (
                            <Text style={[t.numM, { color: net >= 0 ? c.positive : c.negative }]}>{money(net, ev.currency, true)}</Text>
                        ) : null}
                    </Pressable>
                ) : null}

                <Card style={s.chartCard}>
                    {peak != null && chartLast ? (
                        <>
                            <View style={s.chartTop}>
                                <View style={{ flex: 1, gap: 4 }}>
                                    <Text style={[t.overline, { color: c.textTertiary }]}>Peak {formatNumber(peak)}</Text>
                                    <Text style={[t.bodyM, { color: c.textSecondary }]} numberOfLines={1}>
                                        {formatNumber(chartLast.total_value)} at {timeOf(chartLast.created_at)}{multiDay ? `, day ${dayOf(chartLast)}` : ''}
                                    </Text>
                                </View>
                                {multiDay ? (
                                    <View style={s.dayPills}>
                                        {days.slice(-2).map((_, i) => {
                                            const n = days.length - Math.min(2, days.length) + i + 1;
                                            return <Pill key={n} label={`Day ${n}`} selected={shownDay === n} onPress={() => setDay(n)} style={s.dayPill} />;
                                        })}
                                        <Pill label="All" selected={shownDay == null} onPress={() => setDay(null)} style={s.dayPill} />
                                    </View>
                                ) : null}
                            </View>
                            <View onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}>
                                <StackChart values={values} start={ev.starting_stack} leadIn={!shownDay || shownDay === 1} width={chartWidth} />
                            </View>
                            <View style={s.legend}>
                                <View style={[s.legendDot, { backgroundColor: c.accentInk }]} />
                                <Text style={[t.bodyS, { color: c.textTertiary }]}>Stack update</Text>
                                {ev.starting_stack != null ? (
                                    <>
                                        <View style={[s.legendDash, { backgroundColor: c.borderStrong }]} />
                                        <Text style={[t.bodyS, { color: c.textTertiary }]}>Starting stack</Text>
                                    </>
                                ) : null}
                            </View>
                        </>
                    ) : (
                        <View style={s.chartEmpty}>
                            <Icon name="chart-line" size={24} color={c.textTertiary} />
                            <Text style={t.titleM}>No stacks yet</Text>
                            <Text style={[t.bodyS, { color: c.textSecondary, textAlign: 'center' }]}>Scan or type your stack to start the chart.</Text>
                        </View>
                    )}
                </Card>

                <View style={s.tabs}>
                    <Pill label="Timeline" selected={tab === 'timeline'} onPress={() => setTab('timeline')} />
                    <Pill label="Chips" selected={tab === 'chips'} onPress={() => setTab('chips')} />
                    <Pill label="Media" selected={tab === 'media'} onPress={() => setTab('media')} />
                </View>

                {tab === 'timeline' ? (
                    timeline.length === 0 ? (
                        <Text style={[t.bodyM, { color: c.textTertiary }]}>Every stack you scan or type lands here, and stays editable.</Text>
                    ) : (
                        <View style={{ gap: 8 }}>
                            {timeline.map((x) => (
                                <TimelineItem
                                    key={x.id}
                                    snap={x}
                                    day={multiDay ? dayOf(x) : null}
                                    onPress={() => (x.photo_url ? openSnapshot(x) : editSnapshot(x))}
                                    onEdit={() => editSnapshot(x)}
                                />
                            ))}
                        </View>
                    )
                ) : null}

                {tab === 'chips' ? (
                    <View style={{ gap: 12 }}>
                        {chips.length === 0 ? (
                            <Text style={[t.bodyM, { color: c.textTertiary }]}>No chips yet. Photograph each denomination once, so scans can read values.</Text>
                        ) : (
                            <Card>
                                {chips.map((chip, i) => (
                                    <View key={chip.id} style={[s.chipRow, i < chips.length - 1 && s.divider]}>
                                        <ChipThumb uri={chip.photo_url} hex={chip.color} size={40} />
                                        <Text style={[t.numM, { flex: 1 }]}>{formatChipValue(chip.value)}</Text>
                                        <Text style={[t.bodyS, { color: c.textTertiary }]}>{chip.color_name ?? '—'}</Text>
                                    </View>
                                ))}
                            </Card>
                        )}
                        <Button label={chips.length ? 'Manage chips' : 'Add chips'} icon={chips.length ? 'layers' : 'camera'} variant="secondary" onPress={openChips} />
                    </View>
                ) : null}

                {tab === 'media' ? (
                    photos.length === 0 ? (
                        <Text style={[t.bodyM, { color: c.textTertiary }]}>Photos of scanned stacks show up here.</Text>
                    ) : (
                        <View style={s.media}>
                            {photos.map((x) => (
                                <Pressable key={x.id} onPress={() => openSnapshot(x)} accessibilityRole="imagebutton" accessibilityLabel={`Stack ${formatNumber(x.total_value)}`}>
                                    <Image source={{ uri: x.photo_url! }} style={s.mediaImage} />
                                </Pressable>
                            ))}
                        </View>
                    )
                ) : null}
            </ScrollView>

            <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                {finished ? (
                    <Button label={recapLabel} icon="sparkles" onPress={() => router.push({ pathname: '/busto-share', params: { eventId: ev.id } })} />
                ) : (
                    <View style={s.barRow}>
                        <Button
                            label="Scan stack"
                            icon="scan"
                            onPress={() => router.push({ pathname: '/select-event', params: { eventId: ev.id } })}
                            style={{ flex: 1 }}
                        />
                        <IconButton icon="pencil" size={56} onPress={() => router.push({ pathname: '/type-stack', params: { eventId: ev.id } })} accessibilityLabel="Type stack" />
                        <IconButton icon="trophy" size={56} onPress={openFinish} accessibilityLabel="Finish event" />
                    </View>
                )}
            </View>
        </View>
    );
}

function TimelineItem({ snap, day, onPress, onEdit }: { snap: Snapshot; day: number | null; onPress: () => void; onEdit: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const typed = snap.source === 'typed';
    const bb = snap.big_blind ? ` · ${Math.round(snap.total_value / snap.big_blind)} BB` : '';
    const meta = [day ? `Day ${day}` : null, timeOf(snap.created_at), typed ? 'typed' : 'scanned', snap.notes].filter(Boolean).join(' · ');
    return (
        <Pressable onPress={onPress} style={({ pressed }) => [s.item, pressed && { opacity: 0.85 }]}>
            {snap.photo_url ? (
                <Image source={{ uri: snap.photo_url }} style={s.thumb} />
            ) : (
                <View style={[s.thumb, s.thumbTile]}>
                    <Icon name={typed ? 'type' : 'scan'} size={20} color={c.textSecondary} />
                </View>
            )}
            <View style={{ flex: 1, gap: 3 }}>
                <Text style={t.numM} numberOfLines={1}>{snap.total_value === 0 ? 'Busted' : `${formatNumber(snap.total_value)}${bb}`}</Text>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{meta}</Text>
            </View>
            <IconButton icon="pencil" variant="plain" size={36} iconColor={c.textSecondary} onPress={onEdit} accessibilityLabel="Edit stack" />
        </Pressable>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    fill: { flex: 1, backgroundColor: c.canvas },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    header: { height: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
    content: { paddingHorizontal: SIDE, paddingTop: 8, gap: 18 },
    result: {
        flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14,
        borderRadius: radius.lg, borderWidth: 1.5, backgroundColor: c.surface,
    },
    chartCard: { padding: 16, gap: 12, borderRadius: radius.xl },
    chartTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    dayPills: { flexDirection: 'row', gap: 6 },
    dayPill: { height: 32, paddingHorizontal: 12 },
    chartEmpty: { alignItems: 'center', gap: 8, paddingVertical: 28 },
    legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendDot: { width: 7, height: 7, borderRadius: 4 },
    legendDash: { width: 12, height: 2, borderRadius: 1, marginLeft: 10 },
    tabs: { flexDirection: 'row', gap: 8 },
    item: {
        flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: radius.lg,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    thumb: { width: 48, height: 48, borderRadius: 12 },
    thumbTile: { backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
    chipRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borderStrong },
    media: { flexDirection: 'row', flexWrap: 'wrap', gap: MEDIA_GAP },
    mediaImage: { width: MEDIA_SIZE, height: MEDIA_SIZE, borderRadius: radius.md, backgroundColor: c.raised },
    bar: {
        position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 12, paddingHorizontal: SIDE,
        backgroundColor: c.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderStrong,
    },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
