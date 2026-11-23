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
import { confirmDeleteHandDraft, confirmDeleteReplay, openHandDraft } from '@/components/hand/drafts-row';
import { useReplays } from '@/lib/replay/store';
import { REPLAY_ROUTES } from '@/lib/replay/routes';
import { useHandDrafts } from '@/lib/hand/store';
import { formatDate, formatNumber as formatDecimal, t as i18n } from '@/lib/i18n';
import type { SavedChip } from '@/components/event/chip-capture';
import { colorLabel, formatChipValue } from '@/components/event/chip-capture';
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

/** "Oct 24", "Oct 24 – 25", "Oct 30 – Nov 2", in the app's language. */
function dateRange(from: Date, to: Date): string {
    const md = (d: Date) => formatDate(d, { month: 'short', day: 'numeric' });
    if (from.toDateString() === to.toDateString() || to < from) return md(from);
    return from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()
        ? i18n.events.format.sameMonth({ from: md(from), to: md(to), fromDay: from.getDate(), toDay: to.getDate() })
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
    const replays = useReplays();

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
            if (!e) throw new Error('Event not found.'); // matched below, never shown
            setEvent(e);
            setChips((chipsRes.data ?? []) as SavedChip[]);
            setMoments(ms);
        } catch (e) {
            setError(e instanceof Error && e.message === 'Event not found.' ? i18n.events.detail.notFound : i18n.events.detail.loadFailed);
        } finally {
            setLoaded(true);
        }
    }, [id]);

    useFocusEffect(useCallback(() => { void load(); }, [load]));

    const entries = useMemo(() => (event ? buildTimeline(event, moments, drafts, replays) : []), [event, moments, drafts, replays]);

    if (!loaded) {
        return <View style={[s.fill, s.centered]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    if (error || !event) {
        return (
            <View style={[s.fill, { paddingTop: insets.top }]}>
                <View style={s.nav}><IconButton icon="chevron-left" onPress={() => router.back()} accessibilityLabel={i18n.common.back} /></View>
                <View style={s.centered}>
                    <StatePanel kind="error" title={i18n.events.shared.errorTitle} body={error ?? i18n.events.detail.notFound} actionLabel={i18n.common.tryAgain} actionIcon="rotate" onAction={() => void load()} />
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
    const subtitle = [dateRange(start, end), ev.location, ev.buy_in != null ? i18n.events.shared.buyIn(money(ev.buy_in, ev.currency)) : null].filter(Boolean).join('  ·  ');
    const cover = eventCover(ev, moments);
    const values = [ev.starting_stack ?? snaps[0]?.total_value ?? 0, ...snaps.map((x) => x.total_value)];
    const peak = snaps.length ? Math.max(...snaps.map((x) => x.total_value)) : null;
    const snapshotIds = [...snaps].reverse().map((x) => x.id).join(',');

    const openSnapshot = (x: Snapshot) => router.push({ pathname: '/snapshot-detail', params: { snapshotId: x.id, snapshotIds } });
    const editSnapshot = (x: Snapshot) => router.push({ pathname: '/type-stack', params: { eventId: ev.id, snapshotId: x.id } });
    const openFinish = () => router.push({ pathname: '/finish-event', params: { eventId: ev.id } });
    const openChips = () => router.push({ pathname: '/event-chips', params: { eventId: ev.id } });
    const removeMoment = (m: Moment) => {
        Alert.alert(m.kind === 'photo' ? i18n.events.shared.deletePhoto : i18n.events.shared.deleteNote, undefined, [
            { text: i18n.common.cancel, style: 'cancel' },
            {
                text: i18n.common.delete, style: 'destructive',
                onPress: () => void deleteMoment(m.id).then(load).catch(() => Alert.alert(i18n.events.shared.couldNotDelete, i18n.events.shared.pleaseTryAgain)),
            },
        ]);
    };

    function archive() {
        Alert.alert(
            i18n.events.detail.deleteTitle,
            i18n.events.detail.deleteBody(ev.name, snaps.length),
            [
                { text: i18n.common.cancel, style: 'cancel' },
                {
                    text: i18n.common.delete, style: 'destructive', onPress: async () => {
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
                            Alert.alert(i18n.events.detail.deleteFailed, e instanceof Error ? e.message : i18n.common.somethingWentWrongRetry);
                            setArchiving(false);
                        }
                    },
                },
            ],
        );
    }

    function more() {
        Alert.alert(ev.name, undefined, [
            { text: i18n.events.shared.manageChips, onPress: openChips },
            { text: finished ? i18n.events.detail.editResult : i18n.events.shared.finishEvent, onPress: openFinish },
            { text: i18n.events.detail.deleteEvent, style: 'destructive', onPress: archive },
            { text: i18n.common.cancel, style: 'cancel' },
        ]);
    }

    const copy = i18n.events.detail;
    const recapLabel = ev.result === 'busted' ? copy.bustRecap : ev.result === 'won' ? copy.winRecap : copy.cashRecap;
    const place = ev.finish_place
        ? ordinal(ev.finish_place)
        : ev.result === 'busted' ? i18n.events.result.busted : ev.result === 'won' ? i18n.events.result.won : i18n.events.result.cashed;
    const results: { value: string; label: string; color?: string }[] = finished
        ? [
            { value: place, label: ev.field_size ? copy.ofPlayers(formatNumber(ev.field_size)) : copy.place },
            { value: net != null ? money(net, ev.currency, true) : '—', label: copy.net, color: net == null ? undefined : net >= 0 ? c.positive : c.negative },
            { value: ev.payout != null ? money(ev.payout, ev.currency) : '—', label: copy.prize },
        ]
        : [
            { value: last ? formatNumber(last.total_value) : '—', label: copy.stack },
            {
                value: last?.big_blind ? formatDecimal(last.total_value / last.big_blind, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—',
                label: copy.bigBlinds,
            },
            { value: last?.players_remaining ? formatNumber(last.players_remaining) : '—', label: last?.total_players ? copy.leftOf(formatNumber(last.total_players)) : copy.playersLeft },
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
                        options={[{ key: 'stats', label: i18n.events.shared.stats }, { key: 'timeline', label: i18n.events.shared.timeline, count: timelineCounts(entries).all }]}
                        value={tab}
                        onChange={setTab}
                    />
                </View>

                {tab === 'timeline' ? (
                    <View style={[s.side, { paddingTop: 22 }]}>
                        <Timeline
                            entries={entries}
                            event={ev}
                            empty={copy.timelineEmpty}
                            onStack={(x) => (x.photo_url ? openSnapshot(x) : editSnapshot(x))}
                            onReel={(d) => openHandDraft(router, d)}
                            onReelLongPress={confirmDeleteHandDraft}
                                onReplay={(r) => router.push(REPLAY_ROUTES.replay(r.id))}
                                onReplayLongPress={confirmDeleteReplay}
                            onMomentLongPress={removeMoment}
                        />
                    </View>
                ) : (
                    <View style={{ paddingTop: 22, gap: 22 }}>
                        {snaps.length ? (
                            <View>
                                <View style={[s.side, s.chartHead]}>
                                    <Text style={[t.labelS, { color: c.textTertiary }]}>{copy.stackLabel}</Text>
                                    {peak != null ? <Text style={[t.caption, { color: c.textTertiary }]}>{copy.peak(formatNumber(peak))}</Text> : null}
                                </View>
                                <StackAreaChart values={values} start={ev.starting_stack} width={width} />
                            </View>
                        ) : (
                            <View style={[s.side, s.chartEmpty]}>
                                <Icon name="chart-line" size={24} color={c.textTertiary} />
                                <Text style={t.titleM}>{i18n.events.shared.noStacksYet}</Text>
                                <Text style={[t.bodyS, { color: c.textSecondary, textAlign: 'center' }]}>{copy.chartEmpty}</Text>
                            </View>
                        )}
                        <View style={[s.side, { gap: 10 }]}>
                            <Text style={[t.labelS, { color: c.textTertiary }]}>{copy.chipsLabel}</Text>
                            {chips.length === 0 ? (
                                <Text style={[t.bodyM, { color: c.textTertiary }]}>{`${i18n.events.shared.noChipsYet}. ${i18n.events.shared.chipsWhy}`}</Text>
                            ) : (
                                <View style={[s.group, { backgroundColor: c.surface }]}>
                                    {chips.map((chip, i) => (
                                        <View key={chip.id} style={[s.chipRow, i < chips.length - 1 && { borderBottomWidth: 1, borderBottomColor: c.hairline }]}>
                                            <ChipThumb uri={chip.photo_url} hex={chip.color} size={36} />
                                            <Text style={[t.numM, { flex: 1 }]}>{formatChipValue(chip.value)}</Text>
                                            <Text style={[t.bodyS, { color: c.textTertiary }]}>{colorLabel(chip.color_name) ?? '—'}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                            <Button label={chips.length ? i18n.events.shared.manageChips : i18n.events.shared.addChips} icon={chips.length ? 'layers' : 'camera'} variant="secondary" size="sm" onPress={openChips} style={{ alignSelf: 'flex-start' }} />
                        </View>
                    </View>
                )}
            </ScrollView>

            <View style={[s.nav, { top: insets.top + 4 }]}>
                <GlassButton icon="chevron-left" label={i18n.common.back} onPress={() => { if (!archiving) router.back(); }} />
                <View style={{ flex: 1 }} />
                {archiving ? (
                    <ActivityIndicator color="#FFFFFF" style={{ width: 38 }} />
                ) : (
                    <>
                        <GlassButton icon="share" label={copy.shareChart} onPress={() => router.push({ pathname: '/event-chart-share', params: { id: ev.id } })} />
                        <GlassButton icon="more" label={copy.more} onPress={more} />
                    </>
                )}
            </View>

            <LinearGradient colors={[`${c.canvas}00`, c.canvas]} locations={[0, 0.35]} style={[s.bar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                {finished ? (
                    <Button label={recapLabel} icon="sparkles" onPress={() => router.push({ pathname: '/busto-share', params: { eventId: ev.id } })} />
                ) : (
                    <View style={s.barRow}>
                        <Button label={copy.addToTimeline} icon="plus" onPress={() => router.push({ pathname: '/capture', params: { eventId: ev.id } } as Href)} style={{ flex: 1 }} />
                        <IconButton icon="trophy" size={56} onPress={openFinish} accessibilityLabel={i18n.events.shared.finishEvent} />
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
