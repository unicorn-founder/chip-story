// app/event-chart-share.tsx
//
// The shareable stack-chart poster: a felt table with the event's chart card,
// which can be dragged and pinched, captured as an image and sent to a share
// target. Matches "Share — event chart poster" on the Figma App screens page;
// the share sheet follows "Story editor — share to".
import React, {useEffect, useRef, useState} from 'react';
import {
    ActivityIndicator, Alert, Animated, Dimensions,
    PanResponder, Platform, Pressable, StyleSheet, Text, View,
} from 'react-native';
import {LinearGradient as ExpoLinearGradient} from 'expo-linear-gradient';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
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
    Path, Pattern, Rect, Stop,
} from 'react-native-svg';
import {chipColor, color, radius, type} from '@/constants/design';
import {IconButton} from '@/components/cs/controls';
import {Icon, type IconName} from '@/components/cs/icon';
import {PokerChip} from '@/components/cs/art';
import {Pill, SheetGrabber, abbreviate, formatNumber} from '@/components/cs/layout';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {demoEvent, demoSnapshotsFor} from '@/services/screenshot-fixtures';


const {width: W, height: H} = Dimensions.get('window');

const FACEBOOK_APP_ID = '934211069229145';

// The felt poster has its own green palette: it is an image people post, not app chrome.
const FELT = {
    top: '#0f2e14',
    mid: '#071408',
    bottom: '#030a04',
    accent: '#7ad98f',
    accentSoft: 'rgba(74,222,128,0.14)',
    card: 'rgba(5,18,8,0.88)',
    border: 'rgba(74,222,128,0.18)',
    divider: 'rgba(74,222,128,0.15)',
    dim: 'rgba(232,245,237,0.5)',
    faint: 'rgba(232,245,237,0.4)',
    label: 'rgba(232,245,237,0.45)',
    gold: 'rgba(227,201,125,0.8)',
};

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

const INSTAGRAM = ['#FCB045', '#DB2980', '#8233B5'];

const SHARE_TARGETS: {
    name: string;
    icon: IconName;
    colors: string[];
    social: typeof Share.Social[keyof typeof Share.Social] | null;
    isStories: boolean;
    isNative: boolean;
}[] = [
    {
        name: 'Stories',
        icon: 'camera',
        colors: INSTAGRAM,
        social: Share.Social.INSTAGRAM_STORIES,
        isStories: true,
        isNative: false,
    },
    {
        name: 'WhatsApp',
        icon: 'message',
        colors: ['#26D466', '#128C54'],
        social: Share.Social.WHATSAPP,
        isStories: false,
        isNative: false,
    },
    {
        name: 'Telegram',
        icon: 'share',
        colors: ['#29A8EB', '#2180C9'],
        social: Share.Social.TELEGRAM,
        isStories: false,
        isNative: false,
    },
    {
        name: 'Discord',
        icon: 'users',
        colors: ['#5966F2', '#454DCC'],
        social: null,
        isStories: false,
        isNative: true,
    },
];

/* ── Felt table background (captured with the card) ── */

// Chips scattered around the rail, as [x, y, size, colour, rotation] on the 393×852 design frame.
const SCATTERED_CHIPS: [number, number, number, string, number][] = [
    [-18, 72, 90, chipColor.yellow, -20],
    [320, 158, 70, chipColor.red, 15],
    [326, 632, 80, chipColor.blue, -10],
    [-36, 700, 64, chipColor.green, 25],
    [42, 37, 56, chipColor.black, -5],
];

function FeltBackground() {
    const sx = W / 393;
    const sy = H / 852;
    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
                <Defs>
                    <Pattern id="felt" x="0" y="0" width="4" height="4" patternUnits="userSpaceOnUse">
                        <Rect x="0" y="0" width="1" height="1" fill="rgba(255,255,255,0.015)"/>
                        <Rect x="2" y="2" width="1" height="1" fill="rgba(255,255,255,0.01)"/>
                        <Rect x="1" y="3" width="1" height="1" fill="rgba(0,0,0,0.04)"/>
                    </Pattern>
                    <LinearGradient id="feltShade" x1="0.5" y1="0" x2="0.5" y2="1">
                        <Stop offset="0%" stopColor={FELT.top} stopOpacity="1"/>
                        <Stop offset="55%" stopColor={FELT.mid} stopOpacity="1"/>
                        <Stop offset="100%" stopColor={FELT.bottom} stopOpacity="1"/>
                    </LinearGradient>
                </Defs>

                <Rect width={W} height={H} fill="url(#feltShade)"/>
                <Rect width={W} height={H} fill="url(#felt)"/>

                {/* Table rail */}
                <Ellipse cx={W / 2} cy={H / 2} rx={W * 0.79} ry={H * 0.575}
                         fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={34}/>
                <Ellipse cx={W / 2} cy={H / 2} rx={W * 0.79 - 17} ry={H * 0.575 - 17}
                         fill="none" stroke="rgba(122,217,143,0.10)" strokeWidth={1.5}/>
                <Ellipse cx={W / 2} cy={H / 2} rx={W * 0.712} ry={H * 0.54}
                         fill="none" stroke="rgba(122,217,143,0.07)" strokeWidth={1}/>
            </Svg>
            {SCATTERED_CHIPS.map(([x, y, size, base, rot], i) => (
                <PokerChip
                    key={i}
                    base={base}
                    size={size * sx}
                    style={{
                        position: 'absolute', left: x * sx, top: y * sy,
                        opacity: 0.35, transform: [{rotate: `${rot}deg`}],
                    }}
                />
            ))}
        </View>
    );
}

const CARD_W = W - 40;
const CHART_W = CARD_W - 40 - 2;
const CHART_H = 170;
const PAD = {top: 16, right: 10, bottom: 12, left: 10};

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
        x: toX(i), y: toY(s.total_value), value: s.total_value,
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

    return (
        <Svg width={CHART_W} height={CHART_H}>
            <Defs>
                <LinearGradient id="feltArea" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={FELT.accent} stopOpacity="0.28"/>
                    <Stop offset="100%" stopColor={FELT.accent} stopOpacity="0"/>
                </LinearGradient>
            </Defs>

            {startLineY != null && (
                <Line x1={0} y1={startLineY} x2={CHART_W} y2={startLineY}
                      stroke={FELT.gold} strokeWidth={1.2} strokeDasharray="5,4"/>
            )}

            <Path d={areaPath} fill="url(#feltArea)"/>
            <Path d={linePath} fill="none" stroke={FELT.accent} strokeWidth={2.5}
                  strokeLinecap="round" strokeLinejoin="round"/>

            {troughIdx !== peakIdx && troughIdx !== 0 && troughIdx !== snapshots.length - 1 && (
                <Circle cx={troughPt.x} cy={troughPt.y} r={4.5} fill={FELT.card} stroke={color.negative} strokeWidth={1.8}/>
            )}

            {peakIdx !== snapshots.length - 1 && (
                <Circle cx={peakPt.x} cy={peakPt.y} r={4.5} fill={FELT.card} stroke={FELT.accent} strokeWidth={1.8}/>
            )}

            <G>
                <Circle cx={lastPt.x} cy={lastPt.y} r={9} fill={FELT.accent} opacity={0.2}/>
                <Circle cx={lastPt.x} cy={lastPt.y} r={4.5} fill={FELT.accent}/>
            </G>
            <Circle cx={firstPt.x} cy={firstPt.y} r={3} fill={FELT.card} stroke={FELT.dim} strokeWidth={1.5}/>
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

function PosterStat({label, value, accent = false}: { label: string; value: string; accent?: boolean }) {
    return (
        <View style={styles.stat}>
            <Text style={[type.overline, {color: FELT.label}]} numberOfLines={1}>{label}</Text>
            <Text style={[type.numM, accent && {color: FELT.accent}]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
        </View>
    );
}

function ShareCanvas({
                         canvasRef, event, snapshots, onDragStart, onDragEnd,
                     }: {
    canvasRef: React.RefObject<View | null>;
    event: PokerEvent;
    snapshots: Snapshot[];
    onDragStart: () => void;
    onDragEnd: () => void;
}) {
    const latestStack = snapshots.length > 0 ? snapshots[snapshots.length - 1].total_value : null;
    const prevStack = snapshots.length > 1 ? snapshots[snapshots.length - 2].total_value : null;
    const delta = latestStack != null && prevStack != null ? latestStack - prevStack : null;
    const isUp = delta != null && delta >= 0;
    const roi = delta != null && prevStack != null && prevStack > 0 ? (delta / prevStack) * 100 : null;
    const peak = snapshots.length > 0 ? Math.max(...snapshots.map(s => s.total_value)) : null;
    const deltaColor = isUp ? FELT.accent : color.negative;

    return (
        <View ref={canvasRef} style={styles.canvas} collapsable={false}>
            <FeltBackground/>

            <View style={styles.watermark} pointerEvents="none">
                <Text style={[type.labelM, styles.watermarkText]}>Chips Story</Text>
            </View>

            <DraggableElement
                initialX={0}
                initialY={Math.round(H * 0.176)}
                centerHorizontally
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
            >
                <View style={styles.card}>
                    <View style={{gap: 3}}>
                        <Text style={type.displayM} numberOfLines={2}>{event.name}</Text>
                        <Text style={[type.bodyS, {color: FELT.dim}]} numberOfLines={1}>
                            {formatDate(event.date)}{event.location ? ` · ${event.location}` : ''}
                        </Text>
                    </View>

                    <View style={styles.heroRow}>
                        <View style={{gap: 4, flexShrink: 1}}>
                            <Text style={[type.overline, {color: FELT.dim}]}>Current stack</Text>
                            <Text style={type.numXL} numberOfLines={1} adjustsFontSizeToFit>
                                {latestStack != null ? formatNumber(latestStack) : '—'}
                            </Text>
                        </View>
                        {delta != null && (
                            <View style={[styles.deltaChip, {backgroundColor: isUp ? FELT.accentSoft : color.negativeSoft}]}>
                                <Text style={[type.numM, {color: deltaColor}]}>
                                    {isUp ? '▲' : '▼'} {formatNumber(Math.abs(delta))}
                                </Text>
                                <Text style={[type.numS, {color: deltaColor}]}>
                                    {roi != null ? `${isUp ? '+' : '−'}${Math.abs(roi).toFixed(1)}%` : 'vs prev'}
                                </Text>
                            </View>
                        )}
                    </View>

                    <FeltChart snapshots={snapshots} startingStack={event.starting_stack}/>

                    {snapshots.length > 0 && (
                        <View style={styles.axisRow}>
                            <Text style={[type.numS, {color: FELT.faint}]}>
                                {snapshots.length > 1 ? formatTime(snapshots[0].created_at) : ''}
                            </Text>
                            {event.starting_stack != null && (
                                <Text style={[type.numS, {color: FELT.gold}]}>— start {abbreviate(event.starting_stack)}</Text>
                            )}
                            <Text style={[type.numS, {color: FELT.faint}]}>
                                {formatTime(snapshots[snapshots.length - 1].created_at)}
                            </Text>
                        </View>
                    )}

                    <View style={styles.statsRow}>
                        {event.buy_in != null && <PosterStat label="Buy-in" value={`$${formatNumber(event.buy_in)}`}/>}
                        {event.starting_stack != null && <PosterStat label="Start" value={formatNumber(event.starting_stack)}/>}
                        {peak != null && <PosterStat label="Peak" value={formatNumber(peak)} accent/>}
                        <PosterStat label="Updates" value={String(snapshots.length)}/>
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
            if (SCREENSHOT_MODE) {
                const demo = demoEvent(id);
                setEvent(demo);
                setSnapshots(demoSnapshotsFor(demo.id));
                setLoading(false);
                return;
            }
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
            <View style={[styles.container, {backgroundColor: FELT.mid}]}>
                <View style={styles.centered}><ActivityIndicator color={FELT.accent}/></View>
            </View>
        );
    }

    if (error || !event) {
        return (
            <View style={[styles.container, {paddingTop: insets.top, backgroundColor: FELT.mid}]}>
                <View style={styles.centered}>
                    <Text style={[type.bodyM, {color: FELT.dim}]}>{error ?? 'Event not found.'}</Text>
                </View>
            </View>
        );
    }

    return (
        <GestureHandlerRootView style={[styles.container, {backgroundColor: FELT.mid}]}>

            {/* Canvas — captured for sharing, no filter UI inside */}
            <ShareCanvas
                canvasRef={canvasRef}
                event={event}
                snapshots={filteredSnapshots}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
            />

            {/* Close button */}
            <Animated.View style={[styles.topLeft, {top: insets.top + 4, opacity: barOpacity}]}>
                <IconButton
                    icon="close"
                    variant="glass"
                    onPress={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        router.back();
                    }}
                    accessibilityLabel="Close"
                />
            </Animated.View>

            {/* Filter bar — outside canvas, never captured */}
            <Animated.View style={[styles.filterBar, {bottom: bottomY + 80, opacity: barOpacity}]}>
                {FILTER_OPTIONS.map(opt => {
                    const active = opt.value === snapshotFilter;
                    return (
                        <Pill
                            key={String(opt.value)}
                            label={opt.label}
                            selected={active}
                            onPress={() => setSnapshotFilter(opt.value)}
                            style={[styles.filterPill, !active && styles.filterPillGlass]}
                        />
                    );
                })}
            </Animated.View>

            {/* Share button */}
            <Animated.View style={[styles.bottomBar, {bottom: bottomY, opacity: barOpacity}]}>
                {sharing ? (
                    <View style={styles.shareBusy}><ActivityIndicator color={color.onAccent}/></View>
                ) : (
                    <IconButton
                        icon="share"
                        variant="lime"
                        size={56}
                        accessibilityLabel="Share"
                        onPress={() => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                            openShareModal();
                        }}
                        style={styles.shareGlow}
                    />
                )}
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
                        <SheetGrabber/>
                        <Text style={type.titleL}>Share to</Text>
                        <View style={styles.shareAppRow}>
                            {SHARE_TARGETS.filter(target => {
                                if (Platform.OS === 'android') return !target.isStories;
                                return true;
                            }).map(target => (
                                <Pressable
                                    key={target.name}
                                    style={({pressed}) => [styles.shareAppBtn, pressed && {opacity: 0.7}]}
                                    onPress={() => handleShareTo(target)}
                                >
                                    <ExpoLinearGradient
                                        colors={target.colors as [string, string, ...string[]]}
                                        start={{x: 0, y: 0}}
                                        end={{x: 1, y: 1}}
                                        style={styles.shareAppTile}
                                    >
                                        <Icon name={target.icon} size={28} color="#FFFFFF"/>
                                    </ExpoLinearGradient>
                                    <Text style={type.labelS}>{target.name}</Text>
                                </Pressable>
                            ))}
                        </View>
                        <Text style={[type.bodyS, {color: color.textTertiary}]}>
                            Your chart is also saved to your photo library.
                        </Text>
                    </Animated.View>
                </Pressable>
            )}
        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    canvas: {position: 'absolute', top: 0, left: 0, width: W, height: H, overflow: 'hidden'},
    draggable: {position: 'absolute'},
    snapLineV: {
        position: 'absolute', left: W / 2, top: 0,
        width: 1, height: H, backgroundColor: FELT.accent, opacity: 0.5,
    },
    snapLineH: {
        position: 'absolute', top: H / 2, left: 0,
        width: W, height: 1, backgroundColor: FELT.accent, opacity: 0.5,
    },
    topLeft: {position: 'absolute', left: 16},
    filterBar: {
        position: 'absolute', left: 0, right: 0,
        flexDirection: 'row', justifyContent: 'center', gap: 6,
        paddingHorizontal: 24,
    },
    filterPill: {height: 34},
    filterPillGlass: {backgroundColor: color.overlay, borderColor: color.borderStrong},
    bottomBar: {
        position: 'absolute', left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    },
    shareGlow: {
        shadowColor: color.lime, shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: {width: 0, height: 8},
    },
    shareBusy: {
        width: 56, height: 56, borderRadius: 28, backgroundColor: color.lime,
        alignItems: 'center', justifyContent: 'center',
    },
    watermark: {position: 'absolute', right: 16, top: 70},
    watermarkText: {color: FELT.accent, opacity: 0.7},
    card: {
        width: CARD_W,
        backgroundColor: FELT.card,
        borderRadius: 22, borderWidth: 1, borderColor: FELT.border,
        padding: 20, gap: 14, overflow: 'hidden',
        shadowColor: '#000', shadowOffset: {width: 0, height: 20},
        shadowOpacity: 0.6, shadowRadius: 40, elevation: 8,
    },
    heroRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12},
    deltaChip: {
        borderRadius: radius.md - 2,
        paddingHorizontal: 10, paddingVertical: 6, alignItems: 'flex-end', gap: 2,
    },
    axisRow: {flexDirection: 'row', justifyContent: 'space-between', marginTop: -4},
    statsRow: {
        flexDirection: 'row', gap: 10,
        borderTopWidth: 1, borderTopColor: FELT.divider, paddingTop: 14,
    },
    stat: {flex: 1, gap: 3},
    modalBackdrop: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: color.overlay, justifyContent: 'flex-end',
    },
    modalSheet: {
        backgroundColor: color.surface,
        borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        borderWidth: 1, borderBottomWidth: 0, borderColor: color.borderSubtle,
        paddingHorizontal: 20, paddingTop: 10, gap: 18,
    },
    shareAppRow: {flexDirection: 'row', justifyContent: 'space-between'},
    shareAppBtn: {alignItems: 'center', gap: 8},
    shareAppTile: {
        width: 64, height: 64, borderRadius: 20, overflow: 'hidden',
        alignItems: 'center', justifyContent: 'center',
    },
});
