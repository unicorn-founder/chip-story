// app/busto-share.tsx
//
// The "busted" recap: a collage of the event's snapshot photos with a draggable
// title card, BUSTED stamp and stats card, captured and shared like the other
// posters. Matches "Share — Busted recap" on the Figma App screens page. No
// route pushes here today (Bust records a 0 stack and goes back).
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
import {analytics} from '@/services/mixpanel';
import {color, radius, type} from '@/constants/design';
import {IconButton} from '@/components/cs/controls';
import {Icon, type IconName} from '@/components/cs/icon';
import {SheetGrabber, abbreviate} from '@/components/cs/layout';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {demoEvent, demoSnapshotsFor} from '@/services/screenshot-fixtures';

const {width: W, height: H} = Dimensions.get('window');

const FACEBOOK_APP_ID = '934211069229145';
const MAX_COLLAGE_PHOTOS = 6;
const STAMP_RED = 'rgba(255,107,94,0.94)';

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

/* ── Share targets ── */
const INSTAGRAM = ['#FCB045', '#DB2980', '#8233B5'];

const SHARE_TARGETS: {
    /** Also the analytics `target` value — keep stable. */
    name: string;
    /** Shorter label under the tile, when it differs from `name`. */
    label?: string;
    icon: IconName;
    colors: string[];
    social: typeof Share.Social[keyof typeof Share.Social] | null;
    isStories: boolean;
    isNative: boolean;
}[] = [
    {
        name: 'Instagram',
        icon: 'instagram',
        colors: INSTAGRAM,
        social: Share.Social.INSTAGRAM,
        isStories: false,
        isNative: false,
    },
    {
        name: 'Instagram Stories',
        label: 'Stories',
        icon: 'camera',
        colors: INSTAGRAM,
        social: Share.Social.INSTAGRAM_STORIES,
        isStories: true,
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
            {/* Overlay for text legibility */}
            <View style={styles.collageOverlay} pointerEvents="none"/>
            {extra > 0 && (
                <View style={styles.extraBadge} pointerEvents="none">
                    <Text style={[type.labelS, {color: color.text}]}>+{extra} more</Text>
                </View>
            )}
        </View>
    );
}

function CollageDividers({count}: {count: number}) {
    const lineStyle = {backgroundColor: color.canvas, position: 'absolute' as const};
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

function RecapStat({label, value, accent = false}: {label: string; value: string; accent?: boolean}) {
    return (
        <View style={styles.recapStat}>
            <Text style={[type.overline, {color: color.textTertiary}]}>{label}</Text>
            <Text style={[type.numM, accent && {color: color.lime}]}>{value}</Text>
        </View>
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
            if (SCREENSHOT_MODE) {
                const demo = demoEvent(eventId);
                setEvent(demo);
                setSnapshots(demoSnapshotsFor(demo.id).filter(s => s.total_value > 0).slice(-4));
                setLoading(false);
                return;
            }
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
                <View style={styles.centered}><ActivityIndicator color={color.lime}/></View>
            </View>
        );
    }

    if (error || !event) {
        return (
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <View style={styles.centered}>
                    <Text style={[type.bodyM, {color: color.textSecondary}]}>{error ?? 'Event not found.'}</Text>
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
                    <View style={[StyleSheet.absoluteFill, {backgroundColor: color.canvas}]}/>
                )}

                {/* Watermark */}
                <View style={styles.watermarkFixed} pointerEvents="none">
                    <View style={styles.watermark}>
                        <Text style={[type.labelS, {color: color.lime}]}>Chips Story</Text>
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
                        <Text style={[type.displayM, {textAlign: 'center'}]} numberOfLines={2}>{event.name}</Text>
                        <Text style={[type.numS, {color: color.textSecondary, textAlign: 'center'}]}>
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
                    <View style={styles.bustedStamp}>
                        <Text style={styles.bustedText}>BUSTED</Text>
                    </View>
                </DraggableElement>

                {/* Recap card */}
                <DraggableElement
                    initialX={0}
                    initialY={H - 262}
                    centerHorizontally
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                >
                    <View style={styles.recapCard}>
                        {event.buy_in != null && (
                            <RecapStat
                                label="Buy-in"
                                value={`${event.currency === 'EUR' ? '€' : '$'}${abbreviate(event.buy_in)}`}
                            />
                        )}
                        {event.starting_stack != null && (
                            <RecapStat label="Start" value={abbreviate(event.starting_stack)}/>
                        )}
                        {peak != null && <RecapStat label="Peak" value={abbreviate(peak)} accent/>}
                        <RecapStat label="Snaps" value={String(snapshots.length)}/>
                    </View>
                </DraggableElement>
            </View>

            {/* Close */}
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

            {/* Bottom bar */}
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
                        <SheetGrabber/>
                        <Text style={type.titleL}>Share to</Text>
                        <View style={styles.shareAppRow}>
                            {SHARE_TARGETS.map(target => (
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
                                    <Text style={type.labelS}>{target.label ?? target.name}</Text>
                                </Pressable>
                            ))}
                        </View>
                        <Text style={[type.bodyS, {color: color.textTertiary}]}>
                            Your recap is also saved to your photo library.
                        </Text>
                    </Animated.View>
                </Pressable>
            )}

        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.canvas},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center'},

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
        backgroundColor: color.overlay,
        borderRadius: radius.full,
        borderWidth: 1, borderColor: color.borderStrong,
        paddingHorizontal: 10, paddingVertical: 4,
    },

    draggable: {position: 'absolute'},

    snapLineV: {
        position: 'absolute', left: W / 2, top: 0,
        width: 1, height: H, backgroundColor: color.lime, opacity: 0.6,
    },
    snapLineH: {
        position: 'absolute', top: H / 2, left: 0,
        width: W, height: 1, backgroundColor: color.lime, opacity: 0.6,
    },

    topLeft: {position: 'absolute', left: 16},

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

    watermarkFixed: {
        position: 'absolute',
        right: 16,
        bottom: 126,
    },
    watermark: {
        backgroundColor: color.overlay, borderRadius: radius.full,
        borderWidth: 1, borderColor: color.borderStrong,
        paddingHorizontal: 10, paddingVertical: 4,
    },

    titleCard: {
        backgroundColor: color.overlay, borderRadius: radius.lg - 2,
        borderWidth: 1, borderColor: color.borderStrong,
        paddingHorizontal: 18, paddingVertical: 12,
        maxWidth: W - 64, alignItems: 'center', gap: 4,
    },

    bustedStamp: {
        backgroundColor: STAMP_RED,
        borderRadius: radius.md - 2,
        borderWidth: 3,
        borderColor: '#FFFFFF',
        paddingHorizontal: 22,
        paddingVertical: 8,
        transform: [{rotate: '8deg'}],
        shadowColor: '#000',
        shadowOffset: {width: 0, height: 12},
        shadowOpacity: 0.5,
        shadowRadius: 24,
    },
    bustedText: {
        color: '#FFFFFF',
        fontSize: 46,
        fontWeight: '900',
        letterSpacing: 4,
    },

    recapCard: {
        flexDirection: 'row', gap: 20,
        backgroundColor: color.overlay,
        borderRadius: radius.lg - 2,
        borderWidth: 1, borderColor: color.borderStrong,
        paddingHorizontal: 20, paddingVertical: 14,
    },
    recapStat: {gap: 3},

    modalBackdrop: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: color.overlay,
        justifyContent: 'flex-end',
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
