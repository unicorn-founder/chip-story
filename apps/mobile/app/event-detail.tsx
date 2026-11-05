// app/event-detail.tsx
//
// Event detail (Figma "v2 · Event detail"): the newest photo from the event as
// a header fading into the page, its name, then the result — place, net and
// prize once finished; stack, big blinds and players left while it runs. Below,
// the same Stats | Timeline as Live: the stack chart and the event's chips, or
// every stack, photo, hand reel and note. Share opens the chart poster; the
// more menu manages chips, finishes or edits the result, and deletes (archives)
// the event. The bottom bar adds to the timeline while it runs and makes the
// recap once it's finished.

import React, { useCallback, useMemo, useState } from 'react';
import {
    ActivityIndicator, Alert, ImageBackground, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { analytics } from '@/services/mixpanel';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_MOMENTS, demoEvent, demoEventsWithSnapshots } from '@/services/screenshot-fixtures';
import {
    fetchEvent, latestSnapshot, money, netResult, ordinal,
    type EventWithSnapshots, type Snapshot,
} from '@/services/events';
import { deleteMoment, fetchMoments, type Moment } from '@/services/moments';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { StatePanel, formatNumber } from '@/components/cs/layout';
import { Segmented } from '@/components/cs/segmented';
import { StackAreaChart } from '@/components/live/stack-area-chart';
import { Timeline } from '@/components/timeline/timeline';
import { buildTimeline, eventCover, timelineCounts } from '@/components/timeline/build';
import { confirmDeleteHandDraft, openHandDraft } from '@/components/hand/drafts-row';
import { useHandDrafts } from '@/lib/hand/store';
import type { SavedChip } from '@/components/event/chip-capture';
import { formatChipValue } from '@/components/event/chip-capture';
import { ChipThumb } from '@/components/event/chip-row';

const STACKS_PHOTO = require('@/assets/images/stacks-header.jpg');
const HERO_H = 340;

export default function EventDetailRoute() {
    return (
        <AppThemeProvider statusBarStyle="light">
            <EventDetail />
        </AppThemeProvider>
    );
}

type Tab = 'stats' | 'timeline';

/** "2026-10-24" as a local date (new Date() would read it as UTC midnight). */
function localDate(ymd: string): Date {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d);
}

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
        event: demoEventsWithSnapshots().find((e) => e.id === d.id)!,
        chips: [...d.event_chips].sort((a, b) => a.value - b.value),
    };
}

function EventDetail() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const drafts = useHandDrafts();

    const [event, setEvent] = useState<EventWithSnapshots | null>(null);
    const [chips, setChips] = useState<SavedChip[]>([]);
    const [moments, setMoments] = useState<Moment[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<Tab>('timeline');
    const [archiving, setArchiving] = useState(false);

    const load = useCallback(async () => {
        if (SCREENSHOT_MODE) {
            const demo = demoDetail(id);
            setEvent(demo.event);
            setChips(demo.chips);
            setMoments(DEMO_MOMENTS);
            setLoaded(true);
            return;
        }
        try {
            setError(null);
            const [e, chipsRes, ms] = await Promise.all([
                fetchEvent(id),
                supabase.from('event_chips').select('id, value, color, color_name, photo_url').eq('event_id', id).order('value', { ascending: true }),
                fetchMoments([id]),
            ]);
            if (chipsRes.error) throw chipsRes.error;
            if (!e) throw new Error('Event not found.');
            setEvent(e);
            setChips((chipsRes.data ?? []) as SavedChip[]);
            setMoments(ms);
        } catch (e) {
            setError(e instanceof Error && e.message === 'Event not found.' ? e.message : 'Failed to load event.');
        } finally {
            setLoaded(true);
        }
    }, [id]);

    useFocusEffect(useCallback(() => { void load(); }, [load]));

    const entries = useMemo(() => (event ? buildTimeline(event, moments, drafts) : []), [event, moments, drafts]);

    if (!loaded) {
        return <View style={[s.fill, s.centered]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    if (error || !event) {
        return (
            <View style={[s.fill, { paddingTop: insets.top }]}>
                <View style={s.nav}><IconButton icon="chevron-left" onPress={() => router.back()} accessibilityLabel="Back" /></View>
                <View style={s.centered}>
                    <StatePanel kind="error" title="Something went wrong" body={error ?? 'Event not found.'} actionLabel="Try again" actionIcon="rotate" onAction={() => void load()} />
                </View>
            </View>
        );
    }

    const ev = event;
    const snaps = ev.stack_snapshots;
    const last = latestSnapshot(ev);
    const net = netResult(ev);
    const finished = !!ev.result;
    const start = ev.date ? localDate(ev.date) : new Date(ev.created_at);
    const end = ev.finished_at ? new Date(ev.finished_at) : last ? new Date(last.created_at) : start;
    const subtitle = [dateRange(start, end), ev.location, ev.buy_in != null ? `${money(ev.buy_in, ev.currency)} buy-in` : null].filter(Boolean).join('  ·  ');
    const cover = eventCover(ev, moments);
    const values = [ev.starting_stack ?? snaps[0]?.total_value ?? 0, ...snaps.map((x) => x.total_value)];
    const peak = snaps.length ? Math.max(...snaps.map((x) => x.total_value)) : null;
    const snapshotIds = [...snaps].reverse().map((x) => x.id).join(',');

    const openSnapshot = (x: Snapshot) => router.push({ pathname: '/snapshot-detail', params: { snapshotId: x.id, snapshotIds } });
    const editSnapshot = (x: Snapshot) => router.push({ pathname: '/type-stack', params: { eventId: ev.id, snapshotId: x.id } });
    const openFinish = () => router.push({ pathname: '/finish-event', params: { eventId: ev.id } });
    const openChips = () => router.push({ pathname: '/event-chips', params: { eventId: ev.id } });
    const removeMoment = (m: Moment) => {
        Alert.alert(m.kind === 'photo' ? 'Delete this photo?' : 'Delete this note?', undefined, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => void deleteMoment(m.id).then(load).catch(() => Alert.alert('Could not delete it', 'Please try again.')) },
        ]);
    };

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
    const place = ev.finish_place ? ordinal(ev.finish_place) : ev.result === 'busted' ? 'Busted' : ev.result === 'won' ? 'Won' : 'Cashed';
    const results: { value: string; label: string; color?: string }[] = finished
        ? [
            { value: place, label: ev.field_size ? `of ${formatNumber(ev.field_size)} players` : 'place' },
            { value: net != null ? money(net, ev.currency, true) : '—', label: 'net', color: net == null ? undefined : net >= 0 ? c.positive : c.negative },
            { value: ev.payout != null ? money(ev.payout, ev.currency) : '—', label: 'prize' },
        ]
        : [
            { value: last ? formatNumber(last.total_value) : '—', label: 'stack' },
            { value: last?.big_blind ? (last.total_value / last.big_blind).toFixed(1) : '—', label: 'big blinds' },
            { value: last?.players_remaining ? formatNumber(last.players_remaining) : '—', label: last?.total_players ? `left of ${formatNumber(last.total_players)}` : 'players left' },
        ];

    return (
        <View style={s.fill}>
            <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>
                <ImageBackground source={cover ? { uri: cover } : STACKS_PHOTO} style={{ height: HERO_H }} resizeMode="cover">
                    <LinearGradient
                        colors={['rgba(8,8,15,0.55)', 'rgba(8,8,15,0.1)', `${c.canvas}8C`, `${c.canvas}F2`, c.canvas]}
                        locations={[0, 0.3, 0.62, 0.85, 1]}
                        style={StyleSheet.absoluteFill}
                    />
                    <View style={s.heroCopy}>
                        <Text style={[t.caption, { color: c.textSecondary }]} numberOfLines={1}>{subtitle}</Text>
                        <Text style={t.displayM} numberOfLines={2}>{ev.name}</Text>
                    </View>
                </ImageBackground>

                <View style={s.results}>
                    {results.map((r, i) => (
                        <React.Fragment key={r.label}>
                            {i > 0 ? <View style={[s.vDivider, { backgroundColor: c.borderSubtle }]} /> : null}
                            <Pressable onPress={finished ? openFinish : undefined} disabled={!finished} style={{ flex: 1, gap: 4 }}>
                                <Text style={[t.numL, r.color ? { color: r.color } : null]} numberOfLines={1} adjustsFontSizeToFit>{r.value}</Text>
                                <Text style={[t.caption, { color: c.textTertiary }]} numberOfLines={1}>{r.label}</Text>
                            </Pressable>
                        </React.Fragment>
                    ))}
                </View>

                <View style={s.side}>
                    <Segmented
                        options={[{ key: 'stats', label: 'Stats' }, { key: 'timeline', label: 'Timeline', count: timelineCounts(entries).all }]}
                        value={tab}
                        onChange={setTab}
                    />
                </View>

                {tab === 'timeline' ? (
                    <View style={[s.side, { paddingTop: 22 }]}>
                        <Timeline
                            entries={entries}
                            event={ev}
                            empty="Every stack, photo, hand reel and note from this event lands here."
                            onStack={(x) => (x.photo_url ? openSnapshot(x) : editSnapshot(x))}
                            onReel={(d) => openHandDraft(router, d)}
                            onReelLongPress={confirmDeleteHandDraft}
                            onMomentLongPress={removeMoment}
                        />
                    </View>
                ) : (
                    <View style={{ paddingTop: 22, gap: 22 }}>
                        {snaps.length ? (
                            <View>
                                <View style={[s.side, s.chartHead]}>
                                    <Text style={[t.labelS, { color: c.textTertiary }]}>Stack</Text>
                                    {peak != null ? <Text style={[t.caption, { color: c.textTertiary }]}>{`Peak ${formatNumber(peak)}`}</Text> : null}
                                </View>
                                <StackAreaChart values={values} start={ev.starting_stack} width={width} />
                            </View>
                        ) : (
                            <View style={[s.side, s.chartEmpty]}>
                                <Icon name="chart-line" size={24} color={c.textTertiary} />
                                <Text style={t.titleM}>No stacks yet</Text>
                                <Text style={[t.bodyS, { color: c.textSecondary, textAlign: 'center' }]}>Scan or type your stack to start the chart.</Text>
                            </View>
                        )}
                        <View style={[s.side, { gap: 10 }]}>
                            <Text style={[t.labelS, { color: c.textTertiary }]}>Chips</Text>
                            {chips.length === 0 ? (
                                <Text style={[t.bodyM, { color: c.textTertiary }]}>No chips yet. Photograph each denomination once, so scans can read values.</Text>
                            ) : (
                                <View style={[s.group, { backgroundColor: c.surface }]}>
                                    {chips.map((chip, i) => (
                                        <View key={chip.id} style={[s.chipRow, i < chips.length - 1 && { borderBottomWidth: 1, borderBottomColor: c.hairline }]}>
                                            <ChipThumb uri={chip.photo_url} hex={chip.color} size={36} />
                                            <Text style={[t.numM, { flex: 1 }]}>{formatChipValue(chip.value)}</Text>
                                            <Text style={[t.bodyS, { color: c.textTertiary }]}>{chip.color_name ?? '—'}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                            <Button label={chips.length ? 'Manage chips' : 'Add chips'} icon={chips.length ? 'layers' : 'camera'} variant="secondary" size="sm" onPress={openChips} style={{ alignSelf: 'flex-start' }} />
                        </View>
                    </View>
                )}
            </ScrollView>

            <View style={[s.nav, { top: insets.top + 4 }]}>
                <GlassButton icon="chevron-left" label="Back" onPress={() => { if (!archiving) router.back(); }} />
                <View style={{ flex: 1 }} />
                {archiving ? (
                    <ActivityIndicator color="#FFFFFF" style={{ width: 38 }} />
                ) : (
                    <>
                        <GlassButton icon="share" label="Share chart" onPress={() => router.push({ pathname: '/event-chart-share', params: { id: ev.id } })} />
                        <GlassButton icon="more" label="More" onPress={more} />
                    </>
                )}
            </View>

            <LinearGradient colors={[`${c.canvas}00`, c.canvas]} locations={[0, 0.35]} style={[s.bar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                {finished ? (
                    <Button label={recapLabel} icon="sparkles" onPress={() => router.push({ pathname: '/busto-share', params: { eventId: ev.id } })} />
                ) : (
                    <View style={s.barRow}>
                        <Button label="Add to timeline" icon="plus" onPress={() => router.push({ pathname: '/capture', params: { eventId: ev.id } } as Href)} style={{ flex: 1 }} />
                        <IconButton icon="trophy" size={56} onPress={openFinish} accessibilityLabel="Finish event" />
                    </View>
                )}
            </LinearGradient>
        </View>
    );
}

function GlassButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
    const s = useStyles(makeStyles);
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={({ pressed }) => [s.glass, pressed && { opacity: 0.7 }]}>
            <Icon name={icon} size={18} color="#FFFFFF" />
        </Pressable>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    fill: { flex: 1, backgroundColor: c.canvas },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    side: { paddingHorizontal: 20 },
    nav: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 },
    glass: {
        width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
        backgroundColor: 'rgba(13,13,23,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
    },
    heroCopy: { position: 'absolute', left: 20, right: 20, bottom: 6, gap: 4 },
    results: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
    vDivider: { width: 1, height: 36 },
    chartHead: { flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 4 },
    chartEmpty: { alignItems: 'center', gap: 8, paddingVertical: 28 },
    group: { borderRadius: radius.lg, overflow: 'hidden' },
    chipRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
    bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 28, paddingHorizontal: 20 },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
