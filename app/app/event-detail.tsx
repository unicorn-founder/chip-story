// app/event-detail.tsx
import React, {useCallback, useRef, useState} from 'react';
import {
    View, Text, ScrollView, Pressable,
    StyleSheet, ActivityIndicator, Dimensions, Alert, Animated, PanResponder,
} from 'react-native';
import {router, useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useFocusEffect} from '@react-navigation/native';
import {IconSymbol} from '@/components/ui/icon-symbol';
import {supabase} from '@/services/supabase';
import Svg, {
    Path, Circle, Line, Text as SvgText, Defs,
    LinearGradient, Stop, G,
} from 'react-native-svg';
import * as Sharing from 'expo-sharing';
import {analytics} from "@/services/mixpanel";
import * as Haptics from 'expo-haptics';

/* ── Design tokens ── */
const ACCENT = '#D4E815';
const BG = '#0e100f';
const SURFACE = '#171a17';
const SURFACE2 = '#1e221e';
const BORDER = '#252925';
const TEXT_PRIMARY = '#f0f2f0';
const TEXT_DIM = '#7a837a';
const MUTED = '#3d453d';
const DANGER = '#ef4444';
const SUCCESS = '#4ade80';

const W = Dimensions.get('window').width;
const SCREEN_CHART_W = W - 40;
const SHARE_CHART_W = W - 40 - 32 - 2;

const STICKER_W = 300;
const STICKER_CHART_W = STICKER_W - 24;

const CHART_H = 220;
const STICKER_CHART_H = 160;
const PAD = {top: 24, right: 20, bottom: 36, left: 56};
const STICKER_PAD = {top: 16, right: 12, bottom: 28, left: 44};

/* ── Types ── */
interface PokerEvent {
    id: string;
    name: string;
    date: string;
    buy_in: number | null;
    starting_stack: number | null;
    currency: string | null;
    location: string | null;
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

function formatDate(iso: string) {
    if (!iso) return '—';
    const start = new Date(iso);
    const end = new Date();
    const sameYear = start.getFullYear() === end.getFullYear();
    const startStr = start.toLocaleDateString('en-US', {month: 'short', day: 'numeric', ...(!sameYear && {year: 'numeric'})});
    const endStr = end.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
    return `${startStr} – ${endStr}`;
}
function abbreviate(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
    return n.toString();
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

/* ── Shared chart renderer ── */
function StackChart({
                        snapshots,
                        startingStack,
                        width = SCREEN_CHART_W,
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
            <View style={[chartStyles.container, {width}]}>
                <View style={chartStyles.empty}>
                    <IconSymbol name="chart.line.uptrend.xyaxis" size={32} color={MUTED}/>
                    <Text style={chartStyles.emptyText}>No snapshots yet</Text>
                    <Text style={chartStyles.emptyHint}>Take a snapshot to start tracking your stack</Text>
                </View>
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

    // Build points array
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

    const yTicks = [rawMin, rawMin + (rawMax - rawMin) / 3, rawMin + (2 * (rawMax - rawMin)) / 3, rawMax]
        .map(v => Math.round(v));
    const fontSize = width < 320 ? 8 : 10;

    return (
        <View style={chartStyles.container}>
            <Svg width={width} height={height}>
                <Defs>
                    <LinearGradient id={`areaGrad-${width}`} x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor={ACCENT} stopOpacity="0.25"/>
                        <Stop offset="100%" stopColor={ACCENT} stopOpacity="0.01"/>
                    </LinearGradient>
                </Defs>

                {/* Y-axis grid lines and labels */}
                {yTicks.map((tick, i) => {
                    const y = toY(tick);
                    if (y < pad.top || y > pad.top + plotH) return null;
                    return (
                        <G key={`grid-${i}`}>
                            <Line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke={BORDER} strokeWidth={1}/>
                            <SvgText x={pad.left - 4} y={y + 4} fill={TEXT_DIM} fontSize={fontSize} textAnchor="end">
                                {abbreviate(tick)}
                            </SvgText>
                        </G>
                    );
                })}

                {/* Area fill + line */}
                <Path d={areaPath} fill={`url(#areaGrad-${width})`}/>
                <Path d={linePath} fill="none" stroke={ACCENT} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"/>

                {/* Mid-point dots (not first, not last, not peak/trough) */}
                {snapshotPoints.map((pt, i) => {
                    if (i === snapshotPoints.length - 1) return null; // last is styled separately
                    if (i === peakIdx || i === troughIdx) return null;
                    return (
                        <Circle key={`dot-${i}`} cx={pt.x} cy={pt.y} r={3} fill={BG} stroke={ACCENT} strokeWidth={1.5}/>
                    );
                })}

                {/* Trough marker */}
                {troughIdx !== peakIdx && troughIdx !== snapshotPoints.length - 1 && (
                    <G>
                        <Circle cx={troughPt.x} cy={troughPt.y} r={5} fill={BG} stroke={DANGER} strokeWidth={1.5}/>
                        <SvgText x={troughPt.x} y={troughPt.y + 14} fill={DANGER} fontSize={fontSize - 1} textAnchor="middle">
                            {abbreviate(troughPt.value)}
                        </SvgText>
                    </G>
                )}

                {/* Peak marker */}
                {peakIdx !== snapshotPoints.length - 1 && (
                    <G>
                        <Circle cx={peakPt.x} cy={peakPt.y} r={5} fill={BG} stroke={ACCENT} strokeWidth={1.5}/>
                        <SvgText x={peakPt.x} y={peakPt.y - 8} fill={ACCENT} fontSize={fontSize - 1} textAnchor="middle" fontWeight="700">
                            ▲ {abbreviate(peakPt.value)}
                        </SvgText>
                    </G>
                )}

                {/* Last point — pulsing target */}
                <Circle cx={lastPt.x} cy={lastPt.y} r={8} fill={ACCENT} opacity={0.15}/>
                <Circle cx={lastPt.x} cy={lastPt.y} r={5} fill={BG} stroke={ACCENT} strokeWidth={2}/>
                <Circle cx={lastPt.x} cy={lastPt.y} r={2} fill={ACCENT}/>

                {/* Start point — distinct style + "start" label */}
                {startingStack != null ? (
                    <G>
                        <Circle cx={firstPt.x} cy={firstPt.y} r={4} fill={BG} stroke={TEXT_DIM} strokeWidth={1.5}/>
                        <SvgText
                            x={firstPt.x}
                            y={firstPt.y - 8}
                            fill={TEXT_DIM}
                            fontSize={fontSize - 1}
                            textAnchor="middle"
                            opacity={0.8}
                        >
                            {abbreviate(startingStack)}
                        </SvgText>
                    </G>
                ) : (
                    <Circle cx={firstPt.x} cy={firstPt.y} r={3} fill={BG} stroke={TEXT_DIM} strokeWidth={1.5}/>
                )}

                {/* X-axis time labels */}
                {points.length === 1 ? (
                    <SvgText x={points[0].x} y={height - 6} fill={TEXT_DIM} fontSize={fontSize} textAnchor="middle">
                        {points[0].time}
                    </SvgText>
                ) : (
                    <>
                        <SvgText x={firstPt.x} y={height - 6} fill={TEXT_DIM} fontSize={fontSize} textAnchor="start">
                            {firstPt.time}
                        </SvgText>
                        <SvgText x={lastPt.x} y={height - 6} fill={TEXT_DIM} fontSize={fontSize} textAnchor="end">
                            {lastPt.time}
                        </SvgText>
                    </>
                )}
            </Svg>
        </View>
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
    cardRef: React.RefObject<View>;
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

    return (
        <View ref={cardRef} style={shareCard.wrapper} collapsable={false}>
            <View style={shareCard.header}>
                <View style={{flex: 1, marginRight: 12}}>
                    <Text style={shareCard.eventName} numberOfLines={1}>{event.name}</Text>
                    <Text style={shareCard.eventMeta}>
                        {formatDate(event.date)}{event.location ? ` · ${event.location}` : ''}
                    </Text>
                </View>
                <ShareInlineBtn onPress={() => router.push({pathname: '/event-chart-share', params: {id: event.id}})}/>
            </View>

            <View style={shareCard.heroRow}>
                <View>
                    <Text style={shareCard.heroLabel}>CURRENT STACK</Text>
                    <Text style={shareCard.heroValue}>
                        {latestStack != null ? latestStack.toLocaleString() : '—'}
                    </Text>
                </View>
                {delta != null && (
                    <View style={[shareCard.deltaChip, {
                        backgroundColor: isUp ? 'rgba(74,222,128,0.12)' : 'rgba(248,113,113,0.12)',
                    }]}>
                        <Text style={[shareCard.deltaText, {color: isUp ? SUCCESS : DANGER}]}>
                            {isUp ? '▲' : '▼'} {Math.abs(delta).toLocaleString()}
                            {roi != null ? `\n${isUp ? '+' : ''}${roi.toFixed(0)}%` : ''}
                        </Text>
                    </View>
                )}
            </View>

            <StackChart snapshots={snapshots} startingStack={event.starting_stack} width={SHARE_CHART_W}/>

            <View style={shareCard.filterRow}>
                {FILTER_OPTIONS.map(opt => {
                    const active = opt.value === snapshotFilter;
                    return (
                        <Pressable
                            key={String(opt.value)}
                            onPress={() => {
                                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                onFilterChange(opt.value);
                            }}
                            style={[shareCard.filterPill, active && shareCard.filterPillActive]}
                        >
                            <Text style={[shareCard.filterPillText, active && shareCard.filterPillTextActive]}>
                                {opt.label}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>

            <View style={shareCard.statStrip}>
                {event.buy_in != null && (
                    <View style={shareCard.stat}>
                        <Text style={shareCard.statVal}>${event.buy_in.toLocaleString()}</Text>
                        <Text style={shareCard.statLabel}>BUY-IN</Text>
                    </View>
                )}
                {event.starting_stack != null && (
                    <View style={shareCard.stat}>
                        <Text style={shareCard.statVal}>{event.starting_stack.toLocaleString()}</Text>
                        <Text style={shareCard.statLabel}>START</Text>
                    </View>
                )}
                {peak != null && (
                    <View style={shareCard.stat}>
                        <Text style={[shareCard.statVal, {color: ACCENT}]}>{peak.toLocaleString()}</Text>
                        <Text style={shareCard.statLabel}>PEAK</Text>
                    </View>
                )}
                <View style={shareCard.stat}>
                    <Text style={shareCard.statVal}>{snapshots.length}</Text>
                    <Text style={shareCard.statLabel}>UPDATES</Text>
                </View>
            </View>
        </View>
    );
}

function ShareInlineBtn({onPress}: {onPress: () => void}) {
    const pressAnim = useRef(new Animated.Value(0)).current;

    const handlePressIn = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {toValue: 1, useNativeDriver: true, speed: 40, bounciness: 0}).start();
    };
    const handlePressOut = () => {
        Animated.spring(pressAnim, {toValue: 0, useNativeDriver: true, speed: 30, bounciness: 4}).start();
    };

    const translateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [0, 4]});
    const depthTranslateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [4, 0]});
    const depthOpacity = pressAnim.interpolate({inputRange: [0, 1], outputRange: [1, 0]});

    return (
        <View style={{position: 'relative'}}>
            <Animated.View
                pointerEvents="none"
                style={[shareCard.shareInlineBtnDepth, {
                    transform: [{translateY: depthTranslateY}],
                    opacity: depthOpacity,
                }]}
            />
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable
                    style={shareCard.shareInlineBtn}
                    onPress={onPress}
                    onPressIn={handlePressIn}
                    onPressOut={handlePressOut}
                >
                    <IconSymbol name="square.and.arrow.up" size={14} color={BG}/>
                    <Text style={shareCard.shareInlineBtnText}>Share</Text>
                </Pressable>
            </Animated.View>
        </View>
    );
}

/* ── Off-screen sticker ── */
function StickerCard({
                         stickerRef,
                         event,
                         snapshots,
                         latestStack,
                         delta,
                     }: {
    stickerRef: React.RefObject<View>;
    event: PokerEvent;
    snapshots: Snapshot[];
    latestStack: number | null;
    delta: number | null;
}) {
    const values = snapshots.map(s => s.total_value);
    const peak = values.length > 0 ? Math.max(...values) : null;
    const isUp = delta != null && delta >= 0;
    const prevVal = snapshots.length > 1 ? snapshots[snapshots.length - 2].total_value : null;
    const roi = delta != null && prevVal != null && prevVal > 0 ? (delta / prevVal) * 100 : null;

    return (
        <View style={sticker.offscreen}>
            <View ref={stickerRef} style={sticker.card} collapsable={false}>
                <View style={sticker.topRow}>
                    <View style={sticker.badge}>
                        <Text style={sticker.badgeText}>CHIP STORY</Text>
                    </View>
                    <Text style={sticker.eventName} numberOfLines={1}>{event.name}</Text>
                </View>

                <View style={sticker.stackRow}>
                    <Text style={sticker.stackValue}>
                        {latestStack != null ? latestStack.toLocaleString() : '—'}
                    </Text>
                    {delta != null && (
                        <View style={[sticker.deltaChip, {
                            backgroundColor: isUp ? 'rgba(74,222,128,0.15)' : 'rgba(248,113,113,0.15)',
                        }]}>
                            <Text style={[sticker.deltaText, {color: isUp ? SUCCESS : DANGER}]}>
                                {isUp ? '▲' : '▼'} {Math.abs(delta).toLocaleString()}
                            </Text>
                            {roi != null && (
                                <Text style={[sticker.roiText, {color: isUp ? SUCCESS : DANGER}]}>
                                    {isUp ? '+' : ''}{roi.toFixed(0)}%
                                </Text>
                            )}
                        </View>
                    )}
                </View>

                <StackChart
                    snapshots={snapshots}
                    startingStack={event.starting_stack}
                    width={STICKER_CHART_W}
                    height={STICKER_CHART_H}
                    pad={STICKER_PAD}
                />

                <View style={sticker.statRow}>
                    {event.buy_in != null && (
                        <View style={sticker.stat}>
                            <Text style={sticker.statVal}>${abbreviate(event.buy_in)}</Text>
                            <Text style={sticker.statLabel}>BUY-IN</Text>
                        </View>
                    )}
                    {event.starting_stack != null && (
                        <View style={sticker.stat}>
                            <Text style={sticker.statVal}>{abbreviate(event.starting_stack)}</Text>
                            <Text style={sticker.statLabel}>START</Text>
                        </View>
                    )}
                    {peak != null && (
                        <View style={sticker.stat}>
                            <Text style={[sticker.statVal, {color: ACCENT}]}>{abbreviate(peak)}</Text>
                            <Text style={sticker.statLabel}>PEAK</Text>
                        </View>
                    )}
                    <View style={sticker.stat}>
                        <Text style={sticker.statVal}>{formatDate(event.date)}</Text>
                        <Text style={sticker.statLabel}>DATE</Text>
                    </View>
                </View>
            </View>
        </View>
    );
}

/* ── Swipeable snapshot row ── */
const PEEK_DISTANCE = 80;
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
                style={[swipeStyles.actionBg, {opacity: actionBgOpacity}]}
                pointerEvents="none"
            >
                <Animated.View style={{
                    opacity: actionOpacity,
                    transform: [{scale: actionScale}],
                    alignItems: 'center',
                    gap: 3,
                }}>
                    <IconSymbol name="trash.fill" size={16} color="#fff"/>
                    <Text style={swipeStyles.actionLabel}>Delete</Text>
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
                        <View style={[s.timelineDot, isFirst && s.timelineDotActive]}/>
                        {!isLast && <View style={s.timelineLine}/>}
                    </View>
                    <View style={[s.historyContent, isLast && {borderBottomWidth: 0}]}>
                        <View style={s.historyMain}>
                            <Text style={s.historyValue}>{snap.total_value.toLocaleString()}</Text>
                            <View style={{flexDirection: 'row', alignItems: 'center', gap: 6}}>
                                <View style={{alignItems: 'flex-end', gap: 2}}>
                                    <Text style={s.historyTime}>{formatTime(snap.created_at)}</Text>
                                    {diff != null && (
                                        <Text style={[s.historyDiff, {color: diffUp ? SUCCESS : DANGER}]}>
                                            {diffUp ? '+' : ''}{diff.toLocaleString()}
                                            {prevSnap && prevSnap.total_value > 0
                                                ? ` (${diffUp ? '+' : ''}${((diff / prevSnap.total_value) * 100).toFixed(1)}%)`
                                                : ''
                                            }
                                        </Text>
                                    )}
                                </View>
                                <IconSymbol name="chevron.right" size={14} color={MUTED}/>
                            </View>
                        </View>
                    </View>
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
    const [sharing, setSharing] = useState(false);
    const [eventChips, setEventChips] = useState<EventChip[]>([]);
    const [snapshotFilter, setSnapshotFilter] = useState<3 | 5 | 10 | null>(null);

    const shareCardRef = useRef<View>(null);
    const stickerRef = useRef<View>(null);
    const [initialLoad, setInitialLoad] = useState(true);

    const [archiving, setArchiving] = useState(false);
    const archivingRef = useRef(false);
    const [scrollEnabled, setScrollEnabled] = useState(true);

    const filteredSnapshots = snapshotFilter ? snapshots.slice(-snapshotFilter) : snapshots;

    async function fetchData() {
        try {
            setError(null);
            const [eventRes, snapshotsRes, chipsRes] = await Promise.all([
                supabase
                    .from('events')
                    .select('id, name, date, buy_in, starting_stack, location, currency')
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
        if (initialLoad) setLoading(true);
        fetchData();
    }, [id]));

    useFocusEffect(useCallback(() => {
        setLoading(true);
        fetchData();
    }, [id]));

    const latestStack = snapshots.length > 0 ? snapshots[snapshots.length - 1].total_value : null;
    const prevStack = snapshots.length > 1 ? snapshots[snapshots.length - 2].total_value : null;

    const deltaVsStart = latestStack != null && event?.starting_stack ? latestStack - event.starting_stack : null;
    const isUpVsStart = deltaVsStart != null && deltaVsStart >= 0;

    const deltaVsPrev = latestStack != null && prevStack != null ? latestStack - prevStack : null;

    if (loading && initialLoad) {
        return (
            <View style={[s.container, {paddingTop: insets.top}]}>
                <View style={s.centered}><ActivityIndicator color={ACCENT}/></View>
            </View>
        );
    }

    if (error || !event) {
        return (
            <View style={[s.container, {paddingTop: insets.top}]}>
                <View style={s.centered}>
                    <Text style={s.errorText}>{error ?? 'Event not found.'}</Text>
                    <Pressable style={s.retryBtn} onPress={() => {setLoading(true); fetchData();}}>
                        <Text style={s.retryText}>Try again</Text>
                    </Pressable>
                </View>
            </View>
        );
    }

    const reversedSnapshots = [...snapshots].reverse();

    return (
        <View style={[s.container, {paddingTop: insets.top}]}>
            <StickerCard
                stickerRef={stickerRef}
                event={event}
                snapshots={snapshots}
                latestStack={latestStack}
                delta={deltaVsPrev}
            />

            <View style={s.header}>
                <Pressable onPress={() => router.back()} hitSlop={12} disabled={archiving}>
                    <IconSymbol name="chevron.left" size={20} color={archiving ? MUTED : TEXT_PRIMARY}/>
                </Pressable>
                <Text style={s.headerTitle} numberOfLines={1}>{event.name}</Text>
                <Pressable onPress={handleArchive} hitSlop={12} disabled={archiving}>
                    {archiving
                        ? <ActivityIndicator size="small" color={DANGER}/>
                        : <IconSymbol name="trash" size={18} color={DANGER}/>
                    }
                </Pressable>
            </View>

            <ScrollView
                contentContainerStyle={[s.content, {paddingBottom: insets.bottom + 40}]}
                showsVerticalScrollIndicator={false}
                scrollEnabled={scrollEnabled}
            >
                {/* Info bar */}
                <View style={s.infoBar}>
                    <View style={s.infoItem}>
                        <Text style={s.infoLabel}>DATE</Text>
                        <Text style={s.infoValue}>{formatDate(event.date)}</Text>
                    </View>
                    {event.buy_in != null && (
                        <>
                            <View style={s.infoDivider}/>
                            <View style={s.infoItem}>
                                <Text style={s.infoLabel}>BUY-IN</Text>
                                <Text style={s.infoValue}>{event.buy_in.toLocaleString()} {event.currency ?? 'USD'}</Text>
                            </View>
                        </>
                    )}
                    {event.starting_stack != null && (
                        <>
                            <View style={s.infoDivider}/>
                            <View style={s.infoItem}>
                                <Text style={s.infoLabel}>START</Text>
                                <Text style={s.infoValue}>{abbreviate(event.starting_stack)}</Text>
                            </View>
                        </>
                    )}
                </View>

                {/* Hero — vs starting stack */}
                {latestStack != null && (
                    <View style={s.heroWrapper}>
                        <View style={s.hero}>
                            <View>
                                <Text style={s.heroLabel}>CURRENT STACK</Text>
                                <Text style={s.heroValue}>{latestStack.toLocaleString()}</Text>
                            </View>
                            {deltaVsStart != null && (
                                <View style={[s.deltaChip, {
                                    backgroundColor: isUpVsStart ? 'rgba(74,222,128,0.1)' : 'rgba(248,113,113,0.1)',
                                    borderColor: isUpVsStart ? 'rgba(74,222,128,0.2)' : 'rgba(248,113,113,0.2)',
                                }]}>
                                    <Text style={[s.deltaSign, {color: isUpVsStart ? SUCCESS : DANGER}]}>
                                        {isUpVsStart ? '▲' : '▼'}
                                    </Text>
                                    <Text style={[s.deltaAmount, {color: isUpVsStart ? SUCCESS : DANGER}]}>
                                        {Math.abs(deltaVsStart).toLocaleString()}
                                    </Text>
                                    {event.starting_stack && (
                                        <Text style={[s.deltaPct, {color: isUpVsStart ? SUCCESS : DANGER}]}>
                                            {isUpVsStart ? '+' : ''}{((deltaVsStart / event.starting_stack) * 100).toFixed(0)}%
                                        </Text>
                                    )}
                                </View>
                            )}
                        </View>

                        <Pressable
                            style={({pressed}) => [s.bustoBtn, pressed && {opacity: 0.7}]}
                            onPress={() => {
                                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                                Alert.alert(
                                    'Did you bust?',
                                    'This will record your stack as 0 and close the event.',
                                    [
                                        {text: 'Cancel', style: 'cancel'},
                                        {
                                            text: 'Bust',
                                            style: 'destructive',
                                            onPress: async () => {
                                                try {
                                                    const {data: {user}} = await supabase.auth.getUser();
                                                    if (!user) return;

                                                    await supabase.from('stack_snapshots').insert({
                                                        event_id: event.id,
                                                        user_id: user.id,
                                                        total_value: 0,
                                                        chip_counts: [],
                                                        notes: 'Busted out',
                                                    });

                                                    await supabase
                                                        .from('events')
                                                        .update({busted_at: new Date().toISOString()})
                                                        .eq('id', event.id);

                                                    analytics.track('event_busted', {event_id: event.id});
                                                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                                                    router.back();
                                                } catch (e: any) {
                                                    Alert.alert('Failed', e.message ?? 'Something went wrong.');
                                                }
                                            },
                                        },
                                    ]
                                );
                            }}
                        >
                            <Text style={s.bustoBtnText}>Bust</Text>
                        </Pressable>
                    </View>
                )}

                {/* Share card */}
                <View style={s.section}>
                    <ShareCard
                        cardRef={shareCardRef}
                        event={event}
                        snapshots={filteredSnapshots}
                        latestStack={latestStack}
                        delta={deltaVsPrev}
                        snapshotFilter={snapshotFilter}
                        onFilterChange={setSnapshotFilter}
                    />
                </View>

                {/* Chip types section */}
                <View style={s.section}>
                    <View style={s.sectionHeader}>
                        <Text style={s.sectionTitle}>
                            Chip Types{eventChips.length > 0 ? ` · ${eventChips.length}` : ''}
                        </Text>
                        {eventChips.length > 0 && (
                            <Pressable
                                onPress={() => router.push({pathname: '/event-chips', params: {eventId: event.id}})}
                                hitSlop={8}
                            >
                                <Text style={s.sectionAction}>Manage</Text>
                            </Pressable>
                        )}
                    </View>

                    {eventChips.length === 0 ? (
                        <Pressable
                            style={s.addChipsCard}
                            onPress={() => router.push({pathname: '/event-chips', params: {eventId: event.id}})}
                        >
                            <IconSymbol name="camera.fill" size={20} color={ACCENT}/>
                            <View style={{flex: 1}}>
                                <Text style={s.addChipsTitle}>Add chip types</Text>
                                <Text style={s.addChipsSubtitle}>Photograph each denomination in play</Text>
                            </View>
                            <IconSymbol name="chevron.right" size={16} color={TEXT_DIM}/>
                        </Pressable>
                    ) : (
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={{gap: 10, paddingRight: 20}}
                        >
                            {eventChips.map(chip => (
                                <View key={chip.id} style={s.chipPill}>
                                    <View style={[s.chipPillSwatch, {backgroundColor: chip.color ?? '#888'}]}/>
                                    <Text style={s.chipPillValue}>{abbreviate(chip.value)}</Text>
                                    <Text style={s.chipPillName}>{chip.color_name ?? '—'}</Text>
                                </View>
                            ))}
                        </ScrollView>
                    )}
                </View>

                {/* History */}
                <View style={s.section}>
                    <Text style={s.sectionTitle}>History · {snapshots.length} snapshots</Text>

                    {snapshots.length === 0 ? (
                        <View style={s.emptyHistory}>
                            <Text style={s.emptyHistoryText}>Take your first snapshot to start tracking</Text>
                        </View>
                    ) : (
                        <View style={s.historyList}>
                            {reversedSnapshots.map((snap, i) => {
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
                            })}
                        </View>
                    )}
                </View>
            </ScrollView>

            <Fab
                onPress={() => router.push({pathname: '/chipstack-modal', params: {eventId: event.id}})}
                bottom={insets.bottom}
            />
        </View>
    );
}

/* ── Swipe styles ── */
const swipeStyles = StyleSheet.create({
    rowWrapper: {
        position: 'relative',
        overflow: 'hidden',
    },
    actionBg: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: DANGER,
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingLeft: 22,
    },
    actionLabel: {
        color: '#fff',
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.4,
    },
    actionTouchZone: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: PEEK_DISTANCE,
    },
    rowSlider: {
        backgroundColor: SURFACE,
    },
});

/* ── Chart styles ── */
const chartStyles = StyleSheet.create({
    container: {
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER,
        paddingTop: 8, paddingBottom: 4, overflow: 'hidden',
    },
    empty: {alignItems: 'center', justifyContent: 'center', paddingVertical: 48, gap: 8},
    emptyText: {color: TEXT_DIM, fontSize: 15, fontWeight: '600'},
    emptyHint: {color: MUTED, fontSize: 13, textAlign: 'center', paddingHorizontal: 24},
});

/* ── Share card styles ── */
const shareCard = StyleSheet.create({
    filterRow: {
        flexDirection: 'row',
        gap: 6,
        paddingTop: 4,
    },
    filterPill: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        backgroundColor: SURFACE2,
        borderWidth: 1,
        borderColor: BORDER,
    },
    filterPillActive: {
        backgroundColor: ACCENT,
        borderColor: ACCENT,
    },
    filterPillText: {
        color: TEXT_DIM,
        fontSize: 11,
        fontWeight: '600',
    },
    filterPillTextActive: {
        color: BG,
        fontWeight: '800',
    },
    shareInlineBtnDepth: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        borderRadius: 20, backgroundColor: '#8aac00',
    },
    shareInlineBtn: {
        flexDirection: 'row', alignItems: 'center', gap: 5,
        backgroundColor: ACCENT, borderRadius: 20,
        paddingHorizontal: 12, paddingVertical: 6,
    },
    shareInlineBtnText: {color: BG, fontSize: 14, fontWeight: '800'},
    wrapper: {
        backgroundColor: SURFACE, borderRadius: 16,
        borderWidth: 1, borderColor: BORDER,
        padding: 16, gap: 14, overflow: 'hidden',
    },
    header: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start'},
    eventName: {color: TEXT_PRIMARY, fontSize: 17, fontWeight: '800', letterSpacing: -0.3},
    eventMeta: {color: TEXT_DIM, fontSize: 12, marginTop: 2},
    heroRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'},
    heroLabel: {color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8},
    heroValue: {color: TEXT_PRIMARY, fontSize: 28, fontWeight: '800', letterSpacing: -0.5},
    deltaChip: {borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center'},
    deltaText: {fontSize: 13, fontWeight: '700', textAlign: 'center', lineHeight: 18},
    statStrip: {
        flexDirection: 'row', borderTopWidth: 1, borderTopColor: BORDER,
        paddingTop: 12, justifyContent: 'space-around',
    },
    stat: {alignItems: 'center', gap: 2},
    statVal: {color: TEXT_PRIMARY, fontSize: 14, fontWeight: '700'},
    statLabel: {color: MUTED, fontSize: 10, fontWeight: '600', letterSpacing: 0.6},
});

/* ── Sticker styles ── */
const sticker = StyleSheet.create({
    offscreen: {position: 'absolute', left: -9999, top: 0},
    card: {
        width: STICKER_W, backgroundColor: '#0e100fee',
        borderRadius: 20, borderWidth: 1.5, borderColor: '#D4E81530',
        padding: 12, gap: 10, overflow: 'hidden',
    },
    topRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
    badge: {
        backgroundColor: ACCENT, borderRadius: 4,
        paddingHorizontal: 6, paddingVertical: 3,
    },
    badgeText: {color: BG, fontSize: 8, fontWeight: '900', letterSpacing: 0.8},
    eventName: {flex: 1, color: TEXT_DIM, fontSize: 11, fontWeight: '600'},
    stackRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
    stackValue: {color: TEXT_PRIMARY, fontSize: 32, fontWeight: '800', letterSpacing: -1},
    deltaChip: {borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, alignItems: 'flex-end'},
    deltaText: {fontSize: 13, fontWeight: '800'},
    roiText: {fontSize: 11, fontWeight: '600', marginTop: 1},
    statRow: {
        flexDirection: 'row', justifyContent: 'space-around',
        borderTopWidth: 1, borderTopColor: BORDER, paddingTop: 10,
    },
    stat: {alignItems: 'center', gap: 2},
    statVal: {color: TEXT_PRIMARY, fontSize: 11, fontWeight: '700'},
    statLabel: {color: MUTED, fontSize: 8, fontWeight: '600', letterSpacing: 0.5},
});

/* ── Screen styles ── */
const s = StyleSheet.create({
    heroWrapper: {
        borderRadius: 14,
        borderWidth: 1,
        borderColor: BORDER,
        overflow: 'hidden',
    },
    bustoBtn: {
        paddingVertical: 11,
        alignItems: 'center',
        backgroundColor: 'rgba(239,68,68,0.05)',
        borderTopWidth: 1,
        borderTopColor: 'rgba(239,68,68,0.2)',
    },
    bustoBtnText: {
        color: DANGER,
        fontSize: 14,
        fontWeight: '600',
        letterSpacing: 0.3,
    },
    sectionHeader: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    },
    sectionAction: {
        color: ACCENT, fontSize: 13, fontWeight: '700',
    },
    addChipsCard: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER,
        borderStyle: 'dashed',
        paddingHorizontal: 16, paddingVertical: 16,
    },
    addChipsTitle: {color: TEXT_PRIMARY, fontSize: 15, fontWeight: '700'},
    addChipsSubtitle: {color: TEXT_DIM, fontSize: 12, marginTop: 2},
    chipPill: {
        alignItems: 'center', gap: 4,
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14, paddingVertical: 10,
        minWidth: 72,
    },
    chipPillSwatch: {
        width: 20, height: 20, borderRadius: 10,
        borderWidth: 1, borderColor: BORDER,
    },
    chipPillValue: {color: TEXT_PRIMARY, fontSize: 13, fontWeight: '800'},
    chipPillName: {color: TEXT_DIM, fontSize: 10},
    fabWrapper: {position: 'absolute', right: 20},
    fabDepth: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        borderRadius: 999, backgroundColor: '#8aac00',
    },
    fab: {
        width: 56, height: 56, borderRadius: 999,
        backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center',
    },
    container: {flex: 1, backgroundColor: BG},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12},
    errorText: {color: TEXT_DIM, fontSize: 14},
    retryBtn: {
        backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER,
        borderRadius: 20, paddingHorizontal: 20, paddingVertical: 10,
    },
    retryText: {color: TEXT_PRIMARY, fontSize: 14, fontWeight: '600'},
    header: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 20, paddingVertical: 14, gap: 12,
        borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    headerTitle: {flex: 1, color: TEXT_PRIMARY, fontSize: 17, fontWeight: '700', textAlign: 'center'},
    content: {paddingHorizontal: 20, paddingTop: 16, gap: 16},
    infoBar: {
        flexDirection: 'row', backgroundColor: SURFACE2,
        borderRadius: 12, borderWidth: 1, borderColor: BORDER,
        paddingVertical: 12, paddingHorizontal: 16,
    },
    infoItem: {flex: 1, alignItems: 'center', gap: 3},
    infoDivider: {width: 1, backgroundColor: BORDER, marginVertical: 2},
    infoLabel: {color: MUTED, fontSize: 9, fontWeight: '700', letterSpacing: 0.8},
    infoValue: {color: TEXT_PRIMARY, fontSize: 13, fontWeight: '700'},
    hero: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        backgroundColor: SURFACE2,
        paddingHorizontal: 20, paddingVertical: 16,
    },
    heroLabel: {color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8, marginBottom: 2},
    heroValue: {color: TEXT_PRIMARY, fontSize: 36, fontWeight: '800', letterSpacing: -1},
    deltaChip: {
        borderRadius: 12, borderWidth: 1,
        paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', gap: 2,
    },
    deltaSign: {fontSize: 11, fontWeight: '700'},
    deltaAmount: {fontSize: 16, fontWeight: '800'},
    deltaPct: {fontSize: 12, fontWeight: '600'},
    section: {gap: 10},
    sectionTitle: {color: TEXT_DIM, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase'},
    emptyHistory: {
        backgroundColor: SURFACE, borderRadius: 12, borderWidth: 1, borderColor: BORDER,
        paddingVertical: 28, alignItems: 'center',
    },
    emptyHistoryText: {color: MUTED, fontSize: 14},
    historyList: {
        backgroundColor: SURFACE, borderRadius: 14, borderWidth: 1, borderColor: BORDER, overflow: 'hidden',
    },
    historyRow: {flexDirection: 'row', paddingHorizontal: 16},
    timelineCol: {alignItems: 'center', marginRight: 14, paddingTop: 18, width: 12},
    timelineDot: {
        width: 8, height: 8, borderRadius: 4,
        backgroundColor: MUTED, borderWidth: 1, borderColor: BORDER,
    },
    timelineDotActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    timelineLine: {flex: 1, width: 1, backgroundColor: BORDER, marginTop: 4},
    historyContent: {flex: 1, borderBottomWidth: 1, borderBottomColor: BORDER, paddingVertical: 14},
    historyMain: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start'},
    historyValue: {color: TEXT_PRIMARY, fontSize: 16, fontWeight: '700'},
    historyTime: {color: TEXT_DIM, fontSize: 12},
    historyDiff: {fontSize: 13, fontWeight: '600'},
});

function Fab({onPress, bottom}: {onPress: () => void; bottom: number}) {
    const pressAnim = useRef(new Animated.Value(0)).current;

    const handlePressIn = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {toValue: 1, useNativeDriver: true, speed: 40, bounciness: 0}).start();
    };
    const handlePressOut = () => {
        Animated.spring(pressAnim, {toValue: 0, useNativeDriver: true, speed: 30, bounciness: 4}).start();
    };

    const translateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [0, 4]});
    const depthTranslateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [4, 0]});
    const depthOpacity = pressAnim.interpolate({inputRange: [0, 1], outputRange: [1, 0]});

    return (
        <View style={[s.fabWrapper, {bottom}]}>
            <Animated.View
                pointerEvents="none"
                style={[s.fabDepth, {transform: [{translateY: depthTranslateY}], opacity: depthOpacity}]}
            />
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable style={s.fab} onPress={onPress} onPressIn={handlePressIn} onPressOut={handlePressOut}>
                    <IconSymbol name="plus" size={22} color="#000"/>
                </Pressable>
            </Animated.View>
        </View>
    );
}

const FILTER_OPTIONS: { label: string; value: 3 | 5 | 10 | null }[] = [
    {label: 'Last 3', value: 3},
    {label: 'Last 5', value: 5},
    {label: 'Last 10', value: 10},
    {label: 'All', value: null},
];

function ChartFilterBar({
                            value,
                            onChange,
                        }: {
    value: 3 | 5 | 10 | null;
    onChange: (v: 3 | 5 | 10 | null) => void;
}) {
    return (
        <View style={filterStyles.row}>
            {FILTER_OPTIONS.map(opt => {
                const active = opt.value === value;
                return (
                    <Pressable
                        key={String(opt.value)}
                        onPress={() => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            onChange(opt.value);
                        }}
                        style={[filterStyles.pill, active && filterStyles.pillActive]}
                    >
                        <Text style={[filterStyles.pillText, active && filterStyles.pillTextActive]}>
                            {opt.label}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const filterStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        gap: 6,
    },
    pill: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 20,
        backgroundColor: SURFACE2,
        borderWidth: 1,
        borderColor: BORDER,
    },
    pillActive: {
        backgroundColor: ACCENT,
        borderColor: ACCENT,
    },
    pillText: {
        color: TEXT_DIM,
        fontSize: 12,
        fontWeight: '600',
    },
    pillTextActive: {
        color: BG,
        fontWeight: '800',
    },
});