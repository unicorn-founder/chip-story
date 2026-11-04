// app/event-detail.tsx
//
// One event: the info strip, the current stack against the starting stack (with
// Bust), the stack chart card that opens the shareable poster, the event's chip
// types and the snapshot history. Matches "Event detail — full scroll" and
// "Event detail — new event (empty)" on the Figma App screens page.
import React, {useCallback, useRef, useState} from 'react';
import {
    View, Text, ScrollView, Pressable,
    StyleSheet, ActivityIndicator, Dimensions, Alert, Animated, PanResponder,
} from 'react-native';
import {router, useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useFocusEffect} from '@react-navigation/native';
import {supabase} from '@/services/supabase';
import Svg, {
    Path, Circle, Line, Text as SvgText, Defs,
    LinearGradient, Stop, G,
} from 'react-native-svg';
import {analytics} from "@/services/mixpanel";
import * as Haptics from 'expo-haptics';
import {color, font, radius, type} from '@/constants/design';
import {Button, IconButton} from '@/components/cs/controls';
import {Icon} from '@/components/cs/icon';
import {Glow} from '@/components/cs/art';
import {
    ChipSwatch, DeltaPill, NavBar, Pill, SectionLabel, SIDE, StatCell, StatePanel,
    abbreviate, formatNumber,
} from '@/components/cs/layout';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {money, ordinal} from '@/services/events';
import {demoEvent, demoSnapshotsFor} from '@/services/screenshot-fixtures';

const W = Dimensions.get('window').width;
// Share card: screen margin 24, card padding 18, 1pt border each side.
const CARD_CHART_W = W - SIDE * 2 - 36 - 2;

const CHART_H = 222;
const PAD = {top: 22, right: 14, bottom: 26, left: 36};

/* ── Types ── */
interface PokerEvent {
    id: string;
    name: string;
    date: string;
    buy_in: number | null;
    starting_stack: number | null;
    currency: string | null;
    location: string | null;
    result?: 'busted' | 'cashed' | 'won' | null;
    finish_place?: number | null;
    payout?: number | null;
    field_size?: number | null;
}

interface Snapshot {
    id: string;
    total_value: number;
    chip_counts: Record<string, number>;
    created_at: string;
}

interface EventChip {
    id: string;
    value: number;
    color: string | null;
    color_name: string | null;
    photo_url: string | null;
}

/* ── Helpers ── */
function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
}

/** "Mar 3 – Oct 25, 2026": from the event date to today. `withYear: false` drops the trailing year. */
function formatDate(iso: string, withYear = true) {
    if (!iso) return '—';
    const start = new Date(iso);
    const end = new Date();
    const sameYear = start.getFullYear() === end.getFullYear();
    const startStr = start.toLocaleDateString('en-US', {month: 'short', day: 'numeric', ...(!sameYear && {year: 'numeric'})});
    const endStr = end.toLocaleDateString('en-US', {month: 'short', day: 'numeric', ...(withYear && {year: 'numeric'})});
    return `${startStr} – ${endStr}`;
}

function signed(n: number) {
    return `${n >= 0 ? '+' : '−'}${formatNumber(Math.abs(n))}`;
}

function smoothPath(pts: {x: number; y: number}[]): string {
    if (pts.length === 0) return '';
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(i - 1, 0)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(i + 2, pts.length - 1)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
    }
    return d;
}

/* ── Stack chart ── */
function StackChart({
                        snapshots,
                        startingStack,
                        width = CARD_CHART_W,
                        height = CHART_H,
                        pad = PAD,
                    }: {
    snapshots: Snapshot[];
    startingStack: number | null;
    width?: number;
    height?: number;
    pad?: typeof PAD;
}) {
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    if (snapshots.length === 0) {
        return (
            <View style={[chartStyles.empty, {width}]}>
                <Icon name="trending-up" size={24} color={color.textTertiary}/>
                <Text style={type.titleM}>No snapshots yet</Text>
                <Text style={[type.bodyS, {color: color.textSecondary, textAlign: 'center'}]}>
                    Take a snapshot to start tracking your stack
                </Text>
            </View>
        );
    }

    // ── Build the full point list, prepending starting stack if available ──
    // A synthetic "start" point is plotted at x=0 so the line begins from the
    // starting stack value, not the first snapshot.
    type ChartPoint = { x: number; y: number; value: number; time: string; isStart?: boolean };

    const snapshotValues = snapshots.map(s => s.total_value);
    const allValues = startingStack != null
        ? [startingStack, ...snapshotValues]
        : snapshotValues;

    const rawMin = Math.min(...allValues);
    const rawMax = Math.max(...allValues);
    const rangePad = (rawMax - rawMin) * 0.15 || rawMax * 0.1;
    const minVal = Math.max(0, rawMin - rangePad);
    const maxVal = rawMax + rangePad;
    const range = maxVal - minVal || 1;

    // Total points on x-axis: startingStack counts as index 0 if present
    const totalPoints = startingStack != null ? snapshots.length + 1 : snapshots.length;
    const toX = (i: number) =>
        pad.left + (totalPoints === 1 ? plotW / 2 : (i / (totalPoints - 1)) * plotW);
    const toY = (v: number) =>
        pad.top + plotH - ((v - minVal) / range) * plotH;

    const points: ChartPoint[] = [];
    if (startingStack != null) {
        points.push({
            x: toX(0),
            y: toY(startingStack),
            value: startingStack,
            time: 'Start',
            isStart: true,
        });
    }
    snapshots.forEach((s, i) => {
        const idx = startingStack != null ? i + 1 : i;
        points.push({
            x: toX(idx),
            y: toY(s.total_value),
            value: s.total_value,
            time: formatTime(s.created_at),
        });
    });

    const linePath = smoothPath(points);
    const firstPt = points[0];
    const lastPt = points[points.length - 1];
    const areaPath = `${linePath} L ${lastPt.x} ${pad.top + plotH} L ${firstPt.x} ${pad.top + plotH} Z`;

    // Peak/trough are computed only among snapshot points (not the synthetic start)
    const snapshotPoints = startingStack != null ? points.slice(1) : points;
    const peakIdx = snapshotValues.indexOf(Math.max(...snapshotValues));
    const troughIdx = snapshotValues.indexOf(Math.min(...snapshotValues));
    const peakPt = snapshotPoints[peakIdx];
    const troughPt = snapshotPoints[troughIdx];

    const yTicks = [rawMax, rawMin + (2 * (rawMax - rawMin)) / 3, rawMin + (rawMax - rawMin) / 3, rawMin]
        .map(v => Math.round(v));
    const label = {fontFamily: font.mono, fontSize: 10};

    return (
        <Svg width={width} height={height}>
            <Defs>
                <LinearGradient id={`areaGrad-${width}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={color.lime} stopOpacity="0.22"/>
                    <Stop offset="100%" stopColor={color.lime} stopOpacity="0"/>
                </LinearGradient>
            </Defs>

            {/* Y-axis grid lines and labels */}
            {yTicks.map((tick, i) => {
                const y = toY(tick);
                if (y < pad.top - 1 || y > pad.top + plotH + 1) return null;
                return (
                    <G key={`grid-${i}`}>
                        <Line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y}
                              stroke={color.borderStrong} strokeWidth={1} strokeDasharray="2 4"/>
                        <SvgText x={0} y={y + 3.5} fill={color.textTertiary} {...label} textAnchor="start">
                            {abbreviate(tick)}
                        </SvgText>
                    </G>
                );
            })}

            {/* Area fill + line */}
            <Path d={areaPath} fill={`url(#areaGrad-${width})`}/>
            <Path d={linePath} fill="none" stroke={color.lime} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/>

            {/* Mid-point dots (not last, not peak/trough) */}
            {snapshotPoints.map((pt, i) => {
                if (i === snapshotPoints.length - 1) return null;
                if (i === peakIdx || i === troughIdx) return null;
                return (
                    <Circle key={`dot-${i}`} cx={pt.x} cy={pt.y} r={2.5} fill={color.surface} stroke={color.lime} strokeWidth={1.5}/>
                );
            })}

            {/* Trough marker */}
            {troughIdx !== peakIdx && troughIdx !== snapshotPoints.length - 1 && (
                <G>
                    <Circle cx={troughPt.x} cy={troughPt.y} r={5} fill={color.surface} stroke={color.negative} strokeWidth={2}/>
                    <SvgText x={troughPt.x} y={troughPt.y + 17} fill={color.negative} {...label} textAnchor="middle">
                        {abbreviate(troughPt.value)}
                    </SvgText>
                </G>
            )}

            {/* Peak marker */}
            {peakIdx !== snapshotPoints.length - 1 && (
                <G>
                    <Circle cx={peakPt.x} cy={peakPt.y} r={5} fill={color.surface} stroke={color.amber} strokeWidth={2}/>
                    <SvgText x={peakPt.x} y={peakPt.y - 10} fill={color.amber} {...label} textAnchor="middle">
                        ▲ {abbreviate(peakPt.value)}
                    </SvgText>
                </G>
            )}

            {/* Last point */}
            <Circle cx={lastPt.x} cy={lastPt.y} r={10} fill={color.lime} opacity={0.18}/>
            <Circle cx={lastPt.x} cy={lastPt.y} r={5} fill={color.lime}/>

            {/* Start point — distinct style + value label */}
            {startingStack != null ? (
                <G>
                    <Circle cx={firstPt.x} cy={firstPt.y} r={4.5} fill={color.surface} stroke={color.textTertiary} strokeWidth={1.5}/>
                    <SvgText x={firstPt.x} y={firstPt.y - 10} fill={color.textTertiary} {...label} textAnchor="middle">
                        {abbreviate(startingStack)}
                    </SvgText>
                </G>
            ) : (
                <Circle cx={firstPt.x} cy={firstPt.y} r={3} fill={color.surface} stroke={color.textTertiary} strokeWidth={1.5}/>
            )}

            {/* X-axis time labels */}
            {points.length === 1 ? (
                <SvgText x={points[0].x} y={height - 4} fill={color.textTertiary} {...label} textAnchor="middle">
                    {points[0].time}
                </SvgText>
            ) : (
                <>
                    <SvgText x={firstPt.x} y={height - 4} fill={color.textTertiary} {...label} textAnchor="start">
                        {firstPt.time}
                    </SvgText>
                    <SvgText x={lastPt.x} y={height - 4} fill={color.textTertiary} {...label} textAnchor="end">
                        {lastPt.time}
                    </SvgText>
                </>
            )}
        </Svg>
    );
}

/* ── Share card ── */
function ShareCard({
                       cardRef,
                       event,
                       snapshots,
                       latestStack,
                       delta,
                       snapshotFilter,
                       onFilterChange,
                   }: {
    cardRef: React.RefObject<View | null>;
    event: PokerEvent;
    snapshots: Snapshot[];
    latestStack: number | null;
    delta: number | null;
    snapshotFilter: 3 | 5 | 10 | null;
    onFilterChange: (v: 3 | 5 | 10 | null) => void;
}) {
    const values = snapshots.map(s => s.total_value);
    const peak = values.length > 0 ? Math.max(...values) : null;
    const isUp = delta != null && delta >= 0;
    const prevVal = snapshots.length > 1 ? snapshots[snapshots.length - 2].total_value : null;
    const roi = delta != null && prevVal != null && prevVal > 0 ? (delta / prevVal) * 100 : null;
    const hasData = snapshots.length > 0;

    return (
        <View ref={cardRef} style={shareCard.wrapper} collapsable={false}>
            <View style={shareCard.header}>
                <View style={{flex: 1, gap: 3}}>
                    <Text style={type.titleM} numberOfLines={1}>{event.name}</Text>
                    <Text style={[type.bodyS, {color: color.textTertiary}]} numberOfLines={1}>
                        {formatDate(event.date)}{event.location ? ` · ${event.location}` : ''}
                    </Text>
                </View>
                <Button
                    label="Share"
                    icon="share"
                    size="sm"
                    onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        router.push({pathname: '/event-chart-share', params: {id: event.id}});
                    }}
                    style={{alignSelf: 'center'}}
                />
            </View>

            {hasData && (
                <View style={shareCard.heroRow}>
                    <StatCell label="Current stack" value={latestStack != null ? formatNumber(latestStack) : '—'} size="l"/>
                    {delta != null && (
                        <View style={{alignItems: 'flex-end', gap: 2}}>
                            <Text style={[type.numM, {color: isUp ? color.lime : color.negative}]}>
                                {isUp ? '▲' : '▼'} {formatNumber(Math.abs(delta))}
                            </Text>
                            {roi != null && (
                                <Text style={[type.numS, {color: color.textTertiary}]}>
                                    {isUp ? '+' : '−'}{Math.abs(roi).toFixed(1)}% vs prev
                                </Text>
                            )}
                        </View>
                    )}
                </View>
            )}

            <StackChart snapshots={snapshots} startingStack={event.starting_stack}/>

            {hasData && (
                <>
                    <View style={shareCard.filterRow}>
                        {FILTER_OPTIONS.map(opt => (
                            <Pill
                                key={String(opt.value)}
                                label={opt.label}
                                selected={opt.value === snapshotFilter}
                                onPress={() => onFilterChange(opt.value)}
                                style={shareCard.filterPill}
                            />
                        ))}
                    </View>

                    <View style={shareCard.statStrip}>
                        {event.buy_in != null && (
                            <StatCell label="Buy-in" value={`$${formatNumber(event.buy_in)}`} style={shareCard.stat}/>
                        )}
                        {event.starting_stack != null && (
                            <StatCell label="Start" value={formatNumber(event.starting_stack)} style={shareCard.stat}/>
                        )}
                        {peak != null && (
                            <StatCell label="Peak" value={formatNumber(peak)} valueColor={color.amber} style={shareCard.stat}/>
                        )}
                        <StatCell label="Updates" value={String(snapshots.length)} style={shareCard.stat}/>
                    </View>
                </>
            )}
        </View>
    );
}

/* ── Swipeable snapshot row ── */
const ROW_H = 68;
const PEEK_DISTANCE = 88;
const REVEAL_THRESHOLD = 60;

function SwipeableSnapshotRow({
                                  snap,
                                  prevSnap,
                                  isFirst,
                                  isLast,
                                  onPress,
                                  onDelete,
                                  onScrollLock,
                              }: {
    snap: Snapshot;
    prevSnap: Snapshot | null;
    isFirst: boolean;
    isLast: boolean;
    onPress: () => void;
    onDelete: (id: string) => void;
    onScrollLock: (enabled: boolean) => void;
}) {
    const translateX = useRef(new Animated.Value(0)).current;
    const isRevealed = useRef(false);

    const diff = prevSnap ? snap.total_value - prevSnap.total_value : null;
    const diffUp = diff != null && diff >= 0;

    const snapBack = () => {
        isRevealed.current = false;
        onScrollLock(true);
        Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 30,
            bounciness: 6,
        }).start();
    };

    const snapOpen = () => {
        isRevealed.current = true;
        onScrollLock(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(translateX, {
            toValue: PEEK_DISTANCE,
            useNativeDriver: true,
            speed: 40,
            bounciness: 0,
        }).start();
    };

    const triggerDelete = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        Alert.alert(
            'Delete snapshot?',
            'This snapshot will be permanently removed.',
            [
                {text: 'Cancel', style: 'cancel', onPress: snapBack},
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () => {
                        Animated.timing(translateX, {
                            toValue: W,
                            duration: 240,
                            useNativeDriver: true,
                        }).start(() => onDelete(snap.id));
                    },
                },
            ]
        );
    };

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => false,
            onStartShouldSetPanResponderCapture: () => false,
            onMoveShouldSetPanResponder: (_, g) => {
                const isHorizontal = Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy) * 2.5;
                const isRightSwipe = g.dx > 0;
                const isCloseSwipe = isRevealed.current && g.dx < 0;
                return isHorizontal && (isRightSwipe || isCloseSwipe);
            },
            onMoveShouldSetPanResponderCapture: () => false,
            onPanResponderGrant: () => {
                translateX.stopAnimation();
                onScrollLock(false);
                if (isRevealed.current) {
                    translateX.setValue(PEEK_DISTANCE);
                }
            },
            onPanResponderMove: (_, g) => {
                const base = isRevealed.current ? PEEK_DISTANCE : 0;
                const raw = base + g.dx;
                if (raw <= 0) {
                    translateX.setValue(0);
                    return;
                }
                const damped = raw > PEEK_DISTANCE
                    ? PEEK_DISTANCE + (raw - PEEK_DISTANCE) * 0.12
                    : raw;
                translateX.setValue(damped);
            },
            onPanResponderRelease: (_, g) => {
                const base = isRevealed.current ? PEEK_DISTANCE : 0;
                const raw = base + g.dx;
                if (!isRevealed.current) {
                    if (raw >= REVEAL_THRESHOLD) snapOpen();
                    else snapBack();
                } else {
                    if (g.dx < -20) snapBack();
                    else snapOpen();
                }
            },
            onPanResponderTerminate: () => {
                onScrollLock(true);
                if (!isRevealed.current) snapBack();
            },
        })
    ).current;

    const actionScale = translateX.interpolate({
        inputRange: [0, PEEK_DISTANCE],
        outputRange: [0.7, 1],
        extrapolate: 'clamp',
    });
    const actionOpacity = translateX.interpolate({
        inputRange: [0, PEEK_DISTANCE * 0.4],
        outputRange: [0, 1],
        extrapolate: 'clamp',
    });
    const actionBgOpacity = translateX.interpolate({
        inputRange: [0, PEEK_DISTANCE],
        outputRange: [0, 1],
        extrapolate: 'clamp',
    });

    return (
        <View style={swipeStyles.rowWrapper}>
            <Animated.View
                style={[swipeStyles.actionBg, {opacity: actionBgOpacity, transform: [{scale: actionScale}]}]}
                pointerEvents="none"
            >
                <Animated.View style={{opacity: actionOpacity, alignItems: 'center', gap: 4}}>
                    <Icon name="trash" size={18} color={color.onAccent}/>
                    <Text style={[type.labelS, {color: color.onAccent}]}>Delete</Text>
                </Animated.View>
            </Animated.View>

            <Pressable
                style={swipeStyles.actionTouchZone}
                onPress={triggerDelete}
            />

            <Animated.View
                style={[swipeStyles.rowSlider, {transform: [{translateX}]}]}
                {...panResponder.panHandlers}
            >
                <Pressable
                    style={({pressed}) => [s.historyRow, pressed && {opacity: 0.6}]}
                    onPress={onPress}
                >
                    <View style={s.timelineCol}>
                        <View style={[s.timelineLine, isFirst && {opacity: 0}]}/>
                        {isFirst ? (
                            <View style={s.timelineDotHalo}><View style={s.timelineDotActive}/></View>
                        ) : (
                            <View style={s.timelineDot}/>
                        )}
                        <View style={[s.timelineLine, isLast && {opacity: 0}]}/>
                    </View>
                    <View style={{flex: 1, gap: 3}}>
                        <Text style={type.numM}>{formatNumber(snap.total_value)}</Text>
                        <Text style={[type.numS, {color: color.textTertiary}]}>{formatTime(snap.created_at)}</Text>
                    </View>
                    {diff != null && (
                        <Text style={[type.numS, {color: diffUp ? color.lime : color.negative}]}>
                            {signed(diff)}
                            {prevSnap && prevSnap.total_value > 0
                                ? ` (${diffUp ? '+' : '−'}${Math.abs((diff / prevSnap.total_value) * 100).toFixed(1)}%)`
                                : ''
                            }
                        </Text>
                    )}
                    <Icon name="chevron-right" size={18} color={color.textTertiary}/>
                </Pressable>
            </Animated.View>
        </View>
    );
}

/* ── Main screen ── */
export default function EventDetailScreen() {
    const {id} = useLocalSearchParams<{id: string}>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [event, setEvent] = useState<PokerEvent | null>(null);
    const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [eventChips, setEventChips] = useState<EventChip[]>([]);
    const [snapshotFilter, setSnapshotFilter] = useState<3 | 5 | 10 | null>(null);

    const shareCardRef = useRef<View>(null);
    const [initialLoad, setInitialLoad] = useState(true);

    const [archiving, setArchiving] = useState(false);
    const archivingRef = useRef(false);
    const [scrollEnabled, setScrollEnabled] = useState(true);

    const filteredSnapshots = snapshotFilter ? snapshots.slice(-snapshotFilter) : snapshots;

    async function fetchData() {
        if (SCREENSHOT_MODE) {
            const demo = demoEvent(id);
            setEvent(demo);
            setSnapshots(demoSnapshotsFor(demo.id) as unknown as Snapshot[]);
            setEventChips([...demo.event_chips].sort((a, b) => a.value - b.value));
            setLoading(false);
            setInitialLoad(false);
            return;
        }
        try {
            setError(null);
            const [eventRes, snapshotsRes, chipsRes] = await Promise.all([
                supabase
                    .from('events')
                    .select('id, name, date, buy_in, starting_stack, location, currency, result, finish_place, payout, field_size')
                    .is('archived_at', null)
                    .eq('id', id)
                    .single(),
                supabase
                    .from('stack_snapshots')
                    .select('id, total_value, chip_counts, created_at')
                    .eq('event_id', id)
                    .order('created_at', {ascending: true}),
                supabase
                    .from('event_chips')
                    .select('id, value, color, color_name, photo_url')
                    .eq('event_id', id)
                    .order('value', {ascending: true}),
            ]);
            if (eventRes.error) throw eventRes.error;
            if (snapshotsRes.error) throw snapshotsRes.error;
            if (chipsRes.error) throw chipsRes.error;
            setEvent(eventRes.data);
            setSnapshots(snapshotsRes.data ?? []);
            setEventChips(chipsRes.data ?? []);
        } catch {
            setError('Failed to load event.');
        } finally {
            setLoading(false);
            setInitialLoad(false);
        }
    }

    async function handleDeleteSnapshot(snapshotId: string) {
        const previous = snapshots;
        setSnapshots(prev => prev.filter(s => s.id !== snapshotId));
        if (SCREENSHOT_MODE) return;

        try {
            const {error} = await supabase
                .from('stack_snapshots')
                .delete()
                .eq('id', snapshotId);

            if (error) throw error;

            analytics.track('snapshot_deleted', {
                event_id: id,
                snapshot_id: snapshotId,
            });

            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (e: any) {
            setSnapshots(previous);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Delete failed', e.message ?? 'Something went wrong. Please try again.');
        }
    }

    async function handleArchive() {
        Alert.alert(
            'Delete event?',
            `"${event!.name}" will be removed from your events list. Your ${snapshots.length} snapshot${snapshots.length === 1 ? '' : 's'} will be preserved in case you want to restore it later.`,
            [
                {text: 'Cancel', style: 'cancel'},
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        if (SCREENSHOT_MODE) return;
                        if (archivingRef.current) return;
                        archivingRef.current = true;
                        setArchiving(true);

                        try {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);

                            const {error} = await supabase
                                .from('events')
                                .update({archived_at: new Date().toISOString()})
                                .eq('id', event!.id);

                            if (error) throw error;

                            analytics.track('event_archived', {
                                event_id: event!.id,
                                snapshot_count: snapshots.length,
                            });

                            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                            router.back();
                        } catch (e: any) {
                            console.error('handleArchive error:', e);
                            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                            Alert.alert('Delete failed', e.message ?? 'Something went wrong. Please try again.');
                            archivingRef.current = false;
                            setArchiving(false);
                        }
                    },
                },
            ],
        );
    }

    useFocusEffect(useCallback(() => {
        setLoading(true);
        fetchData();
    }, [id]));

    const latestStack = snapshots.length > 0 ? snapshots[snapshots.length - 1].total_value : null;
    const prevStack = snapshots.length > 1 ? snapshots[snapshots.length - 2].total_value : null;

    const deltaVsStart = latestStack != null && event?.starting_stack ? latestStack - event.starting_stack : null;

    const deltaVsPrev = latestStack != null && prevStack != null ? latestStack - prevStack : null;

    if (loading && initialLoad) {
        return (
            <View style={[s.container, {paddingTop: insets.top}]}>
                <View style={s.centered}><ActivityIndicator color={color.lime}/></View>
            </View>
        );
    }

    if (error || !event) {
        return (
            <View style={[s.container, {paddingTop: insets.top}]}>
                <NavBar onBack={() => router.back()}/>
                <View style={s.centered}>
                    <StatePanel
                        kind="error"
                        title="Something went wrong"
                        body={error ?? 'Event not found.'}
                        actionLabel="Try again"
                        actionIcon="rotate"
                        onAction={() => {setLoading(true); fetchData();}}
                    />
                </View>
            </View>
        );
    }

    const reversedSnapshots = [...snapshots].reverse();
    const openEventChips = () => router.push({pathname: '/event-chips', params: {eventId: event.id}});

    return (
        <View style={[s.container, {paddingTop: insets.top}]}>
            <NavBar
                title={event.name}
                onBack={() => {
                    if (!archiving) router.back();
                }}
                right={archiving ? (
                    <View style={s.navSpinner}><ActivityIndicator size="small" color={color.negative}/></View>
                ) : (
                    <IconButton icon="trash" iconColor={color.negative} onPress={handleArchive} accessibilityLabel="Delete event"/>
                )}
            />

            <ScrollView
                contentContainerStyle={[s.content, {paddingBottom: insets.bottom + 100}]}
                showsVerticalScrollIndicator={false}
                scrollEnabled={scrollEnabled}
            >
                <Glow width={300} height={220} tint={color.lime} opacity={0.08} style={{left: 100, top: 70}}/>

                {/* Info strip */}
                <View style={s.infoBar}>
                    <View style={s.infoItem}>
                        <Text style={[type.overline, {color: color.textTertiary}]}>Date</Text>
                        <Text style={type.labelM} numberOfLines={1}>{formatDate(event.date, false)}</Text>
                    </View>
                    {event.buy_in != null && (
                        <View style={s.infoItem}>
                            <Text style={[type.overline, {color: color.textTertiary}]}>Buy-in</Text>
                            <Text style={type.labelM} numberOfLines={1}>{formatNumber(event.buy_in)} {event.currency ?? 'USD'}</Text>
                        </View>
                    )}
                    {event.starting_stack != null && (
                        <View style={[s.infoItem, {flex: 0, alignItems: 'flex-end'}]}>
                            <Text style={[type.overline, {color: color.textTertiary}]}>Start</Text>
                            <Text style={type.labelM}>{abbreviate(event.starting_stack)}</Text>
                        </View>
                    )}
                </View>

                {/* Hero — vs starting stack */}
                {latestStack != null && (
                    <View style={s.hero}>
                        <Text style={[type.overline, {color: color.textTertiary}]}>Current stack</Text>
                        <View style={s.heroRow}>
                            <Text style={type.displayXL} numberOfLines={1} adjustsFontSizeToFit>
                                {formatNumber(latestStack)}
                            </Text>
                            {deltaVsStart != null && (
                                <View style={{gap: 4}}>
                                    <DeltaPill delta={deltaVsStart} from={event.starting_stack} style={{borderRadius: radius.full}}/>
                                    <Text style={[type.bodyS, {color: color.textTertiary}]}>vs starting stack</Text>
                                </View>
                            )}
                        </View>
                        {event.result ? (
                            <Pressable
                                onPress={() => router.push({pathname: '/finish-event', params: {eventId: event.id}})}
                                style={[s.resultBanner, {borderColor: event.result === 'busted' ? color.negative : color.lime}]}
                            >
                                <Text style={[type.overline, {color: event.result === 'busted' ? color.negative : color.lime}]}>
                                    {event.result === 'busted' ? 'Busted' : event.result === 'won' ? 'Won' : 'Cashed'}
                                </Text>
                                <Text style={[type.labelM, {flex: 1}]} numberOfLines={1}>
                                    {event.finish_place ? `${ordinal(event.finish_place)}${event.field_size ? ` of ${formatNumber(event.field_size)}` : ''}` : 'Result recorded'}
                                </Text>
                                {event.buy_in != null && event.payout != null ? (
                                    <Text style={[type.numM, {color: event.payout - event.buy_in >= 0 ? color.lime : color.negative}]}>
                                        {money(event.payout - event.buy_in, event.currency ?? 'USD', true)}
                                    </Text>
                                ) : null}
                            </Pressable>
                        ) : (
                            <Button
                                label="Finish event"
                                icon="trophy"
                                variant="secondary"
                                onPress={() => router.push({pathname: '/finish-event', params: {eventId: event.id}})}
                            />
                        )}
                    </View>
                )}

                {/* Share card */}
                <ShareCard
                    cardRef={shareCardRef}
                    event={event}
                    snapshots={filteredSnapshots}
                    latestStack={latestStack}
                    delta={deltaVsPrev}
                    snapshotFilter={snapshotFilter}
                    onFilterChange={setSnapshotFilter}
                />

                {/* Chip types */}
                <View style={s.section}>
                    <SectionLabel
                        label="Chip types"
                        count={eventChips.length}
                        action={eventChips.length > 0 ? 'Manage' : undefined}
                        onAction={openEventChips}
                    />

                    {eventChips.length === 0 ? (
                        <Pressable
                            style={({pressed}) => [s.addChipsCard, pressed && {opacity: 0.8}]}
                            onPress={openEventChips}
                        >
                            <View style={s.addChipsTile}>
                                <Icon name="camera" size={22} color={color.onAccent}/>
                            </View>
                            <View style={{flex: 1, gap: 2}}>
                                <Text style={type.labelL}>Add chip types</Text>
                                <Text style={[type.bodyS, {color: color.textSecondary}]}>Photograph each denomination in play</Text>
                            </View>
                            <Icon name="chevron-right" size={18} color={color.lime}/>
                        </Pressable>
                    ) : (
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            style={{marginHorizontal: -SIDE}}
                            contentContainerStyle={{gap: 8, paddingHorizontal: SIDE}}
                        >
                            {eventChips.map(chip => (
                                <View key={chip.id} style={s.chipPill}>
                                    <ChipSwatch hex={chip.color} size={28}/>
                                    <View>
                                        <Text style={type.numM}>{abbreviate(chip.value)}</Text>
                                        <Text style={[type.bodyS, {color: color.textTertiary}]}>{chip.color_name ?? '—'}</Text>
                                    </View>
                                </View>
                            ))}
                        </ScrollView>
                    )}
                </View>

                {/* History */}
                <View style={[s.section, {gap: 4}]}>
                    <SectionLabel label="History" count={`${snapshots.length} snapshots`} style={{marginBottom: 8}}/>

                    {snapshots.length === 0 ? (
                        <Text style={[type.bodyM, {color: color.textSecondary}]}>Take your first snapshot to start tracking</Text>
                    ) : (
                        reversedSnapshots.map((snap, i) => {
                            const prevSnap = reversedSnapshots[i + 1] ?? null;
                            return (
                                <SwipeableSnapshotRow
                                    key={snap.id}
                                    snap={snap}
                                    prevSnap={prevSnap}
                                    isFirst={i === 0}
                                    isLast={i === reversedSnapshots.length - 1}
                                    onPress={() => router.push({
                                        pathname: '/snapshot-detail',
                                        params: {
                                            snapshotId: snap.id,
                                            snapshotIds: reversedSnapshots.map(s => s.id).join(','),
                                        }
                                    })}
                                    onDelete={handleDeleteSnapshot}
                                    onScrollLock={setScrollEnabled}
                                />
                            );
                        })
                    )}
                </View>
            </ScrollView>

            <Fab
                onPress={() => router.push({pathname: '/select-event', params: {eventId: event.id}})}
                bottom={insets.bottom}
            />
        </View>
    );
}

function Fab({onPress, bottom}: {onPress: () => void; bottom: number}) {
    return (
        <View style={[s.fab, {bottom}]}>
            <IconButton
                icon="plus"
                variant="lime"
                size={56}
                accessibilityLabel="Add snapshot"
                onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    onPress();
                }}
            />
        </View>
    );
}

const FILTER_OPTIONS: { label: string; value: 3 | 5 | 10 | null }[] = [
    {label: 'Last 3', value: 3},
    {label: 'Last 5', value: 5},
    {label: 'Last 10', value: 10},
    {label: 'All', value: null},
];

/* ── Swipe styles ── */
const swipeStyles = StyleSheet.create({
    rowWrapper: {
        position: 'relative',
        overflow: 'hidden',
        height: ROW_H,
    },
    actionBg: {
        position: 'absolute',
        left: 0, top: 4,
        width: PEEK_DISTANCE - 8, height: ROW_H - 8,
        borderRadius: 16,
        backgroundColor: color.negative,
        alignItems: 'center',
        justifyContent: 'center',
    },
    actionTouchZone: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: PEEK_DISTANCE,
    },
    rowSlider: {
        backgroundColor: color.canvas,
    },
});

/* ── Chart styles ── */
const chartStyles = StyleSheet.create({
    empty: {
        alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: color.canvas, borderRadius: radius.md + 2,
        paddingVertical: 36, paddingHorizontal: 24,
    },
});

/* ── Share card styles ── */
const shareCard = StyleSheet.create({
    wrapper: {
        backgroundColor: color.surface, borderRadius: radius.lg + 4,
        borderWidth: 1, borderColor: color.borderSubtle,
        padding: 18, gap: 14, overflow: 'hidden',
    },
    header: {flexDirection: 'row', alignItems: 'center', gap: 12},
    heroRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end'},
    filterRow: {flexDirection: 'row', gap: 6},
    filterPill: {height: 34},
    statStrip: {
        flexDirection: 'row', borderTopWidth: 1, borderTopColor: color.borderSubtle,
        paddingTop: 14, gap: 8,
    },
    stat: {flex: 1},
});

/* ── Screen styles ── */
const s = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.canvas},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12},
    navSpinner: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
    content: {paddingHorizontal: SIDE, paddingTop: 6, gap: 22},
    infoBar: {
        flexDirection: 'row', gap: 12, backgroundColor: color.surface,
        borderRadius: radius.lg - 2, borderWidth: 1, borderColor: color.borderSubtle,
        paddingVertical: 12, paddingHorizontal: 16,
    },
    infoItem: {flex: 1, gap: 4},
    resultBanner: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1.5},
    hero: {gap: 10},
    heroRow: {flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap'},
    section: {gap: 12},
    addChipsCard: {
        flexDirection: 'row', alignItems: 'center', gap: 14,
        backgroundColor: color.limeSoft, borderRadius: radius.lg,
        borderWidth: 1.5, borderColor: 'rgba(212,232,21,0.45)', borderStyle: 'dashed',
        padding: 16,
    },
    addChipsTile: {
        width: 44, height: 44, borderRadius: 12, backgroundColor: color.lime,
        alignItems: 'center', justifyContent: 'center',
    },
    chipPill: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        backgroundColor: color.surface, borderRadius: radius.full,
        borderWidth: 1, borderColor: color.borderSubtle,
        paddingLeft: 6, paddingRight: 14, paddingVertical: 6,
    },
    historyRow: {flexDirection: 'row', alignItems: 'center', gap: 14, height: ROW_H, paddingRight: 4},
    timelineCol: {width: 14, height: ROW_H, alignItems: 'center'},
    timelineLine: {flex: 1, width: 1.5, backgroundColor: color.borderStrong},
    timelineDot: {
        width: 8, height: 8, borderRadius: 4,
        backgroundColor: color.canvas, borderWidth: 1.5, borderColor: color.textTertiary,
    },
    timelineDotHalo: {
        width: 14, height: 14, borderRadius: 7, backgroundColor: color.limeSoft,
        alignItems: 'center', justifyContent: 'center',
    },
    timelineDotActive: {width: 9, height: 9, borderRadius: 5, backgroundColor: color.lime},
    fab: {
        position: 'absolute', right: SIDE,
        shadowColor: color.lime, shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: {width: 0, height: 8},
    },
});
