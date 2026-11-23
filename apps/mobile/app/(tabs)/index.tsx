// app/(tabs)/index.tsx
//
// Live (Figma "v2 · Live — Stats", "Live — Timeline", "Live — Nothing running"):
// the event you are playing right now. The header switches events and the
// avatar opens Profile. Stats is the stack — big, with its chart against the
// starting stack — then big blinds, the average stack and the field, and what
// is on the timeline so far. Timeline is every stack, photo, hand reel and note
// of the event, newest first. Nothing is added here: the + in the tab bar is
// the one way in, except chips — the Stats card opens the event's chips, since
// new denominations come into play mid-tournament. With nothing running it
// offers to start or repeat an event.

import React, { useCallback, useMemo, useState } from 'react';
import {
    ActivityIndicator, Alert, ImageBackground, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { ChipStackRow, StatePanel, abbreviate, formatNumber } from '@/components/cs/layout';
import { FilterPills, Segmented } from '@/components/cs/segmented';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import { AmbientGlow } from '@/components/live/ambient-glow';
import { ProfileButton, useAccountEmail, useAccountUsername } from '@/components/live/profile-button';
import { StackAreaChart } from '@/components/live/stack-area-chart';
import { Timeline } from '@/components/timeline/timeline';
import { TIMELINE_FILTERS, buildTimeline, filterTimeline, timelineCounts, type TimelineFilter } from '@/components/timeline/build';
import { confirmDeleteHandDraft, confirmDeleteReplay, openHandDraft } from '@/components/hand/drafts-row';
import { useReplays } from '@/lib/replay/store';
import { REPLAY_ROUTES } from '@/lib/replay/routes';
import { useHandDrafts } from '@/lib/hand/store';
import { formatNumber as formatDecimal, formatTime, t as i18n } from '@/lib/i18n';
import { deleteMoment, fetchMoments, type Moment } from '@/services/moments';
import {
    fetchEventsWithSnapshots, latestSnapshot, pickLiveEvent,
    type EventWithSnapshots, type Snapshot,
} from '@/services/events';

const STACKS_PHOTO = require('@/assets/images/onboarding-stacks.jpg');

const timeOf = (iso: string | number) => formatTime(iso);

/** A stack in big blinds, one decimal in the app's locale: "24.5" / "24,5". */
const inBlinds = (stack: number, bb: number) => formatDecimal(stack / bb, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function greeting() {
    const h = new Date().getHours();
    const g = i18n.events.live;
    return h < 12 ? g.goodMorning : h < 18 ? g.goodAfternoon : g.goodEvening;
}

function played(fromIso: string): string {
    const mins = Math.max(0, Math.round((Date.now() - new Date(fromIso).getTime()) / 60_000));
    return mins < 60
        ? i18n.events.format.minutes(mins)
        : i18n.events.format.hoursMinutes(Math.floor(mins / 60), String(mins % 60).padStart(2, '0'));
}

type View_ = 'stats' | 'timeline';

export default function LiveScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c } = useTheme();
    const s = useStyles(makeStyles);

    const [events, setEvents] = useState<EventWithSnapshots[] | null>(null);
    const [moments, setMoments] = useState<Moment[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [view, setView] = useState<View_>('stats');
    const [filter, setFilter] = useState<TimelineFilter>('all');
    const drafts = useHandDrafts();
    const replays = useReplays();

    // The event switcher (and a new event started live) hands back `eventId`. It
    // can outlive that event, so a finished or missing one falls back to the auto pick.
    const { eventId } = useLocalSearchParams<{ eventId?: string }>();

    const load = useCallback(async () => {
        try {
            setError(null);
            const all = await fetchEventsWithSnapshots();
            setEvents(all);
            const live = all.find((e) => e.id === eventId && !e.result) ?? pickLiveEvent(all);
            setMoments(live ? await fetchMoments([live.id]) : []);
        } catch {
            setError(i18n.events.live.loadFailed);
        } finally {
            setRefreshing(false);
        }
    }, [eventId]);

    useFocusEffect(useCallback(() => { void load(); }, [load]));

    const chosen = events?.find((e) => e.id === eventId && !e.result) ?? null;
    const live = chosen ?? (events ? pickLiveEvent(events) : null);
    const entries = useMemo(() => (live ? buildTimeline(live, moments, drafts, replays) : []), [live, moments, drafts, replays]);
    const refresh = <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={c.accentInk} />;

    if (!events && !error) {
        return <View style={[s.container, s.centered]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    if (error) {
        return (
            <View style={[s.container, s.centered]}>
                <StatePanel kind="error" title={i18n.events.shared.errorTitle} body={error} actionLabel={i18n.common.tryAgain} actionIcon="rotate" onAction={() => void load()} />
            </View>
        );
    }

    if (!live) return <NothingRunning last={events?.[0] ?? null} refresh={refresh} />;

    const counts = timelineCounts(entries);
    const openSwitcher = () => router.push({ pathname: '/event-switcher', params: { eventId: live.id } });
    const openStack = (snap: Snapshot) => router.push(snap.source === 'scan' && snap.photo_url
        // Scanned stacks edit on the confirm screen, with their chips; typed ones on the keypad.
        ? { pathname: '/chip-detail', params: { snapshotId: snap.id, eventId: live.id } }
        : { pathname: '/type-stack', params: { eventId: live.id, snapshotId: snap.id } });
    const removeMoment = (m: Moment) => {
        Alert.alert(m.kind === 'photo' ? i18n.events.shared.deletePhoto : i18n.events.shared.deleteNote, undefined, [
            { text: i18n.common.cancel, style: 'cancel' },
            {
                text: i18n.common.delete, style: 'destructive',
                onPress: () => void deleteMoment(m.id).then(load).catch(() => Alert.alert(i18n.events.shared.couldNotDelete, i18n.events.shared.pleaseTryAgain)),
            },
        ]);
    };

    return (
        <View style={s.container}>
            <AmbientGlow />
            <ScrollView
                contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }}
                refreshControl={refresh}
                showsVerticalScrollIndicator={false}
            >
                <LiveHeader event={live} onSwitch={openSwitcher} onShare={() => router.push({ pathname: '/share-timeline', params: { eventId: live.id } })} />
                <View style={s.side}>
                    <Segmented
                        options={[{ key: 'stats', label: i18n.events.shared.stats }, { key: 'timeline', label: i18n.events.shared.timeline, count: counts.all }]}
                        value={view}
                        onChange={setView}
                    />
                </View>
                {view === 'stats' ? (
                    <LiveStats event={live} counts={counts} onTimeline={() => setView('timeline')} />
                ) : (
                    <View style={{ paddingTop: 16, gap: 22 }}>
                        <FilterPills options={TIMELINE_FILTERS} value={filter} onChange={setFilter} />
                        <View style={s.side}>
                            <Timeline
                                entries={filterTimeline(entries, filter)}
                                event={live}
                                empty={i18n.events.live.timelineEmpty}
                                onStack={openStack}
                                onReel={(d) => openHandDraft(router, d)}
                                onReelLongPress={confirmDeleteHandDraft}
                                onReplay={(r) => router.push(REPLAY_ROUTES.replay(r.id))}
                                onReplayLongPress={confirmDeleteReplay}
                                onMomentLongPress={removeMoment}
                            />
                        </View>
                    </View>
                )}
            </ScrollView>
        </View>
    );
}

function LiveHeader({ event, onSwitch, onShare }: { event: EventWithSnapshots; onSwitch: () => void; onShare: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const bb = latestSnapshot(event)?.big_blind ?? null;
    const meta = ['Live', bb ? i18n.events.shared.blinds(abbreviate(bb / 2), abbreviate(bb)) : event.location].filter(Boolean).join('  ·  ');
    return (
        <View style={s.header}>
            <Pressable onPress={onSwitch} accessibilityRole="button" accessibilityHint={i18n.events.live.switchEvent} style={{ flex: 1, gap: 4 }}>
                <View style={s.titleRow}>
                    <Text style={[t.titleM, { flexShrink: 1 }]} numberOfLines={1}>{event.name}</Text>
                    <Icon name="chevron-down" size={16} color={c.textTertiary} />
                </View>
                <View style={s.titleRow}>
                    <View style={[s.liveDot, { backgroundColor: c.positive, shadowColor: c.positive }]} />
                    <Text style={[t.caption, { color: c.textSecondary }]} numberOfLines={1}>{meta}</Text>
                </View>
            </Pressable>
            <IconButton icon="share" onPress={onShare} size={40} accessibilityLabel={i18n.events.live.shareTimeline} />
            <ProfileButton />
        </View>
    );
}

function LiveStats({ event, counts, onTimeline }: {
    event: EventWithSnapshots;
    counts: ReturnType<typeof timelineCounts>;
    onTimeline: () => void;
}) {
    const router = useRouter();
    const { width } = useWindowDimensions();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const snaps = event.stack_snapshots;
    const last = latestSnapshot(event);
    const prev = snaps.length > 1 ? snaps[snaps.length - 2] : null;
    const stack = last?.total_value ?? event.starting_stack ?? 0;
    const bb = last?.big_blind ?? null;
    const players = last?.players_remaining ?? null;
    const field = last?.total_players ?? event.field_size ?? null;
    const avg = players && field && event.starting_stack ? (field * event.starting_stack) / players : null;
    const series = [event.starting_stack ?? snaps[0]?.total_value ?? 0, ...snaps.map((x) => x.total_value)];
    const delta = last && prev ? last.total_value - prev.total_value : null;
    const since = [prev ? i18n.events.live.since(timeOf(prev.created_at)) : null, bb ? i18n.events.shared.bb(inBlinds(stack, bb)) : null].filter(Boolean).join('  ·  ');
    const firstAt = snaps[0]?.created_at ?? event.created_at;
    const chips = [...(event.event_chips ?? [])].sort((a, b) => a.value - b.value);

    return (
        <View>
            <View style={[s.side, { paddingTop: 28, gap: 6 }]}>
                <Text style={[t.labelS, { color: c.textTertiary }]}>{i18n.events.live.yourStack}</Text>
                <Text style={t.numHero} numberOfLines={1} adjustsFontSizeToFit>{formatNumber(stack)}</Text>
                <View style={[s.titleRow, { gap: 8, paddingTop: 4 }]}>
                    {delta ? (
                        <View style={[s.deltaPill, { backgroundColor: delta > 0 ? c.positiveSoft : c.negativeSoft }]}>
                            <Text style={[t.numS, { color: delta > 0 ? c.positive : c.negative }]}>{delta > 0 ? '+' : '−'}{formatNumber(Math.abs(delta))}</Text>
                        </View>
                    ) : null}
                    {since ? <Text style={[t.caption, { color: c.textTertiary }]}>{since}</Text> : null}
                </View>
            </View>

            {snaps.length >= 2 || (snaps.length === 1 && snaps[0].total_value !== event.starting_stack) ? (
                <View style={{ paddingTop: 12 }}>
                    <StackAreaChart values={series} start={event.starting_stack} width={width} />
                    <View style={[s.side, s.axis]}>
                        <Text style={[t.caption, { color: c.textTertiary }]}>{timeOf(firstAt)}</Text>
                        <Text style={[t.caption, { color: c.textTertiary }]}>{i18n.events.live.now}</Text>
                    </View>
                </View>
            ) : (
                <View style={[s.side, { paddingTop: 20 }]}>
                    <View style={[s.noChart, { borderColor: c.borderSubtle }]}>
                        <Icon name="chart-line" size={20} color={c.textTertiary} />
                        <Text style={[t.bodyS, { color: c.textSecondary, flex: 1 }]}>{i18n.events.live.chartStarts}</Text>
                    </View>
                </View>
            )}

            <View style={[s.side, s.stats]}>
                <Stat value={bb ? inBlinds(stack, bb) : '—'} label={i18n.events.live.bigBlinds} />
                <View style={[s.vDivider, { backgroundColor: c.borderSubtle }]} />
                <Stat value={avg ? abbreviate(Math.round(avg)) : '—'} label={i18n.events.live.avgStack} />
                <View style={[s.vDivider, { backgroundColor: c.borderSubtle }]} />
                <Stat value={players ? formatNumber(players) : '—'} label={field ? i18n.events.live.leftOf(formatNumber(field)) : i18n.events.live.playersLeft} />
            </View>

            <View style={[s.side, { paddingTop: 24, gap: 10 }]}>
                <Pressable onPress={onTimeline} accessibilityRole="button" accessibilityLabel={i18n.events.live.openTimeline} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}>
                    <Mini value={played(firstAt)} label={i18n.events.live.played} wide />
                    <Mini value={String(counts.photos)} label={i18n.events.live.photos} />
                    <Mini value={String(counts.reels)} label={i18n.events.live.reels} />
                    <Mini value={String(counts.notes)} label={i18n.events.live.notes} />
                    <Icon name="chevron-right" size={16} color={c.textTertiary} />
                </Pressable>
                {/* New denominations come into play as the blinds go up; this is where to add them. */}
                <Pressable
                    onPress={() => router.push({ pathname: '/event-chips', params: { eventId: event.id } })}
                    accessibilityRole="button"
                    accessibilityLabel={chips.length ? i18n.events.live.addOrEditChips : i18n.events.shared.addChips}
                    style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
                >
                    {chips.length ? <ChipStackRow colors={chips.map((x) => x.color)} size={22} max={5} /> : <Icon name="layers" size={20} color={c.textTertiary} />}
                    <View style={{ flex: 1, gap: 2 }}>
                        <Text style={t.labelM}>{chips.length ? i18n.events.shared.chips(chips.length) : i18n.events.shared.noChipsYet}</Text>
                        <Text style={[t.caption, { color: c.textTertiary }]} numberOfLines={1}>
                            {chips.length ? i18n.events.live.chipsUpTo(formatNumber(chips[chips.length - 1].value)) : i18n.events.live.chipsHint}
                        </Text>
                    </View>
                    <Icon name="plus" size={18} color={c.accentInk} />
                </Pressable>
                <Pressable
                    onPress={() => router.push({ pathname: '/finish-event', params: { eventId: event.id } })}
                    accessibilityRole="button"
                    style={({ pressed }) => [s.finish, pressed && { opacity: 0.7 }]}
                >
                    <Icon name="trophy" size={16} color={c.textSecondary} />
                    <Text style={[t.labelM, { color: c.textSecondary }]}>{i18n.events.shared.finishEvent}</Text>
                </Pressable>
            </View>
        </View>
    );
}

function Stat({ value, label }: { value: string; label: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, gap: 4 }}>
            <Text style={t.numL} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text style={[t.caption, { color: c.textTertiary }]} numberOfLines={1}>{label}</Text>
        </View>
    );
}

function Mini({ value, label, wide = false }: { value: string; label: string; wide?: boolean }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: wide ? 1.7 : 1, gap: 2 }}>
            <Text style={t.numM} numberOfLines={1}>{value}</Text>
            <Text style={[t.caption, { color: c.textTertiary }]}>{label}</Text>
        </View>
    );
}

function NothingRunning({ last, refresh }: { last: EventWithSnapshots | null; refresh: React.ReactElement<React.ComponentProps<typeof RefreshControl>> }) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const email = useAccountEmail();
    // The username set in Profile; until there is one, a guess from the email.
    const username = useAccountUsername();
    const guess = email ? email.split('@')[0].split(/[._-]/)[0] : '';
    const name = username ?? (guess ? `${guess[0].toUpperCase()}${guess.slice(1)}` : '');
    return (
        <View style={s.container}>
            <AmbientGlow strength={0.7} />
            <ScrollView contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom, gap: 12 }} refreshControl={refresh}>
                <View style={s.header}>
                    <View style={{ flex: 1, gap: 2 }}>
                        <Text style={t.titleM} numberOfLines={1}>{name ? `${greeting()}, ${name}` : greeting()}</Text>
                        <Text style={[t.caption, { color: c.textTertiary }]}>{i18n.events.live.noEventRunning}</Text>
                    </View>
                    <ProfileButton />
                </View>
                <View style={{ paddingHorizontal: 16 }}>
                    <ImageBackground source={STACKS_PHOTO} style={s.startCard} imageStyle={{ borderRadius: 30 }} resizeMode="cover">
                        <LinearGradient
                            colors={['rgba(8,8,15,0.1)', 'rgba(8,8,15,0.25)', 'rgba(8,8,15,0.95)']}
                            locations={[0, 0.45, 1]}
                            style={StyleSheet.absoluteFill}
                        />
                        <View style={{ padding: 22, gap: 12 }}>
                            <Text style={[t.displayM, { color: '#FFFFFF' }]}>{i18n.events.live.playingTonight}</Text>
                            <Text style={[t.bodyM, { color: 'rgba(255,255,255,0.75)' }]}>{i18n.events.live.startPitch}</Text>
                            <Pressable
                                onPress={() => router.push('/add-event')}
                                accessibilityRole="button"
                                style={({ pressed }) => [s.whiteButton, pressed && { opacity: 0.85 }]}
                            >
                                <Icon name="plus" size={18} color="#11142A" />
                                <Text style={[t.labelL, { color: '#11142A' }]}>{i18n.events.live.startEvent}</Text>
                            </Pressable>
                        </View>
                    </ImageBackground>
                </View>
                {last ? (
                    <View style={{ paddingHorizontal: 16 }}>
                        <Pressable onPress={() => router.push('/add-event')} accessibilityRole="button" style={({ pressed }) => [s.repeat, pressed && { opacity: 0.85 }]}>
                            <View style={[s.repeatIcon, { backgroundColor: c.raised }]}><Icon name="rotate" size={18} color={c.textSecondary} /></View>
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={t.labelL} numberOfLines={1}>{i18n.events.live.repeat(last.name)}</Text>
                                <Text style={[t.bodyS, { color: c.textTertiary }]}>{i18n.events.live.repeatSub}</Text>
                            </View>
                            <Icon name="chevron-right" size={16} color={c.textTertiary} />
                        </Pressable>
                    </View>
                ) : null}
            </ScrollView>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    centered: { alignItems: 'center', justifyContent: 'center' },
    side: { paddingHorizontal: 20 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 18 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    liveDot: { width: 7, height: 7, borderRadius: 4, shadowOpacity: 0.6, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } },
    deltaPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
    axis: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 8 },
    noChart: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed' },
    stats: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 26 },
    vDivider: { width: 1, height: 36 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16, borderRadius: 22, backgroundColor: c.surface },
    finish: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12 },
    startCard: { height: 452, borderRadius: 30, overflow: 'hidden', justifyContent: 'flex-end' },
    whiteButton: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        height: 52, borderRadius: 16, backgroundColor: '#FFFFFF', marginTop: 2,
    },
    repeat: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: 22, backgroundColor: c.surface },
    repeatIcon: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
