// app/event-chart-share.tsx
import React, {useEffect, useRef, useState} from 'react';
import {
    ActivityIndicator, Alert, Animated, Dimensions,
    PanResponder, Platform, Pressable, StyleSheet, Text, View,
} from 'react-native';
import {Image as ExpoImage} from 'expo-image';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {IconSymbol} from '@/components/ui/icon-symbol';
import {supabase} from '@/services/supabase';
import {captureRef} from 'react-native-view-shot';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import {GestureHandlerRootView, PinchGestureHandler, State} from 'react-native-gesture-handler';
import Share from 'react-native-share';
import * as MediaLibrary from 'expo-media-library';
import * as ExpoSharing from 'expo-sharing';
import Svg, {
    Circle, Defs, Ellipse, G, Line, LinearGradient,
    Path, Pattern, Rect, Stop, Text as SvgText,
} from 'react-native-svg';


const {width: W, height: H} = Dimensions.get('window');

const ACCENT = '#D4E815';
const ACCENT_DEPTH = '#8aac00';
const BG = '#0e100f';
const TEXT_PRIMARY = '#f0f2f0';
const TEXT_DIM = '#ffffffaa';
const DANGER = '#ef4444';
const SUCCESS = '#4ade80';
const GLASS = 'rgba(14,16,15,0.55)';
const GLASS_BORDER = 'rgba(255,255,255,0.10)';
const DEPTH_OFFSET = 4;
const FACEBOOK_APP_ID = '934211069229145';

const FELT_BG = '#0a1f0e';
const FELT_ACCENT = '#4ade80';
const FELT_CARD_BG = 'rgba(5,18,8,0.88)';
const FELT_BORDER = 'rgba(74,222,128,0.18)';
const FELT_TEXT = '#e8f5ed';
const FELT_DIM = 'rgba(232,245,237,0.5)';
const FELT_GRID = 'rgba(74,222,128,0.07)';
const FELT_GOLD = '#e2c97e';

interface PokerEvent {
    id: string;
    name: string;
    date: string;
    buy_in: number | null;
    starting_stack: number | null;
    location: string | null;
}

interface Snapshot {
    id: string;
    total_value: number;
    created_at: string;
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

function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
}

function abbreviate(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
    return n.toString();
}

function smoothPath(pts: { x: number; y: number }[]): string {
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

const FILTER_OPTIONS: { label: string; value: 3 | 5 | 10 | null }[] = [
    {label: 'Last 3', value: 3},
    {label: 'Last 5', value: 5},
    {label: 'Last 10', value: 10},
    {label: 'All', value: null},
];

const SHARE_TARGETS = [
    {
        name: 'Stories',
        logo: require('@/assets/images/instagram-stories.png'),
        social: Share.Social.INSTAGRAM_STORIES,
        isStories: true,
        isNative: false,
    },
    {
        name: 'WhatsApp',
        logo: require('@/assets/images/whatsapp.jpg'),
        social: Share.Social.WHATSAPP,
        isStories: false,
        isNative: false,
    },
    {
        name: 'Telegram',
        logo: require('@/assets/images/telegram.jpg'),
        social: Share.Social.TELEGRAM,
        isStories: false,
        isNative: false,
    },
    {
        name: 'Discord',
        logo: require('@/assets/images/discord.png'),
        social: null,
        isStories: false,
        isNative: true,
    },
];

function IconBtn({name, onPress, accent = false, disabled = false, loading = false}: {
    name: string; onPress: () => void; accent?: boolean; disabled?: boolean; loading?: boolean;
}) {
    const pressAnim = useRef(new Animated.Value(0)).current;
    const handlePressIn = () => {
        if (disabled) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {toValue: 1, useNativeDriver: true, speed: 40, bounciness: 0}).start();
    };
    const handlePressOut = () => {
        Animated.spring(pressAnim, {toValue: 0, useNativeDriver: true, speed: 30, bounciness: 4}).start();
    };
    const translateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [0, DEPTH_OFFSET]});
    const depthTranslateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [DEPTH_OFFSET, 0]});
    const depthOpacity = pressAnim.interpolate({inputRange: [0, 1], outputRange: [1, 0]});
    return (
        <View style={[styles.iconBtnWrapper, disabled && {opacity: 0.35}]}>
            {accent && (
                <Animated.View pointerEvents="none"
                               style={[styles.iconBtnDepth, {
                                   transform: [{translateY: depthTranslateY}],
                                   opacity: depthOpacity,
                               }]}/>
            )}
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable
                    style={[styles.iconBtnBase, accent ? styles.iconBtnAccent : styles.iconBtnGlass]}
                    onPress={onPress} onPressIn={handlePressIn} onPressOut={handlePressOut} disabled={disabled}
                >
                    {loading
                        ? <ActivityIndicator size="small" color={accent ? BG : TEXT_PRIMARY}/>
                        : <IconSymbol name={name} size={18} color={accent ? BG : TEXT_PRIMARY}/>
                    }
                </Pressable>
            </Animated.View>
        </View>
    );
}

function FeltBackground() {
    return (
        <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
            <Defs>
                <Pattern id="felt" x="0" y="0" width="4" height="4" patternUnits="userSpaceOnUse">
                    <Rect width="4" height="4" fill={FELT_BG}/>
                    <Rect x="0" y="0" width="1" height="1" fill="rgba(255,255,255,0.015)"/>
                    <Rect x="2" y="2" width="1" height="1" fill="rgba(255,255,255,0.01)"/>
                    <Rect x="1" y="3" width="1" height="1" fill="rgba(0,0,0,0.04)"/>
                </Pattern>
                <LinearGradient id="radial" x1="0.5" y1="0" x2="0.5" y2="1">
                    <Stop offset="0%" stopColor="#0f2e14" stopOpacity="1"/>
                    <Stop offset="60%" stopColor="#071408" stopOpacity="1"/>
                    <Stop offset="100%" stopColor="#030a04" stopOpacity="1"/>
                </LinearGradient>
                <LinearGradient id="chipGold" x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0%" stopColor="#e2c97e" stopOpacity="1"/>
                    <Stop offset="100%" stopColor="#b8971f" stopOpacity="1"/>
                </LinearGradient>
                <LinearGradient id="chipRed" x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0%" stopColor="#ef4444" stopOpacity="1"/>
                    <Stop offset="100%" stopColor="#991b1b" stopOpacity="1"/>
                </LinearGradient>
                <LinearGradient id="chipBlue" x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0%" stopColor="#60a5fa" stopOpacity="1"/>
                    <Stop offset="100%" stopColor="#1d4ed8" stopOpacity="1"/>
                </LinearGradient>
                <LinearGradient id="chipGreen" x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0%" stopColor="#4ade80" stopOpacity="1"/>
                    <Stop offset="100%" stopColor="#15803d" stopOpacity="1"/>
                </LinearGradient>
                <LinearGradient id="chipBlack" x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0%" stopColor="#374151" stopOpacity="1"/>
                    <Stop offset="100%" stopColor="#111827" stopOpacity="1"/>
                </LinearGradient>
            </Defs>

            <Rect width={W} height={H} fill="url(#radial)"/>
            <Rect width={W} height={H} fill="url(#felt)" opacity={0.6}/>

            <Ellipse cx={W / 2} cy={H / 2} rx={W * 0.85} ry={H * 0.42}
                     fill="none" stroke="rgba(74,222,128,0.04)" strokeWidth={60}/>
            <Ellipse cx={W / 2} cy={H / 2} rx={W * 0.85} ry={H * 0.42}
                     fill="none" stroke="rgba(74,222,128,0.06)" strokeWidth={2}/>

            <PokerChip cx={-8} cy={80} r={28} gradient="chipGold" opacity={0.35}/>
            <PokerChip cx={32} cy={48} r={22} gradient="chipRed" opacity={0.28}/>
            <PokerChip cx={18} cy={108} r={18} gradient="chipBlue" opacity={0.22}/>
            <PokerChip cx={W + 8} cy={70} r={26} gradient="chipBlack" opacity={0.4}/>
            <PokerChip cx={W - 28} cy={40} r={20} gradient="chipGreen" opacity={0.3}/>
            <PokerChip cx={W - 10} cy={100} r={16} gradient="chipGold" opacity={0.2}/>
            <PokerChip cx={-12} cy={H - 80} r={30} gradient="chipBlue" opacity={0.3}/>
            <PokerChip cx={28} cy={H - 48} r={20} gradient="chipGold" opacity={0.25}/>
            <PokerChip cx={10} cy={H - 110} r={16} gradient="chipRed" opacity={0.2}/>
            <PokerChip cx={W + 6} cy={H - 90} r={28} gradient="chipGreen" opacity={0.3}/>
            <PokerChip cx={W - 30} cy={H - 55} r={22} gradient="chipRed" opacity={0.28}/>
            <PokerChip cx={W - 8} cy={H - 120} r={18} gradient="chipBlack" opacity={0.35}/>
        </Svg>
    );
}

function PokerChip({cx, cy, r, gradient, opacity}: {
    cx: number; cy: number; r: number; gradient: string; opacity: number;
}) {
    const notchR = r * 0.15;
    const notches = Array.from({length: 8}, (_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        return {x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r};
    });
    return (
        <G opacity={opacity}>
            <Circle cx={cx + 2} cy={cy + 3} r={r} fill="rgba(0,0,0,0.5)"/>
            <Circle cx={cx} cy={cy} r={r} fill={`url(#${gradient})`}/>
            <Circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth={1.5}/>
            <Circle cx={cx} cy={cy} r={r * 0.72} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth={1}/>
            <Circle cx={cx} cy={cy} r={r * 0.18} fill="rgba(255,255,255,0.25)"/>
            {notches.map((n, i) => <Circle key={i} cx={n.x} cy={n.y} r={notchR} fill="rgba(0,0,0,0.3)"/>)}
        </G>
    );
}

const CARD_W = W - 40;
const CHART_W = CARD_W - 32;
const CHART_H = 200;
const PAD = {top: 20, right: 16, bottom: 32, left: 48};

function FeltChart({snapshots, startingStack}: {
    snapshots: Snapshot[];
    startingStack: number | null;
}) {
    if (snapshots.length === 0) return null;

    const plotW = CHART_W - PAD.left - PAD.right;
    const plotH = CHART_H - PAD.top - PAD.bottom;
    const values = snapshots.map(s => s.total_value);
    const allValues = startingStack ? [startingStack, ...values] : values;
    const rawMin = Math.min(...allValues);
    const rawMax = Math.max(...allValues);
    const rangePad = (rawMax - rawMin) * 0.15 || rawMax * 0.1;
    const minVal = Math.max(0, rawMin - rangePad);
    const maxVal = rawMax + rangePad;
    const range = maxVal - minVal || 1;

    const toX = (i: number) =>
        PAD.left + (snapshots.length === 1 ? plotW / 2 : (i / (snapshots.length - 1)) * plotW);
    const toY = (v: number) =>
        PAD.top + plotH - ((v - minVal) / range) * plotH;

    const points = snapshots.map((s, i) => ({
        x: toX(i), y: toY(s.total_value), value: s.total_value, time: formatTime(s.created_at),
    }));

    const linePath = smoothPath(points);
    const firstPt = points[0];
    const lastPt = points[points.length - 1];
    const areaPath = `${linePath} L ${lastPt.x} ${PAD.top + plotH} L ${firstPt.x} ${PAD.top + plotH} Z`;
    const peakIdx = values.indexOf(Math.max(...values));
    const troughIdx = values.indexOf(Math.min(...values));
    const peakPt = points[peakIdx];
    const troughPt = points[troughIdx];
    const startLineY = startingStack != null ? toY(startingStack) : null;
    const yTicks = [rawMin, rawMin + (rawMax - rawMin) / 2, rawMax].map(v => Math.round(v));

    return (
        <Svg width={CHART_W} height={CHART_H}>
            <Defs>
                <LinearGradient id="feltArea" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={FELT_ACCENT} stopOpacity="0.28"/>
                    <Stop offset="100%" stopColor={FELT_ACCENT} stopOpacity="0.02"/>
                </LinearGradient>
            </Defs>

            {yTicks.map((tick, i) => {
                const y = toY(tick);
                if (y < PAD.top || y > PAD.top + plotH) return null;
                return (
                    <G key={i}>
                        <Line x1={PAD.left} y1={y} x2={PAD.left + plotW} y2={y} stroke={FELT_GRID} strokeWidth={1}/>
                        <SvgText x={PAD.left - 4} y={y + 4} fill={FELT_DIM} fontSize={9} textAnchor="end">
                            {abbreviate(tick)}
                        </SvgText>
                    </G>
                );
            })}

            {startLineY != null && (
                <Line x1={PAD.left} y1={startLineY} x2={PAD.left + plotW} y2={startLineY}
                      stroke={FELT_GOLD} strokeWidth={1} strokeDasharray="5,3" opacity={0.45}/>
            )}

            <Path d={areaPath} fill="url(#feltArea)"/>
            <Path d={linePath} fill="none" stroke={FELT_ACCENT} strokeWidth={2.5}
                  strokeLinecap="round" strokeLinejoin="round"/>

            {troughIdx !== peakIdx && troughIdx !== 0 && troughIdx !== snapshots.length - 1 && (
                <G>
                    <Circle cx={troughPt.x} cy={troughPt.y} r={4} fill={FELT_CARD_BG} stroke={DANGER}
                            strokeWidth={1.5}/>
                    <SvgText x={troughPt.x} y={troughPt.y + 13} fill={DANGER} fontSize={8} textAnchor="middle">
                        {abbreviate(troughPt.value)}
                    </SvgText>
                </G>
            )}

            {peakIdx !== snapshots.length - 1 && (
                <G>
                    <Circle cx={peakPt.x} cy={peakPt.y} r={4} fill={FELT_CARD_BG} stroke={FELT_ACCENT}
                            strokeWidth={1.5}/>
                    <SvgText x={peakPt.x} y={peakPt.y - 7} fill={FELT_ACCENT} fontSize={8} textAnchor="middle"
                             fontWeight="700">
                        ▲ {abbreviate(peakPt.value)}
                    </SvgText>
                </G>
            )}

            <Circle cx={lastPt.x} cy={lastPt.y} r={7} fill={FELT_ACCENT} opacity={0.15}/>
            <Circle cx={lastPt.x} cy={lastPt.y} r={4} fill={FELT_CARD_BG} stroke={FELT_ACCENT} strokeWidth={2}/>
            <Circle cx={lastPt.x} cy={lastPt.y} r={2} fill={FELT_ACCENT}/>
            <Circle cx={firstPt.x} cy={firstPt.y} r={3} fill={FELT_CARD_BG} stroke={FELT_DIM} strokeWidth={1.5}/>

            {points.length > 1 && (
                <>
                    <SvgText x={firstPt.x} y={CHART_H - 4} fill={FELT_DIM} fontSize={9} textAnchor="start">
                        {firstPt.time}
                    </SvgText>
                    <SvgText x={lastPt.x} y={CHART_H - 4} fill={FELT_DIM} fontSize={9} textAnchor="end">
                        {lastPt.time}
                    </SvgText>
                </>
            )}
        </Svg>
    );
}

const SNAP_THRESHOLD = 8;

function DraggableElement({
                              children, initialX, initialY, centerHorizontally = false, onDragStart, onDragEnd,
                          }: {
    children: React.ReactNode; initialX: number; initialY: number;
    centerHorizontally?: boolean; onDragStart?: () => void; onDragEnd?: () => void;
}) {
    const centred = useRef(false);
    const offset = useRef({x: initialX, y: initialY});
    const pan = useRef(new Animated.ValueXY({x: initialX, y: initialY})).current;
    const dragScale = useRef(new Animated.Value(1)).current;
    const pinchScale = useRef(new Animated.Value(1)).current;
    const currentScale = useRef(1);
    const elementSize = useRef({w: 0, h: 0});
    const [snapH, setSnapH] = useState(false);
    const [snapV, setSnapV] = useState(false);
    const snapHTriggered = useRef(false);
    const snapVTriggered = useRef(false);

    function onLayout(e: any) {
        const {width, height} = e.nativeEvent.layout;
        elementSize.current = {w: width, h: height};
        if (centerHorizontally && !centred.current) {
            const cx = (W - width) / 2;
            pan.setValue({x: cx, y: initialY});
            offset.current = {x: cx, y: initialY};
            centred.current = true;
        }
    }

    const panResponder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
            onDragStart?.();
            pan.setOffset({x: offset.current.x, y: offset.current.y});
            pan.setValue({x: 0, y: 0});
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            Animated.spring(dragScale, {toValue: 1.03, useNativeDriver: true, speed: 40, bounciness: 0}).start();
        },
        onPanResponderMove: (_, g) => {
            const x = offset.current.x + g.dx;
            const y = offset.current.y + g.dy;
            const isSnapV = Math.abs((x + elementSize.current.w / 2) - W / 2) < SNAP_THRESHOLD;
            if (isSnapV !== snapVTriggered.current) {
                snapVTriggered.current = isSnapV;
                setSnapV(isSnapV);
                if (isSnapV) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            }
            const isSnapH = Math.abs((y + elementSize.current.h / 2) - H / 2) < SNAP_THRESHOLD;
            if (isSnapH !== snapHTriggered.current) {
                snapHTriggered.current = isSnapH;
                setSnapH(isSnapH);
                if (isSnapH) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            }
            pan.setValue({x: g.dx, y: g.dy});
        },
        onPanResponderRelease: (_, g) => {
            onDragEnd?.();
            pan.flattenOffset();
            offset.current = {x: offset.current.x + g.dx, y: offset.current.y + g.dy};
            setSnapH(false);
            setSnapV(false);
            snapHTriggered.current = false;
            snapVTriggered.current = false;
            Animated.spring(dragScale, {toValue: 1, useNativeDriver: true, speed: 30, bounciness: 4}).start();
        },
    })).current;

    const onPinchEvent = Animated.event([{nativeEvent: {scale: pinchScale}}], {useNativeDriver: true});
    const onPinchStateChange = (event: any) => {
        if (event.nativeEvent.oldState === State.ACTIVE) {
            const next = Math.min(Math.max(currentScale.current * event.nativeEvent.scale, 0.4), 2.5);
            currentScale.current = next;
            pinchScale.setValue(next);
        }
    };

    return (
        <>
            {snapV && <View pointerEvents="none" style={styles.snapLineV}/>}
            {snapH && <View pointerEvents="none" style={styles.snapLineH}/>}
            <Animated.View
                {...panResponder.panHandlers}
                onLayout={onLayout}
                style={[styles.draggable, {transform: [{translateX: pan.x}, {translateY: pan.y}]}]}
            >
                <PinchGestureHandler onGestureEvent={onPinchEvent} onHandlerStateChange={onPinchStateChange}>
                    <Animated.View style={{transform: [{scale: Animated.multiply(dragScale, pinchScale)}]}}>
                        {children}
                    </Animated.View>
                </PinchGestureHandler>
            </Animated.View>
        </>
    );
}

function ShareCanvas({
                         canvasRef, event, snapshots, topBarH, onDragStart, onDragEnd,
                     }: {
    canvasRef: React.RefObject<View>;
    event: PokerEvent;
    snapshots: Snapshot[];
    topBarH: number;
    onDragStart: () => void;
    onDragEnd: () => void;
}) {
    const latestStack = snapshots.length > 0 ? snapshots[snapshots.length - 1].total_value : null;
    const prevStack = snapshots.length > 1 ? snapshots[snapshots.length - 2].total_value : null;
    const delta = latestStack != null && prevStack != null ? latestStack - prevStack : null;
    const isUp = delta != null && delta >= 0;
    const roi = delta != null && prevStack != null && prevStack > 0 ? (delta / prevStack) * 100 : null;
    const peak = snapshots.length > 0 ? Math.max(...snapshots.map(s => s.total_value)) : null;

    return (
        <View ref={canvasRef} style={styles.canvas} collapsable={false}>
            <FeltBackground/>

            <View style={styles.watermark} pointerEvents="none">
                <Text style={styles.watermarkText}>Chips Story</Text>
            </View>

            <DraggableElement
                initialX={0}
                initialY={H / 2 - 200}
                centerHorizontally
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
            >
                <View style={styles.card}>
                    <View style={styles.cardHeader}>
                        <View style={{flex: 1, gap: 2}}>
                            <Text style={styles.cardEventName} numberOfLines={1}>{event.name}</Text>
                            <Text style={styles.cardEventMeta}>
                                {formatDate(event.date)}{event.location ? ` · ${event.location}` : ''}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.heroRow}>
                        <View style={{gap: 1}}>
                            <Text style={styles.heroLabel}>CURRENT STACK</Text>
                            <Text style={styles.heroValue}>
                                {latestStack != null ? latestStack.toLocaleString() : '—'}
                            </Text>
                        </View>
                        {delta != null && (
                            <View style={[styles.deltaChip, {
                                backgroundColor: isUp ? 'rgba(74,222,128,0.12)' : 'rgba(239,68,68,0.12)',
                                borderColor: isUp ? 'rgba(74,222,128,0.25)' : 'rgba(239,68,68,0.25)',
                            }]}>
                                <Text style={[styles.deltaValue, {color: isUp ? SUCCESS : DANGER}]}>
                                    {isUp ? '▲' : '▼'} {Math.abs(delta).toLocaleString()}
                                </Text>
                                <Text style={[styles.roiValue, {color: isUp ? SUCCESS : DANGER}]}>
                                    {roi != null ? `${isUp ? '+' : ''}${roi.toFixed(0)}%` : 'vs prev'}
                                </Text>
                            </View>
                        )}
                    </View>

                    <View style={styles.cardDivider}/>
                    <FeltChart snapshots={snapshots} startingStack={event.starting_stack}/>
                    <View style={styles.cardDivider}/>

                    <View style={styles.statsRow}>
                        {event.buy_in != null && (
                            <View style={styles.stat}>
                                <Text style={styles.statVal}>${abbreviate(event.buy_in)}</Text>
                                <Text style={styles.statLabel}>BUY-IN</Text>
                            </View>
                        )}
                        {event.starting_stack != null && (
                            <View style={styles.stat}>
                                <Text style={styles.statVal}>{abbreviate(event.starting_stack)}</Text>
                                <Text style={styles.statLabel}>START</Text>
                            </View>
                        )}
                        {peak != null && (
                            <View style={styles.stat}>
                                <Text style={[styles.statVal, {color: FELT_ACCENT}]}>{abbreviate(peak)}</Text>
                                <Text style={styles.statLabel}>PEAK</Text>
                            </View>
                        )}
                        <View style={styles.stat}>
                            <Text style={styles.statVal}>{snapshots.length}</Text>
                            <Text style={styles.statLabel}>UPDATES</Text>
                        </View>
                    </View>
                </View>
            </DraggableElement>
        </View>
    );
}

export default function EventChartShareScreen() {
    const {id} = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [event, setEvent] = useState<PokerEvent | null>(null);
    const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
    const [snapshotFilter, setSnapshotFilter] = useState<3 | 5 | 10 | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [sharing, setSharing] = useState(false);
    const [showShareModal, setShowShareModal] = useState(false);

    const canvasRef = useRef<View>(null);
    const barOpacity = useRef(new Animated.Value(1)).current;
    const shareModalAnim = useRef(new Animated.Value(0)).current;

    const TOP_BAR_H = insets.top + 56;
    const bottomY = insets.bottom + 24;

    // Filtered snapshots passed into the canvas — filter bar stays outside
    const filteredSnapshots = snapshotFilter ? snapshots.slice(-snapshotFilter) : snapshots;

    function handleDragStart() {
        Animated.timing(barOpacity, {toValue: 0.1, duration: 200, useNativeDriver: true}).start();
    }

    function handleDragEnd() {
        Animated.timing(barOpacity, {toValue: 1, duration: 200, useNativeDriver: true}).start();
    }

    function openShareModal() {
        shareModalAnim.setValue(0);
        setShowShareModal(true);
        Animated.spring(shareModalAnim, {toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6}).start();
    }

    function closeShareModal() {
        Animated.timing(shareModalAnim, {toValue: 0, duration: 220, useNativeDriver: true})
            .start(() => setShowShareModal(false));
    }

    useEffect(() => {
        async function load() {
            try {
                const [eventRes, snapshotsRes] = await Promise.all([
                    supabase.from('events').select('id, name, date, buy_in, starting_stack, location').eq('id', id).single(),
                    supabase.from('stack_snapshots').select('id, total_value, created_at').eq('event_id', id).order('created_at', {ascending: true}),
                ]);
                if (eventRes.error) throw eventRes.error;
                if (snapshotsRes.error) throw snapshotsRes.error;
                setEvent(eventRes.data);
                setSnapshots(snapshotsRes.data ?? []);
            } catch {
                setError('Failed to load event.');
            } finally {
                setLoading(false);
            }
        }

        load();
    }, [id]);

    async function handleShareTo(target: typeof SHARE_TARGETS[0]) {
        try {
            setSharing(true);
            closeShareModal();
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            if (!canvasRef.current) return;
            const uri = await captureRef(canvasRef, {format: 'png', quality: 1.0});
            const {status} = await MediaLibrary.requestPermissionsAsync();
            if (status === 'granted') await MediaLibrary.saveToLibraryAsync(uri);
            if (target.isNative) {
                await ExpoSharing.shareAsync(uri, {mimeType: 'image/png', UTI: 'public.png'});
            } else if (target.isStories) {
                const base64 = await FileSystem.readAsStringAsync(uri, {encoding: 'base64'});
                await Share.shareSingle({
                    social: target.social!,
                    backgroundImage: `data:image/png;base64,${base64}`,
                    appId: FACEBOOK_APP_ID,
                } as any);
            } else {
                await Share.shareSingle({social: target.social!, url: uri, type: 'image/png'} as any);
            }
        } catch (err: any) {
            if (err?.message !== 'User did not share') {
                Alert.alert('Share failed', err?.message ?? 'Something went wrong.');
            }
        } finally {
            setSharing(false);
        }
    }

    if (loading) {
        return (
            <View style={[styles.container, {backgroundColor: FELT_BG}]}>
                <View style={styles.centered}><ActivityIndicator color={FELT_ACCENT}/></View>
            </View>
        );
    }

    if (error || !event) {
        return (
            <View style={[styles.container, {paddingTop: insets.top, backgroundColor: FELT_BG}]}>
                <View style={styles.centered}>
                    <Text style={{color: FELT_DIM, fontSize: 14}}>{error ?? 'Event not found.'}</Text>
                </View>
            </View>
        );
    }

    return (
        <GestureHandlerRootView style={[styles.container, {backgroundColor: FELT_BG}]}>

            {/* Canvas — captured for sharing, no filter UI inside */}
            <ShareCanvas
                canvasRef={canvasRef}
                event={event}
                snapshots={filteredSnapshots}
                topBarH={TOP_BAR_H}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
            />

            {/* Close button */}
            <Animated.View style={[styles.topLeft, {top: insets.top + 12, opacity: barOpacity}]}>
                <IconBtn name="xmark" onPress={() => router.back()}/>
            </Animated.View>

            {/* Filter bar — outside canvas, never captured */}
            <Animated.View style={[styles.filterBar, {bottom: bottomY + 72, opacity: barOpacity}]}>
                {FILTER_OPTIONS.map(opt => {
                    const active = opt.value === snapshotFilter;
                    return (
                        <Pressable
                            key={String(opt.value)}
                            onPress={() => {
                                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                setSnapshotFilter(opt.value);
                            }}
                            style={[styles.filterPill, active && styles.filterPillActive]}
                        >
                            <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                                {opt.label}
                            </Text>
                        </Pressable>
                    );
                })}
            </Animated.View>

            {/* Share button */}
            <Animated.View style={[styles.bottomBar, {bottom: bottomY, opacity: barOpacity}]}>
                <View style={[styles.zone, styles.zoneLeft]}/>
                <View style={[styles.zone, styles.zoneCenter]}>
                    <IconBtn name="square.and.arrow.up" onPress={openShareModal} accent loading={sharing}/>
                </View>
                <View style={[styles.zone, styles.zoneRight]}/>
            </Animated.View>

            {/* Share modal */}
            {showShareModal && (
                <Pressable style={styles.modalBackdrop} onPress={closeShareModal}>
                    <Animated.View style={[styles.modalSheet, {paddingBottom: insets.bottom + 24}, {
                        transform: [{
                            translateY: shareModalAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [400, 0],
                            }),
                        }],
                        opacity: shareModalAnim.interpolate({inputRange: [0, 0.5, 1], outputRange: [0, 1, 1]}),
                    }]}>
                        <View style={styles.modalHandle}/>
                        <Text style={styles.modalTitle}>Share to</Text>
                        <View style={styles.shareAppRow}>
                            {SHARE_TARGETS.filter(target => {
                                if (Platform.OS === 'android') return !target.isStories;
                                return true;
                            }).map(target => (
                                <Pressable key={target.name} style={styles.shareAppBtn}
                                           onPress={() => handleShareTo(target)}>
                                    <ExpoImage
                                        source={target.logo}
                                        style={styles.shareAppLogo}
                                        contentFit="contain"
                                        cachePolicy="memory"
                                    />
                                    <Text style={styles.shareAppName}>{target.name}</Text>
                                </Pressable>
                            ))}
                        </View>
                    </Animated.View>
                </Pressable>
            )}
        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    canvas: {position: 'absolute', top: 0, left: 0, width: W, height: H},
    draggable: {position: 'absolute'},
    snapLineV: {
        position: 'absolute', left: W / 2, top: 0,
        width: 1, height: H, backgroundColor: FELT_ACCENT, opacity: 0.5,
    },
    snapLineH: {
        position: 'absolute', top: H / 2, left: 0,
        width: W, height: 1, backgroundColor: FELT_ACCENT, opacity: 0.5,
    },
    topLeft: {position: 'absolute', left: 16},
    filterBar: {
        position: 'absolute', left: 0, right: 0,
        flexDirection: 'row', justifyContent: 'center', gap: 8,
        paddingHorizontal: 24,
    },
    filterPill: {
        paddingHorizontal: 16, paddingVertical: 8,
        borderRadius: 20,
        backgroundColor: GLASS,
        borderWidth: 1, borderColor: GLASS_BORDER,
    },
    filterPillActive: {
        backgroundColor: ACCENT,
        borderColor: ACCENT,
    },
    filterPillText: {
        color: TEXT_DIM, fontSize: 13, fontWeight: '600',
    },
    filterPillTextActive: {
        color: BG, fontWeight: '800',
    },
    bottomBar: {
        position: 'absolute', left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24,
    },
    zone: {width: (W - 48) / 3, alignItems: 'center', flexDirection: 'row'},
    zoneLeft: {justifyContent: 'flex-start'},
    zoneCenter: {justifyContent: 'center', gap: 10},
    zoneRight: {justifyContent: 'flex-end', gap: 8},
    iconBtnWrapper: {position: 'relative'},
    iconBtnDepth: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        borderRadius: 999, backgroundColor: ACCENT_DEPTH,
    },
    iconBtnBase: {width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center'},
    iconBtnGlass: {backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER},
    iconBtnAccent: {backgroundColor: ACCENT},
    watermark: {position: 'absolute', right: 16, bottom: 96},
    watermarkText: {color: FELT_ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 0.5, opacity: 0.7},
    card: {
        width: CARD_W,
        backgroundColor: FELT_CARD_BG,
        borderRadius: 20, borderWidth: 1, borderColor: FELT_BORDER,
        padding: 16, gap: 12, overflow: 'hidden',
        shadowColor: '#000', shadowOffset: {width: 0, height: 4},
        shadowOpacity: 0.5, shadowRadius: 12, elevation: 8,
    },
    cardHeader: {flexDirection: 'row', alignItems: 'flex-start', gap: 10},
    cardEventName: {color: FELT_TEXT, fontSize: 17, fontWeight: '800', letterSpacing: -0.3},
    cardEventMeta: {color: FELT_DIM, fontSize: 12},
    heroRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'},
    heroLabel: {color: FELT_DIM, fontSize: 10, fontWeight: '700', letterSpacing: 0.8},
    heroValue: {color: FELT_TEXT, fontSize: 32, fontWeight: '800', letterSpacing: -1},
    deltaChip: {
        borderRadius: 10, borderWidth: 1,
        paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', gap: 2,
    },
    deltaValue: {fontSize: 14, fontWeight: '800'},
    roiValue: {fontSize: 12, fontWeight: '600'},
    cardDivider: {height: 1, backgroundColor: FELT_BORDER},
    statsRow: {flexDirection: 'row', justifyContent: 'space-around'},
    stat: {alignItems: 'center', gap: 3},
    statVal: {color: FELT_TEXT, fontSize: 14, fontWeight: '700'},
    statLabel: {color: FELT_DIM, fontSize: 9, fontWeight: '600', letterSpacing: 0.6},
    modalBackdrop: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end',
    },
    modalSheet: {
        backgroundColor: '#0d1a0f',
        borderTopLeftRadius: 24, borderTopRightRadius: 24,
        borderTopWidth: 1, borderColor: FELT_BORDER,
        paddingHorizontal: 20, paddingTop: 12,
    },
    modalHandle: {
        width: 36, height: 4, borderRadius: 2,
        backgroundColor: FELT_BORDER, alignSelf: 'center', marginBottom: 20,
    },
    modalTitle: {color: FELT_TEXT, fontSize: 16, fontWeight: '700', marginBottom: 20},
    shareAppRow: {flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 8},
    shareAppBtn: {alignItems: 'center', gap: 8, flex: 1},
    shareAppLogo: {width: 56, height: 56, borderRadius: 28, overflow: 'hidden'},
    shareAppName: {color: FELT_DIM, fontSize: 11, fontWeight: '500', textAlign: 'center'},
});
