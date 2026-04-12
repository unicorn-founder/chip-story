import React, {useEffect, useRef, useState} from 'react';
import {
    ActivityIndicator,
    Alert,
    Animated,
    Dimensions,
    Image,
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
import {analytics} from "@/services/mixpanel";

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

interface ChipCount {
    chip_id: string;
    value: number;
    count: number;
    subtotal: number;
}

interface SnapshotDetail {
    id: string;
    total_value: number;
    chip_counts: ChipCount[];
    created_at: string;
    photo_url: string;
    big_blind: number | null;
    notes: string | null;
    event: {
        id: string;
        name: string;
        starting_stack: number | null;
        event_chips: { id: string; value: number; color: string | null }[];
    };
}

function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
}

function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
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
    /*{
        name: 'WhatsApp',
        logo: require('@/assets/images/whatsapp.jpg'),
        social: null,
        isStories: false,
        isNative: true,
    },*/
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

/* ── Single snapshot canvas ── */
function SnapshotCanvas({
    snapshot,
    prevValue,
    showStack,
    showChips,
    showDelta,
    showNotes,
    topBarH,
    onRef,
    onDragStart,
    onDragEnd,
}: {
    snapshot: SnapshotDetail;
    prevValue: number | null;
    showStack: boolean;
    showChips: boolean;
    showDelta: boolean;
    showNotes: boolean;
    topBarH: number;
    onRef: (ref: View | null) => void;
    onDragStart: () => void;
    onDragEnd: () => void;
}) {
    const chipCounts: ChipCount[] = Array.isArray(snapshot.chip_counts) ? snapshot.chip_counts : [];
    const activeChips = chipCounts.filter(c => c.count > 0).sort((a, b) => b.value - a.value);
    const totalChipCount = activeChips.reduce((sum, c) => sum + c.count, 0);
    const colorMap = Object.fromEntries(
        (snapshot.event.event_chips ?? []).map(c => [c.id, c.color])
    );

    const delta = prevValue != null ? snapshot.total_value - prevValue : null;
    const isUp = delta != null && delta >= 0;
    const roi = delta != null && prevValue != null && prevValue > 0
        ? (delta / prevValue) * 100
        : null;

    const CANVAS_BOTTOM = H - 160;

    return (
        <View ref={onRef} style={styles.canvas} collapsable={false}>
            <ExpoImage
                source={{uri: snapshot.photo_url}}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={200}
            />

            {/* Watermark */}
            <View style={styles.watermarkFixed} pointerEvents="none">
                <View style={styles.watermark}>
                    <Text style={styles.watermarkText}>Chips Story</Text>
                </View>
            </View>

            {/* Title */}
            <DraggableElement initialX={0} initialY={topBarH} centerHorizontally onDragStart={onDragStart} onDragEnd={onDragEnd}>
                <View style={styles.titleCard}>
                    <Text style={styles.titleName} numberOfLines={2}>{snapshot.event.name}</Text>
                    <Text style={styles.titleMeta}>
                        {formatDate(snapshot.created_at)} · {formatTime(snapshot.created_at)}
                    </Text>
                </View>
            </DraggableElement>

            {/* Stack */}
            {showStack && (
                <DraggableElement initialX={0} initialY={CANVAS_BOTTOM - 100} centerHorizontally onDragStart={onDragStart} onDragEnd={onDragEnd}>
                    <View style={styles.stackCard}>
                        <Text style={styles.stackLabel}>STACK</Text>
                        <View style={styles.stackValueRow}>
                            <Text style={styles.stackValue}>{snapshot.total_value.toLocaleString()}</Text>
                            {snapshot.big_blind != null && snapshot.big_blind > 0 && (
                                <>
                                    <Text style={styles.stackSlash}>/</Text>
                                    <Text style={styles.stackBB}>
                                        {Math.round(snapshot.total_value / snapshot.big_blind)} BBs
                                    </Text>
                                </>
                            )}
                        </View>
                        {showDelta && delta != null && (
                            <View style={styles.deltaRow}>
                                <Text style={[styles.deltaText, {color: isUp ? SUCCESS : DANGER}]}>
                                    {isUp ? '▲' : '▼'} {Math.abs(delta).toLocaleString()}
                                </Text>
                                {roi != null && (
                                    <Text style={[styles.roiText, {color: isUp ? SUCCESS : DANGER}]}>
                                        {isUp ? '+' : ''}{roi.toFixed(0)}%
                                    </Text>
                                )}
                            </View>
                        )}
                    </View>
                </DraggableElement>
            )}

            {/* Chips */}
            {showChips && activeChips.length > 0 && (
                <DraggableElement initialX={W / 2 - 110} initialY={CANVAS_BOTTOM - 320} centerHorizontally onDragStart={onDragStart} onDragEnd={onDragEnd}>
                    <View style={styles.chipsCard}>
                        {activeChips.map(chip => {
                            const color = colorMap[chip.chip_id] ?? null;
                            const barPct = chip.subtotal / Math.max(...activeChips.map(c => c.subtotal), 1);
                            return (
                                <View key={chip.chip_id} style={styles.chipRow}>
                                    <View style={styles.chipRowTop}>
                                        {color && <View style={[styles.chipDot, {backgroundColor: color}]}/>}
                                        <Text style={styles.chipPillText}>{chip.value.toLocaleString()}</Text>
                                        <Text style={styles.chipPillMuted}>×{chip.count}</Text>
                                        <Text style={styles.chipSubtotal}>{chip.subtotal.toLocaleString()}</Text>
                                    </View>
                                    <View style={styles.barTrack}>
                                        <View style={[styles.barFill, {
                                            width: `${Math.round(barPct * 100)}%` as any,
                                            backgroundColor: color ?? ACCENT,
                                        }]}/>
                                    </View>
                                </View>
                            );
                        })}
                        <View style={styles.chipTotalRow}>
                            <Text style={styles.chipTotalText}>{totalChipCount} chips total</Text>
                        </View>
                    </View>
                </DraggableElement>
            )}

            {showNotes && snapshot.notes && (
                <DraggableElement initialX={0} initialY={CANVAS_BOTTOM - 180} centerHorizontally onDragStart={onDragStart} onDragEnd={onDragEnd}>
                    <View style={styles.notesCard}>
                        <Text style={styles.notesText}>{snapshot.notes}</Text>
                    </View>
                </DraggableElement>
            )}
        </View>
    );
}

/* ── Main screen ── */
export default function SnapshotDetailScreen() {
    const {snapshotId, snapshotIds} = useLocalSearchParams<{
        snapshotId: string;
        snapshotIds?: string;
    }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const ids = snapshotIds ? snapshotIds.split(',') : [snapshotId];
    const initialIndex = Math.max(0, ids.indexOf(snapshotId));

    const [snapshots, setSnapshots] = useState<SnapshotDetail[]>([]);
    const [prevValues, setPrevValues] = useState<Record<string, number | null>>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [sharing, setSharing] = useState(false);
    const [currentIndex, setCurrentIndex] = useState(initialIndex);
    const [showShareModal, setShowShareModal] = useState(false);
    const [showOptionsModal, setShowOptionsModal] = useState(false);

    const [showStack, setShowStack] = useState(true);
    const [showChips, setShowChips] = useState(false);
    const [showDelta, setShowDelta] = useState(true);
    const [showNotes, setShowNotes] = useState(false);

    const canvasRefs = useRef<(View | null)[]>([]);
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
                const {data, error} = await supabase
                    .from('stack_snapshots')
                    .select(`
                        id, total_value, chip_counts, created_at, photo_url, big_blind, notes,
                        event:events(id, name, starting_stack, event_chips(id, value, color))
                    `)
                    .in('id', ids);
                if (error) throw error;

                const ordered = ids
                    .map(id => (data as SnapshotDetail[]).find(s => s.id === id))
                    .filter(Boolean) as SnapshotDetail[];
                setSnapshots(ordered);

                const prevMap: Record<string, number | null> = {};
                await Promise.all(ordered.map(async (snap) => {
                    const {data: prev} = await supabase
                        .from('stack_snapshots')
                        .select('total_value')
                        .eq('event_id', snap.event.id)
                        .lt('created_at', snap.created_at)
                        .order('created_at', {ascending: false})
                        .limit(1)
                        .maybeSingle();
                    prevMap[snap.id] = prev?.total_value ?? null;
                }));
                setPrevValues(prevMap);
            } catch {
                setError('Failed to load snapshots.');
            } finally {
                setLoading(false);
            }
        }
        load();
    }, []);

    async function handleShareTo(target: typeof SHARE_TARGETS[0]) {
        try {
            setSharing(true);
            setShowShareModal(false);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

            const currentCanvas = canvasRefs.current[currentIndex];
            if (!currentCanvas) return;

            const uri = await captureRef(currentCanvas, {format: 'png', quality: 1.0});

            // Save to camera roll
            const {status} = await MediaLibrary.requestPermissionsAsync();
            if (status === 'granted') {
                await MediaLibrary.saveToLibraryAsync(uri);
            }

            analytics.track('snapshot_shared', {
                show_stack: showStack,
                show_chips: showChips,
                show_delta: showDelta,
                show_notes: showNotes,
                has_big_blind: currentSnapshot.big_blind != null,
                has_notes: currentSnapshot.notes != null,
            });

            if (target.isNative) {
                // WhatsApp & Discord — use native share sheet
                await ExpoSharing.shareAsync(uri, {
                    mimeType: 'image/png',
                    UTI: 'public.png',
                });
            } else if (target.isStories) {
                // Instagram Stories — needs base64
                const base64 = await FileSystem.readAsStringAsync(uri, {encoding: 'base64'});
                await Share.shareSingle({
                    social: target.social!,
                    backgroundImage: `data:image/png;base64,${base64}`,
                    appId: FACEBOOK_APP_ID,
                } as any);
            } else {
                await ExpoSharing.shareAsync(uri, {
                    mimeType: 'image/png',
                    UTI: 'public.png',
                });
            }
        } catch (err: any) {
            console.error('Share error:', err);
            if (err?.message !== 'User did not share') {
                Alert.alert('Share failed', err?.message ?? 'Something went wrong.');
            }
        } finally {
            setSharing(false);
        }
    }

    const shareModalAnim = useRef(new Animated.Value(0)).current;
    const optionsModalAnim = useRef(new Animated.Value(0)).current;

    function openShareModal() {
        setShowShareModal(true);
        Animated.spring(shareModalAnim, {
            toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6,
        }).start();
    }

    function closeShareModal() {
        Animated.timing(shareModalAnim, {
            toValue: 0, duration: 220, useNativeDriver: true,
        }).start(() => setShowShareModal(false));
    }

    function openOptionsModal() {
        setShowOptionsModal(true);
        Animated.spring(optionsModalAnim, {
            toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6,
        }).start();
    }

    function closeOptionsModal() {
        Animated.timing(optionsModalAnim, {
            toValue: 0, duration: 220, useNativeDriver: true,
        }).start(() => setShowOptionsModal(false));
    }

    if (loading) {
        return (
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <View style={styles.centered}><ActivityIndicator color={ACCENT}/></View>
            </View>
        );
    }

    if (error || snapshots.length === 0) {
        return (
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <View style={styles.centered}>
                    <Text style={styles.errorText}>{error ?? 'Snapshot not found.'}</Text>
                </View>
            </View>
        );
    }

    const currentSnapshot = snapshots[currentIndex];
    const bottomY = insets.bottom + 24;

    return (
        <GestureHandlerRootView style={styles.container}>

            <SnapshotCanvas
                snapshot={currentSnapshot}
                prevValue={prevValues[currentSnapshot.id] ?? null}
                showStack={showStack}
                showChips={showChips}
                showDelta={showDelta}
                showNotes={showNotes}
                topBarH={TOP_BAR_H}
                onRef={ref => { canvasRefs.current[currentIndex] = ref; }}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
            />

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
                    <IconBtn
                        name="slider.horizontal.3"
                        onPress={() => openOptionsModal()}
                    />
                </View>
                <View style={[styles.zone, styles.zoneRight]}>
                    {ids.length > 1 && (
                        <>
                            <IconBtn
                                name="chevron.left"
                                onPress={() => setCurrentIndex(i => i - 1)}
                                disabled={currentIndex === 0}
                            />
                            <IconBtn
                                name="chevron.right"
                                onPress={() => setCurrentIndex(i => i + 1)}
                                disabled={currentIndex === ids.length - 1}
                            />
                        </>
                    )}
                </View>
            </Animated.View>

            {/* Share modal */}
            {showShareModal && (
                <Pressable style={styles.modalBackdrop} onPress={closeShareModal}>
                    <Animated.View
                        style={[
                            styles.modalSheet,
                            { paddingBottom: insets.bottom + 24 },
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

            {/* Display options modal */}
            {showOptionsModal && (
                <Pressable style={styles.modalBackdrop} onPress={closeOptionsModal}>
                    <Animated.View
                        style={[
                            styles.modalSheet,
                            { paddingBottom: insets.bottom + 24 },
                            {
                                transform: [{
                                    translateY: optionsModalAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [400, 0],
                                    }),
                                }],
                                opacity: optionsModalAnim.interpolate({
                                    inputRange: [0, 0.5, 1],
                                    outputRange: [0, 1, 1],
                                }),
                            },
                        ]}
                    >
                        <View style={styles.modalHandle}/>
                        <Text style={styles.modalTitle}>Display Options</Text>
                        <View style={styles.modalOptions}>
                            <Pressable
                                style={[styles.modalOption, showStack && styles.modalOptionActive]}
                                onPress={() => { Haptics.selectionAsync(); setShowStack(v => !v); }}
                            >
                                <Text style={[styles.modalOptionText, showStack && styles.modalOptionTextActive]}>Stack</Text>
                                {showStack && <IconSymbol name="checkmark" size={14} color={BG}/>}
                            </Pressable>
                            <Pressable
                                style={[styles.modalOption, showChips && styles.modalOptionActive]}
                                onPress={() => { Haptics.selectionAsync(); setShowChips(v => !v); }}
                            >
                                <Text style={[styles.modalOptionText, showChips && styles.modalOptionTextActive]}>Chip breakdown</Text>
                                {showChips && <IconSymbol name="checkmark" size={14} color={BG}/>}
                            </Pressable>
                            <Pressable
                                style={[styles.modalOption, showDelta && styles.modalOptionActive]}
                                onPress={() => { Haptics.selectionAsync(); setShowDelta(v => !v); }}
                            >
                                <Text style={[styles.modalOptionText, showDelta && styles.modalOptionTextActive]}>Delta / ROI</Text>
                                {showDelta && <IconSymbol name="checkmark" size={14} color={BG}/>}
                            </Pressable>
                            <Pressable
                                style={[styles.modalOption, showNotes && styles.modalOptionActive]}
                                onPress={() => { Haptics.selectionAsync(); setShowNotes(v => !v); }}
                            >
                                <Text style={[styles.modalOptionText, showNotes && styles.modalOptionTextActive]}>Notes</Text>
                                {showNotes && <IconSymbol name="checkmark" size={14} color={BG}/>}
                            </Pressable>
                        </View>
                    </Animated.View>
                </Pressable>
            )}

        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    notesCard: {
        backgroundColor: 'rgba(14,16,15,0.82)',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        paddingHorizontal: 18,
        paddingVertical: 14,
        maxWidth: 280,
    },
    notesText: {
        color: '#ffffff',
        fontSize: 15,
        fontWeight: '500',
        lineHeight: 22,
        opacity: 1,
    },

// Stack card — slightly smaller
    stackCard: {
        backgroundColor: GLASS, borderRadius: 14,
        borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 16, paddingVertical: 10,
        alignItems: 'center', gap: 1, minWidth: 160,
    },
    stackLabel: {color: TEXT_DIM, fontSize: 9, fontWeight: '700', letterSpacing: 1.2},
    stackValue: {color: TEXT_PRIMARY, fontSize: 32, fontWeight: '800', letterSpacing: -1.5},
    stackBB: {
        color: TEXT_DIM,
        fontSize: 17,
        fontWeight: '700',
        letterSpacing: -0.5,
    },
    stackValueRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 6,
    },
    stackSlash: {
        color: TEXT_DIM,
        fontSize: 24,
        fontWeight: '200',
        opacity: 0.4,
    },
    bbText: {
        fontSize: 13, fontWeight: '600', letterSpacing: 0.3,
    },
    snapLineV: {
        position: 'absolute', left: W / 2, top: 0,
        width: 1, height: H, backgroundColor: ACCENT, opacity: 0.6,
    },
    snapLineH: {
        position: 'absolute', top: H / 2, left: 0,
        width: W, height: 1, backgroundColor: ACCENT, opacity: 0.6,
    },
    container: {flex: 1, backgroundColor: BG},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    errorText: {color: '#7a837a', fontSize: 14},

    canvas: {
        position: 'absolute', top: 0, left: 0,
        width: W, height: H,
    },
    draggable: {position: 'absolute'},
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
        maxWidth: 220, alignItems: 'center', gap: 3,
    },
    titleName: {color: TEXT_PRIMARY, fontSize: 15, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3},
    titleMeta: {color: TEXT_DIM, fontSize: 11, textAlign: 'center'},

    deltaRow: {flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2},
    deltaText: {fontSize: 15, fontWeight: '700'},
    roiText: {fontSize: 12, fontWeight: '600', opacity: 0.85},

    chipsCard: {
        backgroundColor: GLASS, borderRadius: 14,
        borderWidth: 1, borderColor: GLASS_BORDER,
        padding: 12, gap: 8, minWidth: 280,
    },
    chipRow: {gap: 4},
    chipRowTop: {flexDirection: 'row', alignItems: 'center', gap: 6},
    chipDot: {width: 8, height: 8, borderRadius: 4},
    chipPillText: {color: TEXT_PRIMARY, fontSize: 12, fontWeight: '700', flex: 1},
    chipPillMuted: {color: TEXT_DIM, fontSize: 11, fontWeight: '500'},
    chipSubtotal: {color: TEXT_DIM, fontSize: 11, fontWeight: '600'},
    barTrack: {height: 3, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 2, overflow: 'hidden'},
    barFill: {height: 3, borderRadius: 2, opacity: 0.7},
    chipTotalRow: {borderTopWidth: 1, borderTopColor: GLASS_BORDER, paddingTop: 8, marginTop: 2},
    chipTotalText: {color: ACCENT, fontSize: 11, fontWeight: '700'},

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

    modalOptions: {gap: 10},
    modalOption: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        backgroundColor: GLASS, borderRadius: 14,
        borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 16, paddingVertical: 14,
    },
    modalOptionActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    modalOptionText: {color: TEXT_PRIMARY, fontSize: 15, fontWeight: '600'},
    modalOptionTextActive: {color: BG},
});
