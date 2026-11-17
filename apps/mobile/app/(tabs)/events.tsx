// app/(tabs)/events.tsx
//
// Events (Figma "v2 · Events"): lifetime net with ROI and cashes, the event
// running now as a photo card that opens Live, a filter by game type, and every
// other event by month — each with a photo from its timeline, its result and
// where it finished. Rows open event-detail. Hand reels from any event sit at
// the bottom. New events start from the + sheet.

import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ImageBackground, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { StatePanel, abbreviate, formatNumber } from '@/components/cs/layout';
import { FilterPills } from '@/components/cs/segmented';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import { AmbientGlow } from '@/components/live/ambient-glow';
import { HandDraftsRow } from '@/components/hand/drafts-row';
import { eventCover } from '@/components/timeline/build';
import { formatDate, t as i18n } from '@/lib/i18n';
import { fetchMoments, type Moment } from '@/services/moments';
import {
    fetchEventsWithSnapshots, latestSnapshot, lifetimeStats, money, netResult, ordinal, pickLiveEvent,
    type EventWithSnapshots, type GameType,
} from '@/services/events';

const STACKS_PHOTO = require('@/assets/images/onboarding-stacks.jpg');

type Filter = 'all' | GameType;
const FILTERS: { key: Filter; label: string }[] = [
    { key: 'all', get label() { return i18n.events.eventsTab.filterAll; } },
    { key: 'tournament', get label() { return i18n.events.eventsTab.filterTournaments; } },
    { key: 'cash', get label() { return i18n.events.eventsTab.filterCash; } },
    { key: 'home', get label() { return i18n.events.eventsTab.filterHome; } },
];

const dateOf = (e: EventWithSnapshots) => new Date(e.date ? `${e.date}T12:00:00` : e.created_at);

/** "November", "November 2025"; capitalised as a heading where the language writes months in lower case. */
function monthLabel(d: Date): string {
    const label = formatDate(d, d.getFullYear() === new Date().getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
}

export default function EventsScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [events, setEvents] = useState<EventWithSnapshots[] | null>(null);
    const [moments, setMoments] = useState<Moment[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');

    const load = useCallback(async () => {
        try {
            setError(null);
            const all = await fetchEventsWithSnapshots();
            setEvents(all);
            setMoments(await fetchMoments(all.map((e) => e.id)));
        } catch {
            setError(i18n.events.eventsTab.loadFailed);
        } finally {
            setRefreshing(false);
        }
    }, []);
    useFocusEffect(useCallback(() => { void load(); }, [load]));

    const refresh = <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={c.accentInk} />;
    const header = <View style={s.title}><Text style={t.displayL}>{i18n.events.eventsTab.title}</Text></View>;

    if (!events) {
        return (
            <View style={[s.container, { paddingTop: insets.top }]}>
                {header}
                <View style={s.centered}>
                    {error ? (
                        <StatePanel kind="error" title={i18n.events.shared.errorTitle} body={error} actionLabel={i18n.common.tryAgain} actionIcon="rotate" onAction={() => void load()} />
                    ) : <ActivityIndicator color={c.accentInk} />}
                </View>
            </View>
        );
    }

    if (events.length === 0) {
        return (
            <ScrollView style={s.container} contentContainerStyle={[s.content, { paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]} refreshControl={refresh}>
                <AmbientGlow strength={0.6} />
                {header}
                {/* First run: a teaser of the net chart, then the ask. */}
                <View style={[s.teaser, { backgroundColor: c.surface }]}>
                    <Text style={[t.labelS, { color: c.textTertiary }]}>{i18n.events.eventsTab.teaserLabel}</Text>
                    <TeaserChart color={c.accentInk} />
                </View>
                <View style={{ gap: 8 }}>
                    <Text style={t.titleL}>{i18n.events.eventsTab.emptyTitle}</Text>
                    <Text style={[t.bodyM, { color: c.textSecondary }]}>{i18n.events.eventsTab.emptyBody}</Text>
                </View>
                <Button label={i18n.events.eventsTab.addFirst} icon="plus" onPress={() => router.push('/add-event')} />
                <Button label={i18n.events.eventsTab.addPast} variant="ghost" onPress={() => router.push('/add-event')} />
                {/* Hand reels need no event: made without one, or on the web (lib/sync/reels.ts). */}
                <View style={{ paddingTop: 14 }}><HandDraftsRow title={i18n.events.shared.handReels} /></View>
            </ScrollView>
        );
    }

    const stats = lifetimeStats(events);
    const live = pickLiveEvent(events);
    const places = events.map((e) => e.finish_place).filter((p): p is number => !!p);
    const best = places.length ? Math.min(...places) : null;
    const rest = events.filter((e) => e.id !== live?.id && (filter === 'all' || e.game_type === filter));
    const months: { label: string; events: EventWithSnapshots[] }[] = [];
    for (const e of [...rest].sort((a, b) => dateOf(b).getTime() - dateOf(a).getTime())) {
        const d = dateOf(e);
        const label = monthLabel(d);
        const group = months[months.length - 1];
        if (group?.label === label) group.events.push(e);
        else months.push({ label, events: [e] });
    }

    return (
        <View style={s.container}>
            <AmbientGlow strength={0.6} />
            <ScrollView contentContainerStyle={{ paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }} refreshControl={refresh} showsVerticalScrollIndicator={false}>
                <View style={s.side}>{header}</View>

                <View style={[s.side, { gap: 4, paddingBottom: 18 }]}>
                    <Text style={[t.labelS, { color: c.textTertiary }]}>{i18n.events.eventsTab.lifetimeNet(stats.currency)}</Text>
                    <View style={s.row}>
                        <Text style={[t.numXL, { color: stats.finished ? c.text : c.textTertiary, flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit>
                            {stats.finished ? money(stats.net, stats.currency, true) : '—'}
                        </Text>
                        {stats.roi != null ? (
                            <View style={[s.pill, { backgroundColor: stats.roi >= 0 ? c.positiveSoft : c.negativeSoft }]}>
                                <Text style={[t.numS, { color: stats.roi >= 0 ? c.positive : c.negative }]}>{i18n.events.eventsTab.roi(i18n.events.format.percent(formatNumber(Math.round(stats.roi))))}</Text>
                            </View>
                        ) : null}
                    </View>
                    <Text style={[t.caption, { color: c.textTertiary }]}>
                        {stats.finished
                            ? [i18n.events.eventsTab.events(stats.events), i18n.events.eventsTab.cashes(stats.cashes), best ? i18n.events.eventsTab.bestFinish(ordinal(best)) : null].filter(Boolean).join('  ·  ')
                            : i18n.events.eventsTab.finishToSee}
                    </Text>
                </View>

                {live ? <NowPlaying e={live} cover={eventCover(live, moments)} /> : null}

                <FilterPills options={FILTERS} value={filter} onChange={setFilter} style={{ paddingBottom: 8 }} />

                <View style={s.side}>
                    {months.map((m) => (
                        <View key={m.label}>
                            <Text style={[t.labelS, s.month, { color: c.textTertiary }]}>{m.label}</Text>
                            {m.events.map((e, i) => (
                                <React.Fragment key={e.id}>
                                    {i > 0 ? <View style={[s.divider, { backgroundColor: c.hairline }]} /> : null}
                                    <EventRow e={e} cover={eventCover(e, moments)} onPress={() => router.push({ pathname: '/event-detail', params: { id: e.id } })} />
                                </React.Fragment>
                            ))}
                        </View>
                    ))}
                    {months.length === 0 ? <Text style={[t.bodyM, { color: c.textTertiary, paddingTop: 12 }]}>{i18n.events.eventsTab.noneOfKind}</Text> : null}
                    <View style={{ paddingTop: 22 }}><HandDraftsRow title={i18n.events.shared.handReels} /></View>
                </View>
            </ScrollView>
        </View>
    );
}

function NowPlaying({ e, cover }: { e: EventWithSnapshots; cover: string | null }) {
    const router = useRouter();
    const { t } = useTheme();
    const s = useStyles(makeStyles);
    const last = latestSnapshot(e);
    const line = [
        last ? i18n.events.eventsTab.stackChips(formatNumber(last.total_value)) : null,
        last?.big_blind ? i18n.events.shared.blinds(abbreviate(last.big_blind / 2), abbreviate(last.big_blind)) : null,
        last?.players_remaining ? i18n.events.eventsTab.left(formatNumber(last.players_remaining)) : null,
    ].filter(Boolean).join('  ·  ');
    return (
        <View style={{ paddingHorizontal: 16, paddingBottom: 18 }}>
            <Pressable onPress={() => router.navigate({ pathname: '/', params: { eventId: e.id } })} accessibilityRole="button" accessibilityLabel={i18n.events.eventsTab.liveNowA11y(e.name)}>
                <ImageBackground source={cover ? { uri: cover } : STACKS_PHOTO} style={s.now} imageStyle={{ borderRadius: 24 }} resizeMode="cover">
                    <LinearGradient
                        colors={['rgba(8,8,15,0.92)', 'rgba(8,8,15,0.35)', 'rgba(8,8,15,0.2)']}
                        locations={[0, 0.75, 1]}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={StyleSheet.absoluteFill}
                    />
                    <View style={{ flex: 1, gap: 4 }}>
                        <View style={[s.row, { gap: 6, paddingBottom: 6 }]}>
                            <View style={s.liveDot} />
                            <Text style={[t.caption, { color: 'rgba(255,255,255,0.8)' }]}>{i18n.events.eventsTab.liveNow}</Text>
                        </View>
                        <Text style={[t.titleM, { color: '#FFFFFF' }]} numberOfLines={1}>{e.name}</Text>
                        {line ? <Text style={[t.bodyS, { color: 'rgba(255,255,255,0.7)' }]} numberOfLines={1}>{line}</Text> : null}
                    </View>
                    <View style={s.nowGo}><Icon name="chevron-right" size={18} color="#FFFFFF" /></View>
                </ImageBackground>
            </Pressable>
        </View>
    );
}

function EventRow({ e, cover, onPress }: { e: EventWithSnapshots; cover: string | null; onPress: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const net = netResult(e);
    const last = latestSnapshot(e);
    const d = dateOf(e);
    const sub = [formatDate(d, { month: 'short', day: 'numeric' }), e.location, e.buy_in != null ? i18n.events.shared.buyIn(money(e.buy_in, e.currency)) : null]
        .filter(Boolean).join('  ·  ');
    const place = e.result === 'busted'
        ? (e.finish_place ? i18n.events.eventsTab.out(ordinal(e.finish_place)) : i18n.events.result.busted)
        : e.finish_place
            ? (e.field_size ? i18n.events.eventsTab.placeOf(ordinal(e.finish_place), formatNumber(e.field_size)) : ordinal(e.finish_place))
            : e.result ? i18n.events.result.cashed : i18n.events.result.noResult;
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.eventRow, pressed && { opacity: 0.7 }]}>
            {cover ? (
                <Image source={{ uri: cover }} style={[s.thumb, { backgroundColor: c.raised }]} contentFit="cover" />
            ) : (
                <View style={[s.thumb, s.monogram, { backgroundColor: c.surface }]}>
                    <Text style={[t.titleM, { color: c.textTertiary }]}>{e.name.trim()[0]?.toUpperCase() ?? '·'}</Text>
                </View>
            )}
            <View style={{ flex: 1, gap: 3 }}>
                <Text style={t.labelL} numberOfLines={1}>{e.name}</Text>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{sub}</Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 3 }}>
                {net != null ? (
                    <Text style={[t.numM, { color: net >= 0 ? c.positive : c.negative }]}>{money(net, e.currency, true)}</Text>
                ) : last ? (
                    <Text style={[t.numM, { color: c.textSecondary }]}>{abbreviate(last.total_value)}</Text>
                ) : null}
                <Text style={[t.caption, { color: c.textTertiary }]}>{net != null || e.result ? place : last ? i18n.events.eventsTab.chipsUnit : i18n.events.result.noResult}</Text>
            </View>
        </Pressable>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: 20, gap: 16 },
    side: { paddingHorizontal: 20 },
    title: { paddingTop: 10, paddingBottom: 12, minHeight: 64, justifyContent: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
    teaser: { padding: 18, gap: 12, borderRadius: radius.xl },
    now: { height: 132, borderRadius: 24, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', padding: 18 },
    liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.positive },
    nowGo: {
        width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
        backgroundColor: 'rgba(13,13,23,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
    },
    month: { paddingTop: 14, paddingBottom: 4 },
    eventRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
    thumb: { width: 54, height: 54, borderRadius: 14 },
    monogram: { alignItems: 'center', justifyContent: 'center' },
    divider: { height: 1, marginLeft: 68 },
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
