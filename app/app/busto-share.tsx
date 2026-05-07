// app/busto-share.tsx
import React, {useEffect, useRef, useState} from 'react';
import {
    ActivityIndicator,
    Alert,
    Animated,
    Dimensions,
    PanResponder,
    Pressable,
    StyleSheet,
    Text,
    View,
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
import {analytics} from '@/services/mixpanel';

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
const MAX_COLLAGE_PHOTOS = 6;

interface Snapshot {
    id: string;
    total_value: number;
    photo_url: string;
    created_at: string;
}

interface EventData {
    id: string;
    name: string;
    date: string;
    buy_in: number | null;
    starting_stack: number | null;
    currency: string | null;
    location: string | null;
}

function formatDate(iso: string) {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
}

function abbreviate(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
    return n.toString();
}

/* ── Share targets ── */
const SHARE_TARGETS = [
    {
        name: 'Instagram',
        logo: require('@/assets/images/instagram.png'),
        social: Share.Social.INSTAGRAM,
        isStories: false,
        isNative: false,
    },
    {
        name: 'Instagram Stories',
        logo: require('@/assets/images/instagram-stories.png'),
        social: Share.Social.INSTAGRAM_STORIES,
        isStories: true,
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

/* ── Icon button ── */
function IconBtn({
    name,
    onPress,
    accent = false,
    disabled = false,
    loading = false,
}: {
    name: string;
    onPress: () => void;
    accent?: boolean;
    disabled?: boolean;
    loading?: boolean;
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
                <Animated.View
                    pointerEvents="none"
                    style={[styles.iconBtnDepth, {transform: [{translateY: depthTranslateY}], opacity: depthOpacity}]}
                />
            )}
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable
                    style={[styles.iconBtnBase, accent ? styles.iconBtnAccent : styles.iconBtnGlass]}
                    onPress={onPress}
                    onPressIn={handlePressIn}
                    onPressOut={handlePressOut}
                    disabled={disabled}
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

const SNAP_THRESHOLD = 8;

/* ── Draggable element ── */
function DraggableElement({
    children,
    initialX,
    initialY,
    centerHorizontally = false,
    onDragStart,
    onDragEnd,
}: {
    children: React.ReactNode;
    initialX: number;
    initialY: number;
    centerHorizontally?: boolean;
    onDragStart?: () => void;
    onDragEnd?: () => void;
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

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onPanResponderGrant: () => {
                onDragStart?.();
                pan.setOffset({x: offset.current.x, y: offset.current.y});
                pan.setValue({x: 0, y: 0});
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                Animated.spring(dragScale, {toValue: 1.05, useNativeDriver: true, speed: 40, bounciness: 0}).start();
            },
            onPanResponderMove: (_, g) => {
                const x = offset.current.x + g.dx;
                const y = offset.current.y + g.dy;
                const {w, h} = elementSize.current;

                const elCenterX = x + w / 2;
                const isSnapV = Math.abs(elCenterX - W / 2) < SNAP_THRESHOLD;
                if (isSnapV !== snapVTriggered.current) {
                    snapVTriggered.current = isSnapV;
                    setSnapV(isSnapV);
                    if (isSnapV) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
                }

                const elCenterY = y + h / 2;
                const isSnapH = Math.abs(elCenterY - H / 2) < SNAP_THRESHOLD;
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
        })
    ).current;

    const onPinchEvent = Animated.event(
        [{nativeEvent: {scale: pinchScale}}],
        {useNativeDriver: true}
    );

    const onPinchStateChange = (event: any) => {
        if (event.nativeEvent.oldState === State.ACTIVE) {
            const next = Math.min(Math.max(currentScale.current * event.nativeEvent.scale, 0.4), 3);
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

/* ── Collage layouts ──
 * Returns an array of {uri, left, top, width, height} for a given photo count
 * All coordinates are relative to a W × H canvas.
 */
function computeCollageLayout(photos: Snapshot[]): {uri: string; left: number; top: number; width: number; height: number}[] {
    const n = photos.length;
    if (n === 0) return [];

    // 1 photo — full bleed
    if (n === 1) {
        return [{uri: photos[0].photo_url, left: 0, top: 0, width: W, height: H}];
    }

    // 2 photos — side by side
    if (n === 2) {
        const halfW = W / 2;
        return photos.map((p, i) => ({
            uri: p.photo_url,
            left: i * halfW,
            top: 0,
            width: halfW,
            height: H,
        }));
    }

    // 3 photos — one large top, two smaller bottom
    if (n === 3) {
        const topH = H * 0.55;
        const botH = H - topH;
        const halfW = W / 2;
        return [
            {uri: photos[0].photo_url, left: 0, top: 0, width: W, height: topH},
            {uri: photos[1].photo_url, left: 0, top: topH, width: halfW, height: botH},
            {uri: photos[2].photo_url, left: halfW, top: topH, width: halfW, height: botH},
        ];
    }

    // 4 photos — 2×2 grid
    if (n === 4) {
        const halfW = W / 2;
        const halfH = H / 2;
        return photos.map((p, i) => ({
            uri: p.photo_url,
            left: (i % 2) * halfW,
            top: Math.floor(i / 2) * halfH,
            width: halfW,
            height: halfH,
        }));
    }

    // 5-6 photos — 2×3 grid
    const displayPhotos = photos.slice(0, MAX_COLLAGE_PHOTOS);
    const rows = Math.ceil(displayPhotos.length / 2);
    const halfW = W / 2;
    const rowH = H / rows;
    return displayPhotos.map((p, i) => ({
        uri: p.photo_url,
        left: (i % 2) * halfW,
        top: Math.floor(i / 2) * rowH,
        width: halfW,
        height: rowH,
    }));
}

/* ── Collage background ── */
function Collage({photos}: {photos: Snapshot[]}) {
    const tiles = computeCollageLayout(photos);
    const extra = photos.length - MAX_COLLAGE_PHOTOS;

    return (
        <View style={StyleSheet.absoluteFill}>
            {tiles.map((tile, i) => (
                <View
                    key={i}
                    style={{
                        position: 'absolute',
                        left: tile.left,
                        top: tile.top,
                        width: tile.width,
                        height: tile.height,
                        overflow: 'hidden',
                    }}
                >
                    <ExpoImage
                        source={{uri: tile.uri}}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={200}
                    />
                </View>
            ))}
            {/* Separator lines between tiles for visual clarity */}
            {photos.length > 1 && <CollageDividers count={photos.length}/>}
            {/* Overlay gradient for text legibility */}
            <View style={styles.collageOverlay} pointerEvents="none"/>
            {extra > 0 && (
                <View style={styles.extraBadge} pointerEvents="none">
                    <Text style={styles.extraBadgeText}>+{extra} more</Text>
                </View>
            )}
        </View>
    );
}

function CollageDividers({count}: {count: number}) {
    const lineStyle = {backgroundColor: 'rgba(0,0,0,0.3)', position: 'absolute' as const};
    const thickness = 2;

    if (count === 2) {
        return <View style={[lineStyle, {left: W / 2 - thickness / 2, top: 0, width: thickness, height: H}]}/>;
    }
    if (count === 3) {
        const topH = H * 0.55;
        return (
            <>
                <View style={[lineStyle, {left: 0, top: topH - thickness / 2, width: W, height: thickness}]}/>
                <View style={[lineStyle, {left: W / 2 - thickness / 2, top: topH, width: thickness, height: H - topH}]}/>
            </>
        );
    }
    if (count === 4) {
        return (
            <>
                <View style={[lineStyle, {left: W / 2 - thickness / 2, top: 0, width: thickness, height: H}]}/>
                <View style={[lineStyle, {left: 0, top: H / 2 - thickness / 2, width: W, height: thickness}]}/>
            </>
        );
    }
    // 5-6: 2 cols, 3 rows
    const rows = Math.ceil(Math.min(count, MAX_COLLAGE_PHOTOS) / 2);
    const rowH = H / rows;
    return (
        <>
            <View style={[lineStyle, {left: W / 2 - thickness / 2, top: 0, width: thickness, height: H}]}/>
            {Array.from({length: rows - 1}).map((_, i) => (
                <View
                    key={i}
                    style={[lineStyle, {left: 0, top: (i + 1) * rowH - thickness / 2, width: W, height: thickness}]}
                />
            ))}
        </>
    );
}

/* ── Main screen ── */
export default function BustoShareScreen() {
    const {eventId} = useLocalSearchParams<{eventId: string}>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [event, setEvent] = useState<EventData | null>(null);
    const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [sharing, setSharing] = useState(false);
    const [showShareModal, setShowShareModal] = useState(false);

    const canvasRef = useRef<View>(null);
    const barOpacity = useRef(new Animated.Value(1)).current;
    const TOP_BAR_H = insets.top + 72;

    function handleDragStart() {
        Animated.timing(barOpacity, {toValue: 0.1, duration: 200, useNativeDriver: true}).start();
    }

    function handleDragEnd() {
        Animated.timing(barOpacity, {toValue: 1, duration: 200, useNativeDriver: true}).start();
    }

    useEffect(() => {
        async function load() {
            try {
                const [eventRes, snapsRes] = await Promise.all([
                    supabase
                        .from('events')
                        .select('id, name, date, buy_in, starting_stack, currency, location')
                        .eq('id', eventId)
                        .single(),
                    supabase
                        .from('stack_snapshots')
                        .select('id, total_value, photo_url, created_at')
                        .eq('event_id', eventId)
                        .not('photo_url', 'is', null)
                        .gt('total_value', 0)
                        .order('created_at', {ascending: true}),
                ]);

                if (eventRes.error) throw eventRes.error;
                if (snapsRes.error) throw snapsRes.error;

                setEvent(eventRes.data);
                setSnapshots(snapsRes.data ?? []);
            } catch (e) {
                console.error('busto-share load error:', e);
                setError('Failed to load tournament.');
            } finally {
                setLoading(false);
            }
        }
        load();
    }, [eventId]);

    async function handleShareTo(target: typeof SHARE_TARGETS[0]) {
        try {
            setSharing(true);
            setShowShareModal(false);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

            if (!canvasRef.current) return;

            const uri = await captureRef(canvasRef.current, {format: 'png', quality: 1.0});

            const {status} = await MediaLibrary.requestPermissionsAsync();
            if (status === 'granted') {
                await MediaLibrary.saveToLibraryAsync(uri);
            }

            analytics.track('busto_shared', {
                event_id: eventId,
                snapshot_count: snapshots.length,
                target: target.name,
            });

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
                await ExpoSharing.shareAsync(uri, {mimeType: 'image/png', UTI: 'public.png'});
            }
        } catch (err: any) {
            console.error('busto share error:', err);
            if (err?.message !== 'User did not share') {
                Alert.alert('Share failed', err?.message ?? 'Something went wrong.');
            }
        } finally {
            setSharing(false);
        }
    }

    const shareModalAnim = useRef(new Animated.Value(0)).current;

    function openShareModal() {
        setShowShareModal(true);
        Animated.spring(shareModalAnim, {toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6}).start();
    }

    function closeShareModal() {
        Animated.timing(shareModalAnim, {toValue: 0, duration: 220, useNativeDriver: true})
            .start(() => setShowShareModal(false));
    }

    if (loading) {
        return (
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <View style={styles.centered}><ActivityIndicator color={ACCENT}/></View>
            </View>
        );
    }

    if (error || !event) {
        return (
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <View style={styles.centered}>
                    <Text style={styles.errorText}>{error ?? 'Event not found.'}</Text>
                </View>
            </View>
        );
    }

    // Compute recap stats
    const values = snapshots.map(s => s.total_value);
    const peak = values.length > 0 ? Math.max(...values) : null;
    const bottomY = insets.bottom + 24;
    return (
        <GestureHandlerRootView style={styles.container}>

            <View ref={canvasRef} style={styles.canvas} collapsable={false}>
                {/* Background: collage or fallback */}
                {snapshots.length > 0 ? (
                    <Collage photos={snapshots}/>
                ) : (
                    <View style={[StyleSheet.absoluteFill, {backgroundColor: BG}]}/>
                )}

                {/* Watermark */}
                <View style={styles.watermarkFixed} pointerEvents="none">
                    <View style={styles.watermark}>
                        <Text style={styles.watermarkText}>Chips Story</Text>
                    </View>
                </View>

                {/* Title */}
                <DraggableElement
                    initialX={0}
                    initialY={TOP_BAR_H}
                    centerHorizontally
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                >
                    <View style={styles.titleCard}>
                        <Text style={styles.titleName} numberOfLines={2}>{event.name}</Text>
                        <Text style={styles.titleMeta}>
                            {formatDate(event.date)}{event.location ? ` · ${event.location}` : ''}
                        </Text>
                    </View>
                </DraggableElement>

                {/* Busted stamp */}
                <DraggableElement
                    initialX={0}
                    initialY={H / 2 - 80}
                    centerHorizontally
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                >
                    <View style={[
                        styles.bustedStampBase,
                        {
                            shadowColor: '#000',
                            shadowOffset: {width: 0, height: 4},
                            shadowOpacity: 0.4,
                            shadowRadius: 8,
                        }
                    ]}>
                        <Text style={styles.bustedText}>BUSTED</Text>
                    </View>
                </DraggableElement>

                {/* Recap card */}
                <DraggableElement
                    initialX={0}
                    initialY={H - 200}
                    centerHorizontally
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                >
                    <View style={styles.recapCard}>
                        <View style={styles.recapStatRow}>
                            {event.buy_in != null && (
                                <View style={styles.recapStat}>
                                    <Text style={styles.recapStatVal}>
                                        {event.currency === 'EUR' ? '€' : '$'}{abbreviate(event.buy_in)}
                                    </Text>
                                    <Text style={styles.recapStatLabel}>BUY-IN</Text>
                                </View>
                            )}
                            {event.starting_stack != null && (
                                <View style={styles.recapStat}>
                                    <Text style={styles.recapStatVal}>{abbreviate(event.starting_stack)}</Text>
                                    <Text style={styles.recapStatLabel}>START</Text>
                                </View>
                            )}
                            {peak != null && (
                                <View style={styles.recapStat}>
                                    <Text style={[styles.recapStatVal, {color: ACCENT}]}>{abbreviate(peak)}</Text>
                                    <Text style={styles.recapStatLabel}>PEAK</Text>
                                </View>
                            )}
                            <View style={styles.recapStat}>
                                <Text style={styles.recapStatVal}>{snapshots.length}</Text>
                                <Text style={styles.recapStatLabel}>SNAPS</Text>
                            </View>
                        </View>
                    </View>
                </DraggableElement>
            </View>

            {/* Close */}
            <Animated.View style={[styles.topLeft, {top: insets.top + 12, opacity: barOpacity}]}>
                <IconBtn name="xmark" onPress={() => router.back()}/>
            </Animated.View>

            {/* Bottom bar */}
            <Animated.View style={[styles.bottomBar, {bottom: bottomY, opacity: barOpacity}]}>
                <View style={[styles.zone, styles.zoneLeft]}/>
                <View style={[styles.zone, styles.zoneCenter]}>
                    <IconBtn
                        name="square.and.arrow.up"
                        onPress={() => openShareModal()}
                        accent
                        loading={sharing}
                    />
                </View>
                <View style={[styles.zone, styles.zoneRight]}/>
            </Animated.View>

            {/* Share modal */}
            {showShareModal && (
                <Pressable style={styles.modalBackdrop} onPress={closeShareModal}>
                    <Animated.View
                        style={[
                            styles.modalSheet,
                            {paddingBottom: insets.bottom + 24},
                            {
                                transform: [{
                                    translateY: shareModalAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [400, 0],
                                    }),
                                }],
                                opacity: shareModalAnim.interpolate({
                                    inputRange: [0, 0.5, 1],
                                    outputRange: [0, 1, 1],
                                }),
                            },
                        ]}
                    >
                        <View style={styles.modalHandle}/>
                        <Text style={styles.modalTitle}>Share to</Text>
                        <View style={styles.shareAppRow}>
                            {SHARE_TARGETS.map(target => (
                                <Pressable
                                    key={target.name}
                                    style={styles.shareAppBtn}
                                    onPress={() => handleShareTo(target)}
                                >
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
    container: {flex: 1, backgroundColor: BG},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    errorText: {color: '#7a837a', fontSize: 14},

    canvas: {
        position: 'absolute', top: 0, left: 0,
        width: W, height: H,
    },

    collageOverlay: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.35)',
    },

    extraBadge: {
        position: 'absolute',
        right: 12, bottom: 12,
        backgroundColor: GLASS,
        borderRadius: 16,
        borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 10, paddingVertical: 5,
    },
    extraBadgeText: {
        color: TEXT_PRIMARY, fontSize: 11, fontWeight: '700', letterSpacing: 0.3,
    },

    draggable: {position: 'absolute'},

    snapLineV: {
        position: 'absolute', left: W / 2, top: 0,
        width: 1, height: H, backgroundColor: ACCENT, opacity: 0.6,
    },
    snapLineH: {
        position: 'absolute', top: H / 2, left: 0,
        width: W, height: 1, backgroundColor: ACCENT, opacity: 0.6,
    },

    topLeft: {position: 'absolute', left: 16},

    bottomBar: {
        position: 'absolute', left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 24,
    },
    zone: {
        width: (W - 48) / 3,
        alignItems: 'center',
        flexDirection: 'row',
    },
    zoneLeft: {justifyContent: 'flex-start'},
    zoneCenter: {justifyContent: 'center', gap: 10},
    zoneRight: {justifyContent: 'flex-end', gap: 8},

    iconBtnWrapper: {position: 'relative'},
    iconBtnDepth: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        borderRadius: 999, backgroundColor: ACCENT_DEPTH,
    },
    iconBtnBase: {
        width: 48, height: 48, borderRadius: 999,
        alignItems: 'center', justifyContent: 'center',
    },
    iconBtnGlass: {
        backgroundColor: GLASS,
        borderWidth: 1, borderColor: GLASS_BORDER,
    },
    iconBtnAccent: {backgroundColor: ACCENT},

    watermarkFixed: {
        position: 'absolute',
        right: 16,
        bottom: 96,
    },
    watermark: {
        backgroundColor: GLASS, borderRadius: 20,
        borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 10, paddingVertical: 5,
    },
    watermarkText: {color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 0.5},

    titleCard: {
        backgroundColor: GLASS, borderRadius: 14,
        borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 16, paddingVertical: 10,
        maxWidth: 240, alignItems: 'center', gap: 3,
    },
    titleName: {color: TEXT_PRIMARY, fontSize: 15, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3},
    titleMeta: {color: TEXT_DIM, fontSize: 11, textAlign: 'center'},

    bustedStampBase: {
        backgroundColor: 'rgba(239,68,68,0.92)',
        borderRadius: 8,
        borderWidth: 3,
        borderColor: '#ffffff',
        paddingHorizontal: 28,
        paddingVertical: 14,
    },
    bustedText: {
        color: '#ffffff',
        fontSize: 44,
        fontWeight: '900',
        letterSpacing: 4,
    },

    recapCard: {
        backgroundColor: GLASS,
        borderRadius: 14,
        borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 18, paddingVertical: 12,
        minWidth: 300,
    },
    recapStatRow: {
        flexDirection: 'row', justifyContent: 'space-around',
    },
    recapStat: {alignItems: 'center', gap: 3},
    recapStatVal: {color: TEXT_PRIMARY, fontSize: 15, fontWeight: '800'},
    recapStatLabel: {color: TEXT_DIM, fontSize: 9, fontWeight: '700', letterSpacing: 0.8},

    modalBackdrop: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end',
    },
    modalSheet: {
        backgroundColor: '#171a17',
        borderTopLeftRadius: 24, borderTopRightRadius: 24,
        paddingHorizontal: 20, paddingTop: 12,
    },
    modalHandle: {
        width: 36, height: 4, borderRadius: 2,
        backgroundColor: '#2a2e2a', alignSelf: 'center', marginBottom: 20,
    },
    modalTitle: {
        color: TEXT_PRIMARY, fontSize: 16, fontWeight: '700', marginBottom: 20,
    },

    shareAppRow: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        paddingBottom: 8,
    },
    shareAppBtn: {
        alignItems: 'center', gap: 8, flex: 1,
    },
    shareAppLogo: {
        width: 56, height: 56, borderRadius: 28,
        overflow: 'hidden',
    },
    shareAppName: {
        color: TEXT_DIM, fontSize: 11, fontWeight: '500', textAlign: 'center',
    },
});
