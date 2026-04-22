import React, {useEffect, useRef, useState} from 'react';
import {
    ActivityIndicator,
    Alert,
    Animated,
    Dimensions,
    Keyboard,
    KeyboardEvent,
    KeyboardAvoidingView,
    PanResponder,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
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
import {
    GiphyContent,
    GiphyContentType,
    GiphyGridView,
    GiphyMedia,
    GiphyMediaView,
    GiphySDK,
    GiphyThemePreset,
} from '@giphy/react-native-sdk';

GiphySDK.configure({apiKey: process.env.EXPO_PUBLIC_GIPHY_API_KEY!});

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
const TRASH_ZONE_HEIGHT = 100;

// ── Font config — add entries here to support more fonts ──
const FONTS = [
    {id: 'bold', label: 'Bold', family: undefined as string | undefined, weight: '800' as const},
    {id: 'mono', label: 'Mono', family: 'Courier', weight: '400' as const},
    {id: 'modern', label: 'Modern', family: 'Helvetica Neue', weight: '300' as const},
    {id: 'classic', label: 'Classic', family: 'Georgia', weight: '400' as const},
    {id: 'signature', label: 'Signature', family: 'Snell Roundhand', weight: '400' as const},
    {id: 'editor', label: 'Editor', family: 'Times New Roman', weight: '400' as const},
    {id: 'poster', label: 'Poster', family: 'Impact', weight: '400' as const},
    {id: 'bubble', label: 'Bubble', family: 'Chalkboard SE', weight: '400' as const},
    {id: 'deco', label: 'Deco', family: 'Didot', weight: '400' as const},
    {id: 'squeeze', label: 'Squeeze', family: 'Arial Narrow', weight: '700' as const},
    {id: 'typewriter', label: 'Typewriter', family: 'Courier New', weight: '400' as const},
    {id: 'strong', label: 'Strong', family: 'Helvetica Neue', weight: '900' as const},
    {id: 'meme', label: 'Meme', family: 'Impact', weight: '900' as const},
    {id: 'elegant', label: 'Elegant', family: 'Baskerville', weight: '400' as const},
    {id: 'directional', label: 'Directional', family: 'Futura', weight: '500' as const},
    {id: 'literature', label: 'Literature', family: 'Palatino', weight: '400' as const},
];

// ── Sticker themes — add more here without touching component logic ──
const STICKER_THEMES = [
    {id: 'glass', bg: GLASS, border: GLASS_BORDER, text: TEXT_PRIMARY, label: 'Glass'},
    {id: 'lime', bg: 'rgba(212,232,21,0.15)', border: ACCENT, text: ACCENT, label: 'Lime'},
    {id: 'white', bg: '#ffffff', border: 'transparent', text: '#0e100f', label: 'White'},
    {id: 'outline', bg: 'transparent', border: TEXT_PRIMARY, text: TEXT_PRIMARY, label: 'Outline'},
];

// ── Color palette ──
const TEXT_COLORS = [
    '#FFFFFF', '#000000', '#D4E815', '#3B8DD4',
    '#4CAF50', '#FFB300', '#FF6B00', '#EF4444',
    '#E91E8C', '#9C27B0',
];

// ── Poker quick-search tags ──
const POKER_TAGS = ['poker', 'casino', 'cards', 'chips', 'win', 'gg'];

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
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
        event_chips: {id: string; value: number; color: string | null}[];
    };
}

interface TextElement {
    id: string;
    type: 'text';
    text: string;
    color: string;
    fontIndex: number;
    align: 'left' | 'center' | 'right';
    hasBackground: boolean;
    italic: boolean;
}

interface GiphyStickerElement {
    id: string;
    type: 'giphy';
    media: GiphyMedia;
}

type CustomStickerType = 'event' | 'location' | 'bigblind' | 'chips' | 'notes' | 'stack' | 'datetime';

interface CustomStickerElement {
    id: string;
    type: 'custom';
    stickerType: CustomStickerType;
    themeIndex: number;
    snapshot: SnapshotDetail;
    colorMap: Record<string, string | null>;
}

type AnyElement = TextElement | GiphyStickerElement | CustomStickerElement;
type TextElementData = Omit<TextElement, 'id' | 'type'>;

// ── Share targets ──
const SHARE_TARGETS = [
    {name: 'Instagram', logo: require('@/assets/images/instagram.png'), social: Share.Social.INSTAGRAM, isStories: false, isNative: false},
    {name: 'Instagram Stories', logo: require('@/assets/images/instagram-stories.png'), social: Share.Social.INSTAGRAM_STORIES, isStories: true, isNative: false},
    {name: 'Telegram', logo: require('@/assets/images/telegram.jpg'), social: Share.Social.TELEGRAM, isStories: false, isNative: false},
    {name: 'Discord', logo: require('@/assets/images/discord.png'), social: null, isStories: false, isNative: true},
];

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────
function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
}
function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
}

// ─────────────────────────────────────────────
// Custom sticker definitions
// ─────────────────────────────────────────────
const CUSTOM_STICKERS: {type: CustomStickerType; label: string; icon: string}[] = [
    {type: 'event', label: 'Event', icon: '🏆'},
    {type: 'stack', label: 'Stack', icon: '💰'},
    {type: 'bigblind', label: 'Big Blind', icon: '🎯'},
    {type: 'chips', label: 'Chip Breakdown', icon: '🪙'},
    {type: 'notes', label: 'Notes', icon: '📝'},
    {type: 'datetime', label: 'Date & Time', icon: '🕐'},
];

// Plain View — no Pressable, gesture fully owned by DraggableElement
function CustomStickerContent({el}: {el: CustomStickerElement}) {
    const theme = STICKER_THEMES[el.themeIndex % STICKER_THEMES.length];
    const s = el.snapshot;
    const chipCounts = Array.isArray(s.chip_counts) ? s.chip_counts : [];
    const activeChips = chipCounts.filter(c => c.count > 0).sort((a, b) => b.value - a.value);

    const containerStyle = {
        backgroundColor: theme.bg,
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: 14,
        padding: 12,
        minWidth: 140,
        maxWidth: 240,
    };
    const labelStyle = {color: theme.text, fontSize: 9, fontWeight: '700' as const, letterSpacing: 1.2, opacity: 0.7, marginBottom: 4};
    const valueStyle = {color: theme.text, fontSize: 16, fontWeight: '800' as const};

    return (
        <View style={containerStyle}>
            {el.stickerType === 'event' && (
                <>
                    <Text style={labelStyle}>EVENT</Text>
                    <Text style={valueStyle} numberOfLines={2}>{s.event.name}</Text>
                </>
            )}
            {el.stickerType === 'stack' && (
                <>
                    <Text style={labelStyle}>STACK</Text>
                    <Text style={[valueStyle, {fontSize: 22}]}>{s.total_value.toLocaleString()}</Text>
                </>
            )}
            {el.stickerType === 'bigblind' && s.big_blind != null && (
                <>
                    <Text style={labelStyle}>BIG BLIND</Text>
                    <Text style={valueStyle}>{s.big_blind.toLocaleString()}</Text>
                    <Text style={[labelStyle, {marginTop: 2}]}>{Math.round(s.total_value / s.big_blind)} BBs</Text>
                </>
            )}
            {el.stickerType === 'chips' && (
                <>
                    <Text style={labelStyle}>CHIP BREAKDOWN</Text>
                    {activeChips.slice(0, 4).map(chip => {
                        const color = el.colorMap[chip.chip_id];
                        return (
                            <View key={chip.chip_id} style={{flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3}}>
                                {color && <View style={{width: 8, height: 8, borderRadius: 4, backgroundColor: color}} />}
                                <Text style={{color: theme.text, fontSize: 12, fontWeight: '600'}}>{chip.value.toLocaleString()}</Text>
                                <Text style={{color: theme.text, fontSize: 12, opacity: 0.6}}>×{chip.count}</Text>
                            </View>
                        );
                    })}
                </>
            )}
            {el.stickerType === 'notes' && s.notes && (
                <>
                    <Text style={labelStyle}>NOTE</Text>
                    <Text style={{color: theme.text, fontSize: 13, fontWeight: '500', lineHeight: 18}} numberOfLines={3}>{s.notes}</Text>
                </>
            )}
            {el.stickerType === 'datetime' && (
                <>
                    <Text style={labelStyle}>TIME</Text>
                    <Text style={valueStyle}>{formatTime(s.created_at)}</Text>
                    <Text style={[labelStyle, {marginTop: 2}]}>{formatDate(s.created_at)}</Text>
                </>
            )}
        </View>
    );
}

// ─────────────────────────────────────────────
// Trash zone
// ─────────────────────────────────────────────
function TrashZone({visible, active}: {visible: boolean; active: boolean}) {
    const opacity = useRef(new Animated.Value(0)).current;
    const scale = useRef(new Animated.Value(0.8)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(opacity, {toValue: visible ? 1 : 0, duration: 200, useNativeDriver: true}),
            Animated.spring(scale, {toValue: visible ? 1 : 0.8, useNativeDriver: true, speed: 20, bounciness: 6}),
        ]).start();
    }, [visible]);

    return (
        <Animated.View style={[styles.trashZone, {opacity, transform: [{scale}]}]}>
            <View style={[styles.trashCircle, active && styles.trashCircleActive]}>
                <Text style={styles.trashIcon}>🗑️</Text>
            </View>
            <Text style={styles.trashLabel}>Drop to delete</Text>
        </Animated.View>
    );
}

// ─────────────────────────────────────────────
// IconBtn
// ─────────────────────────────────────────────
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
                <Animated.View pointerEvents="none" style={[styles.iconBtnDepth, {transform: [{translateY: depthTranslateY}], opacity: depthOpacity}]} />
            )}
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable style={[styles.iconBtnBase, accent ? styles.iconBtnAccent : styles.iconBtnGlass]} onPress={onPress} onPressIn={handlePressIn} onPressOut={handlePressOut} disabled={disabled}>
                    {loading
                        ? <ActivityIndicator size="small" color={accent ? BG : TEXT_PRIMARY} />
                        : <IconSymbol name={name} size={18} color={accent ? BG : TEXT_PRIMARY} />
                    }
                </Pressable>
            </Animated.View>
        </View>
    );
}

// ─────────────────────────────────────────────
// DraggableElement with trash detection + tap
// ─────────────────────────────────────────────
const SNAP_THRESHOLD = 8;

function DraggableElement({children, initialX, initialY, centerHorizontally = false, onDragStart, onDragEnd, onTrashActive, onDelete, onTap}: {
    children: React.ReactNode;
    initialX: number;
    initialY: number;
    centerHorizontally?: boolean;
    onDragStart?: () => void;
    onDragEnd?: () => void;
    onTrashActive?: (active: boolean) => void;
    onDelete?: () => void;
    onTap?: () => void;
}) {
    const centred = useRef(false);
    const offset = useRef({x: initialX, y: initialY});
    const pan = useRef(new Animated.ValueXY({x: initialX, y: initialY})).current;
    const dragScale = useRef(new Animated.Value(1)).current;
    const pinchScale = useRef(new Animated.Value(1)).current;
    const rotation = useRef(new Animated.Value(0)).current;
    const currentScale = useRef(1);
    const currentRotation = useRef(0);
    const rotationAtGestureStart = useRef(0);
    const elementSize = useRef({w: 0, h: 0});
    const inTrash = useRef(false);
    const pressStart = useRef(0);
    const hasMoved = useRef(false);
    const initialDistance = useRef<number | null>(null);
    const initialAngle = useRef<number | null>(null);
    const scaleAtGestureStart = useRef(1);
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

    function isInTrashZone(y: number) {
        return y + elementSize.current.h > H - TRASH_ZONE_HEIGHT;
    }

    function getDistance(touches: any[]) {
        const [a, b] = touches;
        const dx = a.pageX - b.pageX;
        const dy = a.pageY - b.pageY;
        return Math.sqrt(dx * dx + dy * dy);
    }

    function getAngle(touches: any[]) {
        const [a, b] = touches;
        const dx = b.pageX - a.pageX;
        const dy = b.pageY - a.pageY;
        return Math.atan2(dy, dx) * (180 / Math.PI);
    }

    const panResponder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
            pressStart.current = Date.now();
            hasMoved.current = false;
            initialDistance.current = null;
            initialAngle.current = null;
            onDragStart?.();
            pan.setOffset({x: offset.current.x, y: offset.current.y});
            pan.setValue({x: 0, y: 0});
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            Animated.spring(dragScale, {toValue: 1.05, useNativeDriver: true, speed: 40, bounciness: 0}).start();
        },
        onPanResponderMove: (evt, g) => {
            const touches = evt.nativeEvent.touches;

            if (touches.length >= 2) {
                // Two finger — scale + rotate simultaneously
                hasMoved.current = true;
                const dist = getDistance(touches);
                const angle = getAngle(touches);

                if (initialDistance.current === null) {
                    initialDistance.current = dist;
                    initialAngle.current = angle;
                    scaleAtGestureStart.current = currentScale.current;
                    rotationAtGestureStart.current = currentRotation.current;
                }

                // Scale
                const ratio = dist / initialDistance.current;
                const nextScale = Math.min(Math.max(scaleAtGestureStart.current * ratio, 0.3), 4);
                currentScale.current = nextScale;
                pinchScale.setValue(nextScale);

                // Rotation
                const angleDelta = angle - initialAngle.current!;
                const nextRotation = rotationAtGestureStart.current + angleDelta;
                currentRotation.current = nextRotation;
                rotation.setValue(nextRotation);

                return;
            }

            // Single finger — drag only
            initialDistance.current = null;
            initialAngle.current = null;

            if (Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4) {
                hasMoved.current = true;
            }

            const x = offset.current.x + g.dx;
            const y = offset.current.y + g.dy;
            const {w} = elementSize.current;

            const elCenterX = x + w / 2;
            const isSnapV = Math.abs(elCenterX - W / 2) < SNAP_THRESHOLD;
            if (isSnapV !== snapVTriggered.current) {
                snapVTriggered.current = isSnapV;
                setSnapV(isSnapV);
                if (isSnapV) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            }
            const elCenterY = y + elementSize.current.h / 2;
            const isSnapH = Math.abs(elCenterY - H / 2) < SNAP_THRESHOLD;
            if (isSnapH !== snapHTriggered.current) {
                snapHTriggered.current = isSnapH;
                setSnapH(isSnapH);
                if (isSnapH) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            }

            const inT = isInTrashZone(y);
            if (inT !== inTrash.current) {
                inTrash.current = inT;
                onTrashActive?.(inT);
                if (inT) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            }

            pan.setValue({x: g.dx, y: g.dy});
        },
        onPanResponderRelease: (_, g) => {
            initialDistance.current = null;
            initialAngle.current = null;
            const duration = Date.now() - pressStart.current;
            const moved = hasMoved.current;
            const finalY = offset.current.y + g.dy;

            // Trash drop
            if (isInTrashZone(finalY)) {
                onDelete?.();
                onTrashActive?.(false);
                inTrash.current = false;
                return;
            }

            // Tap detection: didn't move and released quickly
            if (!moved && duration < 200) {
                onTap?.();
                pan.flattenOffset();
                Animated.spring(dragScale, {toValue: 1, useNativeDriver: true, speed: 30, bounciness: 4}).start();
                onDragEnd?.();
                return;
            }

            onDragEnd?.();
            pan.flattenOffset();
            offset.current = {x: offset.current.x + g.dx, y: offset.current.y + g.dy};
            setSnapH(false); setSnapV(false);
            snapHTriggered.current = false; snapVTriggered.current = false;
            inTrash.current = false;
            onTrashActive?.(false);
            Animated.spring(dragScale, {toValue: 1, useNativeDriver: true, speed: 30, bounciness: 4}).start();
        },
    })).current;

    return (
        <>
            {snapV && <View pointerEvents="none" style={styles.snapLineV} />}
            {snapH && <View pointerEvents="none" style={styles.snapLineH} />}
            <Animated.View
                {...panResponder.panHandlers}
                onLayout={onLayout}
                style={[styles.draggable, {
                    transform: [
                        {translateX: pan.x},
                        {translateY: pan.y},
                        {scale: Animated.multiply(dragScale, pinchScale)},
                        {rotate: rotation.interpolate({
                                inputRange: [-360, 360],
                                outputRange: ['-360deg', '360deg'],
                            })},
                    ],
                }]}
            >
                {children}
            </Animated.View>
        </>
    );
}



// ─────────────────────────────────────────────
// Unified Sticker Modal
// ─────────────────────────────────────────────
function StickerModal({snapshot, colorMap, onCustomSticker, onGiphySticker, onClose}: {
    snapshot: SnapshotDetail;
    colorMap: Record<string, string | null>;
    onCustomSticker: (type: CustomStickerType) => void;
    onGiphySticker: (media: GiphyMedia) => void;
    onClose: () => void;
}) {
    const [searchQuery, setSearchQuery] = useState('');
    const [activeTag, setActiveTag] = useState('poker');
    const slideAnim = useRef(new Animated.Value(H)).current;

    useEffect(() => {
        Animated.spring(slideAnim, {toValue: 0, useNativeDriver: true, speed: 20, bounciness: 6}).start();
    }, []);

    function close() {
        Animated.timing(slideAnim, {toValue: H, duration: 250, useNativeDriver: true}).start(onClose);
    }

    const giphyContent = searchQuery.length > 0
        ? GiphyContent.search({searchQuery, mediaType: GiphyContentType.Sticker})
        : GiphyContent.search({searchQuery: activeTag, mediaType: GiphyContentType.Sticker});

    return (
        <Pressable style={styles.stickerModalBackdrop} onPress={close}>
            <Animated.View style={[styles.stickerModalSheet, {transform: [{translateY: slideAnim}]}]}>
                <Pressable>
                    <View style={styles.modalHandle} />

                    <View style={styles.stickerSearchRow}>
                        <IconSymbol name="magnifyingglass" size={16} color={TEXT_DIM} />
                        <TextInput
                            style={styles.stickerSearchInput}
                            placeholder="Search stickers..."
                            placeholderTextColor="#555"
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                            selectionColor={ACCENT}
                            color={TEXT_PRIMARY}
                            returnKeyType="search"
                        />
                        {searchQuery.length > 0 && (
                            <Pressable onPress={() => setSearchQuery('')}>
                                <IconSymbol name="xmark.circle.fill" size={16} color={TEXT_DIM} />
                            </Pressable>
                        )}
                    </View>

                    {searchQuery.length === 0 && (
                        <View style={styles.customStickerSection}>
                            <Text style={styles.customStickerSectionTitle}>Chips Story</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.customStickerRow}>
                                {CUSTOM_STICKERS.filter(cs => {
                                    if (cs.type === 'bigblind') return snapshot.big_blind != null;
                                    if (cs.type === 'notes') return snapshot.notes != null && snapshot.notes.length > 0;
                                    return true;
                                }).map(cs => (
                                    <Pressable
                                        key={cs.type}
                                        style={styles.customStickerChip}
                                        onPress={() => { onCustomSticker(cs.type); close(); }}
                                    >
                                        <Text style={styles.customStickerChipIcon}>{cs.icon}</Text>
                                        <Text style={styles.customStickerChipLabel}>{cs.label}</Text>
                                    </Pressable>
                                ))}
                            </ScrollView>
                        </View>
                    )}

                    {searchQuery.length === 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tagRow}>
                            {POKER_TAGS.map(t => (
                                <Pressable
                                    key={t}
                                    style={[styles.tag, activeTag === t && styles.tagActive]}
                                    onPress={() => setActiveTag(t)}
                                >
                                    <Text style={[styles.tagText, activeTag === t && styles.tagTextActive]}>#{t}</Text>
                                </Pressable>
                            ))}
                        </ScrollView>
                    )}

                    <GiphyGridView
                        content={giphyContent}
                        cellPadding={3}
                        style={styles.giphyGrid}
                        onMediaSelect={(e) => {
                            onGiphySticker(e.nativeEvent.media);
                            close();
                        }}
                        theme={GiphyThemePreset.Dark}
                    />
                </Pressable>
            </Animated.View>
        </Pressable>
    );
}

function useKeyboardHeight() {
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    useEffect(() => {
        const show = Keyboard.addListener('keyboardWillShow', (e: KeyboardEvent) => {
            setKeyboardHeight(e.endCoordinates.height);
        });
        const hide = Keyboard.addListener('keyboardWillHide', () => {
            setKeyboardHeight(0);
        });
        return () => { show.remove(); hide.remove(); };
    }, []);
    return keyboardHeight;
}

type ToolbarMode = 'none' | 'font' | 'color' | 'align';

function TextEditorOverlay({onDone, onCancel, initial}: {
    onDone: (el: TextElementData) => void;
    onCancel: () => void;
    initial?: TextElementData;
}) {
    const inputRef = useRef<TextInput>(null);
    const [text, setText] = useState(initial?.text ?? '');
    const [colorIdx, setColorIdx] = useState(() => {
        const idx = TEXT_COLORS.indexOf(initial?.color ?? '#FFFFFF');
        return idx >= 0 ? idx : 0;
    });
    const [fontIdx, setFontIdx] = useState(initial?.fontIndex ?? 0);
    const [align, setAlign] = useState<'left' | 'center' | 'right'>(initial?.align ?? 'center');
    const [hasBackground, setHasBg] = useState(initial?.hasBackground ?? false);
    const [italic, setItalic] = useState(initial?.italic ?? false);
    const [activePanel, setActivePanel] = useState<ToolbarMode>('font');

    const keyboardHeight = useKeyboardHeight();
    const color = TEXT_COLORS[colorIdx];
    const bgColor = color + '33';
    const font = FONTS[fontIdx];
    const alignIcons = ['text.alignleft', 'text.aligncenter', 'text.alignright'] as const;
    const alignValues: Array<'left' | 'center' | 'right'> = ['left', 'center', 'right'];

    function togglePanel(mode: ToolbarMode) {
        setActivePanel(prev => prev === mode ? 'none' : mode);
    }

    function handleDone() {
        if (text.trim()) onDone({text, color, fontIndex: fontIdx, align, hasBackground, italic});
    }

    function handleBackdropPress() {
        if (text.trim()) {
            onDone({text, color, fontIndex: fontIdx, align, hasBackground, italic});
        } else {
            onCancel();
        }
    }

    // Toolbar bottom — sits above keyboard with gap
    const toolbarBottom = keyboardHeight + 12;
    // Input sits in the upper portion of the screen, above the toolbar
    const inputBottom = toolbarBottom + 160; // rough toolbar height

    return (
        <View style={teStyles.overlay}>

            {/* Backdrop — tapping outside the input saves/dismisses */}
            <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropPress} />

            {/* Cancel */}
            <Pressable style={teStyles.cancelBtn} onPress={onCancel}>
                <Text style={teStyles.cancelText}>Cancel</Text>
            </Pressable>

            {/* Done */}
            <Pressable style={teStyles.doneBtn} onPress={handleDone}>
                <Text style={teStyles.doneText}>Done</Text>
            </Pressable>

            {/* The actual TextInput styled as canvas text — centered on screen */}
            <View
                style={[teStyles.inputWrapper, {bottom: inputBottom}]}
                pointerEvents="box-none"
            >
                <TextInput
                    ref={inputRef}
                    value={text}
                    onChangeText={setText}
                    multiline
                    autoFocus
                    textAlign={align}
                    placeholder="Tap to type..."
                    placeholderTextColor="rgba(255,255,255,0.3)"
                    selectionColor={ACCENT}
                    style={[
                        teStyles.input,
                        {color, textAlign: align, fontStyle: italic ? 'italic' : 'normal'},
                        font.family ? {fontFamily: font.family} : {},
                        {fontWeight: font.weight},
                        hasBackground && {
                            backgroundColor: bgColor,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 6,
                        },
                    ]}
                />
            </View>

            {/* Toolbar — floats above keyboard */}
            <View style={[teStyles.toolbar, {bottom: toolbarBottom}]}>

                {/* Secondary panel */}
                {activePanel === 'color' && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        contentContainerStyle={teStyles.panelRow}
                    >
                        {TEXT_COLORS.map((c, i) => (
                            <Pressable
                                key={c}
                                onPress={() => setColorIdx(i)}
                                style={[teStyles.colorSwatch, {backgroundColor: c}, i === colorIdx && teStyles.colorSwatchActive]}
                            />
                        ))}
                    </ScrollView>
                )}

                {activePanel === 'font' && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        contentContainerStyle={teStyles.panelRow}
                    >
                        {FONTS.map((f, i) => (
                            <Pressable
                                key={f.id}
                                onPress={() => setFontIdx(i)}
                                style={[teStyles.pill, i === fontIdx && teStyles.pillActive]}
                            >
                                <Text style={[
                                    teStyles.pillText,
                                    f.family ? {fontFamily: f.family} : {},
                                    {fontWeight: f.weight},
                                    i === fontIdx && {color: BG},
                                ]}>
                                    {f.label}
                                </Text>
                            </Pressable>
                        ))}
                    </ScrollView>
                )}

                {activePanel === 'align' && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        contentContainerStyle={teStyles.panelRow}
                    >
                        {(['left', 'center', 'right'] as const).map((a, i) => {
                            const icons = ['text.alignleft', 'text.aligncenter', 'text.alignright'] as const;
                            return (
                                <Pressable
                                    key={a}
                                    onPress={() => setAlign(a)}
                                    style={[teStyles.pill, align === a && teStyles.pillActive]}
                                >
                                    <IconSymbol name={icons[i]} size={16} color={align === a ? BG : '#fff'} />
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                )}

                {/* Primary row */}
                <View style={teStyles.primaryRow}>
                    <Pressable
                        style={[teStyles.toolbarPill, activePanel === 'font' && teStyles.toolbarPillActive]}
                        onPress={() => togglePanel('font')}
                    >
                        <Text style={[
                            teStyles.toolbarPillText,
                            font.family ? {fontFamily: font.family} : {},
                            {fontWeight: font.weight},
                            activePanel === 'font' && {color: BG},
                        ]}>Aa</Text>
                    </Pressable>

                    <Pressable
                        style={[teStyles.toolbarPill, activePanel === 'color' && teStyles.toolbarPillActive]}
                        onPress={() => togglePanel('color')}
                    >
                        <View style={[teStyles.colorDot, {backgroundColor: color}]} />
                    </Pressable>

                    <Pressable
                        style={[teStyles.toolbarPill, italic && teStyles.toolbarPillActive]}
                        onPress={() => setItalic(v => !v)}
                    >
                        <Text style={[teStyles.toolbarPillText, {fontStyle: 'italic'}, italic && {color: BG}]}>I</Text>
                    </Pressable>

                    <Pressable
                        style={[teStyles.toolbarPill, activePanel === 'align' && teStyles.toolbarPillActive]}
                        onPress={() => togglePanel('align')}
                    >
                        <IconSymbol
                            name={alignIcons[alignValues.indexOf(align)]}
                            size={16}
                            color={activePanel === 'align' ? BG : '#fff'}
                        />
                    </Pressable>

                    <Pressable
                        style={[teStyles.toolbarPill, hasBackground && teStyles.toolbarPillActive]}
                        onPress={() => setHasBg(v => !v)}
                    >
                        <Text style={[teStyles.toolbarPillText, hasBackground && {color: BG}]}>A</Text>
                    </Pressable>
                </View>
            </View>
        </View>
    );
}

// ─────────────────────────────────────────────
// SnapshotCanvas
// ─────────────────────────────────────────────
function SnapshotCanvas({snapshot, prevValue, topBarH, onRef, onDragStart, onDragEnd}: {
    snapshot: SnapshotDetail; prevValue: number | null;
    topBarH: number; onRef: (ref: any) => void;
    onDragStart: () => void; onDragEnd: () => void;
}) {
    return (
        <View ref={onRef} style={styles.canvas} collapsable={false}>
            <ExpoImage source={{uri: snapshot.photo_url}} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={200} />
            <View style={styles.watermarkFixed} pointerEvents="none">
                <View style={styles.watermark}>
                    <Text style={styles.watermarkText}>Chips Story</Text>
                </View>
            </View>
        </View>
    );
}

// ─────────────────────────────────────────────
// Main Screen
// ─────────────────────────────────────────────
export default function SnapshotDetailScreen() {
    const {snapshotId, snapshotIds} = useLocalSearchParams<{snapshotId: string; snapshotIds?: string}>();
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

    // Editor state
    const [elements, setElements] = useState<AnyElement[]>([]);
    const [showTextEditor, setShowTextEditor] = useState(false);
    const [editingTextId, setEditingTextId] = useState<string | null>(null);
    const [showStickerModal, setShowStickerModal] = useState(false);
    const [trashVisible, setTrashVisible] = useState(false);
    const [trashActive, setTrashActive] = useState(false);

    const canvasRefs = useRef<(any)[]>([]);
    const barOpacity = useRef(new Animated.Value(1)).current;
    const TOP_BAR_H = insets.top + 72;

    function handleDragStart() {
        setTrashVisible(true);
        Animated.timing(barOpacity, {toValue: 0.1, duration: 200, useNativeDriver: true}).start();
    }
    function handleDragEnd() {
        setTrashVisible(false);
        setTrashActive(false);
        Animated.timing(barOpacity, {toValue: 1, duration: 200, useNativeDriver: true}).start();
    }
    function deleteElement(id: string) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setElements(prev => prev.filter(el => el.id !== id));
        setTrashVisible(false);
        setTrashActive(false);
        Animated.timing(barOpacity, {toValue: 1, duration: 200, useNativeDriver: true}).start();
    }
    function cycleTheme(id: string) {
        Haptics.selectionAsync();
        setElements(prev => prev.map(el =>
            el.id === id && el.type === 'custom'
                ? {...el, themeIndex: (el.themeIndex + 1) % STICKER_THEMES.length}
                : el
        ));
    }

    // Get initial data for text editor when editing
    function getEditingTextData(): TextElementData | undefined {
        if (!editingTextId) return undefined;
        const el = elements.find(e => e.id === editingTextId);
        if (!el || el.type !== 'text') return undefined;
        return {text: el.text, color: el.color, fontIndex: el.fontIndex, align: el.align, hasBackground: el.hasBackground, italic: el.italic};
    }

    function handleTextEditorDone(data: TextElementData) {
        if (editingTextId) {
            // Update existing element
            setElements(prev => prev.map(el =>
                el.id === editingTextId ? {...el, ...data} : el
            ));
            setEditingTextId(null);
        } else {
            // Add new element
            setElements(prev => [...prev, {...data, id: Date.now().toString(), type: 'text'}]);
            setShowTextEditor(false);
        }
    }

    function handleTextEditorCancel() {
        setEditingTextId(null);
        setShowTextEditor(false);
    }

    useEffect(() => {
        async function load() {
            try {
                const {data, error} = await supabase
                    .from('stack_snapshots')
                    .select(`id, total_value, chip_counts, created_at, photo_url, big_blind, notes,
                        event:events(id, name, starting_stack, event_chips(id, value, color))`)
                    .in('id', ids);
                if (error) throw error;
                const ordered = ids.map(id => (data as SnapshotDetail[]).find(s => s.id === id)).filter(Boolean) as SnapshotDetail[];
                setSnapshots(ordered);
                const prevMap: Record<string, number | null> = {};
                await Promise.all(ordered.map(async (snap) => {
                    const {data: prev} = await supabase
                        .from('stack_snapshots').select('total_value')
                        .eq('event_id', snap.event.id).lt('created_at', snap.created_at)
                        .order('created_at', {ascending: false}).limit(1).maybeSingle();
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
            const {status} = await MediaLibrary.requestPermissionsAsync();
            if (status === 'granted') await MediaLibrary.saveToLibraryAsync(uri);
            analytics.track('snapshot_shared');
            if (target.isNative) {
                await ExpoSharing.shareAsync(uri, {mimeType: 'image/png', UTI: 'public.png'});
            } else if (target.isStories) {
                const base64 = await FileSystem.readAsStringAsync(uri, {encoding: 'base64'});
                await Share.shareSingle({social: target.social!, backgroundImage: `data:image/png;base64,${base64}`, appId: FACEBOOK_APP_ID} as any);
            } else {
                await ExpoSharing.shareAsync(uri, {mimeType: 'image/png', UTI: 'public.png'});
            }
        } catch (err: any) {
            if (err?.message !== 'User did not share') Alert.alert('Share failed', err?.message ?? 'Something went wrong.');
        } finally {
            setSharing(false);
        }
    }

    const shareModalAnim = useRef(new Animated.Value(0)).current;
    function openShareModal() { setShowShareModal(true); Animated.spring(shareModalAnim, {toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6}).start(); }
    function closeShareModal() { Animated.timing(shareModalAnim, {toValue: 0, duration: 220, useNativeDriver: true}).start(() => setShowShareModal(false)); }

    if (loading) return <View style={[styles.container, {paddingTop: insets.top}]}><View style={styles.centered}><ActivityIndicator color={ACCENT} /></View></View>;
    if (error || snapshots.length === 0) return <View style={[styles.container, {paddingTop: insets.top}]}><View style={styles.centered}><Text style={styles.errorText}>{error ?? 'Snapshot not found.'}</Text></View></View>;

    const currentSnapshot = snapshots[currentIndex];
    const colorMap = Object.fromEntries((currentSnapshot.event.event_chips ?? []).map(c => [c.id, c.color]));
    const bottomY = insets.bottom + 24;
    const isEditorOpen = showTextEditor || editingTextId !== null || showStickerModal;

    return (
        <GestureHandlerRootView style={styles.container}>

            <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => {
                    if (!isEditorOpen) setShowTextEditor(true);
                }}
            >
                <SnapshotCanvas
                    snapshot={currentSnapshot}
                    prevValue={prevValues[currentSnapshot.id] ?? null}
                    topBarH={TOP_BAR_H}
                    onRef={ref => { canvasRefs.current[currentIndex] = ref; }}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                />
            </Pressable>

            {/* Draggable elements */}
            {elements.map(el => {
                if (el.type === 'text') {
                    const font = FONTS[el.fontIndex];
                    const bgColor = el.color + '33';
                    return (
                        <DraggableElement key={el.id} initialX={W / 2 - 100} initialY={H / 2 - 40}
                            onDragStart={handleDragStart} onDragEnd={handleDragEnd}
                            onTrashActive={setTrashActive} onDelete={() => deleteElement(el.id)}
                            onTap={() => setEditingTextId(el.id)}>
                            <Text style={[
                                {color: el.color, fontSize: 26, textAlign: el.align},
                                font.family ? {fontFamily: font.family} : {},
                                {fontWeight: font.weight},
                                el.italic && {fontStyle: 'italic'},
                                el.hasBackground && {backgroundColor: bgColor, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6},
                            ]}>
                                {el.text}
                            </Text>
                        </DraggableElement>
                    );
                }
                if (el.type === 'giphy') {
                    return (
                        <DraggableElement key={el.id} initialX={W / 2 - 60} initialY={H / 2 - 60}
                            onDragStart={handleDragStart} onDragEnd={handleDragEnd}
                            onTrashActive={setTrashActive} onDelete={() => deleteElement(el.id)}>
                            <GiphyMediaView media={el.media} style={{width: 120, height: 120}} resizeMode="contain" />
                        </DraggableElement>
                    );
                }
                if (el.type === 'custom') {
                    return (
                        <DraggableElement key={el.id} initialX={W / 2 - 70} initialY={H / 2 - 40}
                            onDragStart={handleDragStart} onDragEnd={handleDragEnd}
                            onTrashActive={setTrashActive} onDelete={() => deleteElement(el.id)}
                            onTap={() => cycleTheme(el.id)}>
                            <CustomStickerContent el={el} />
                        </DraggableElement>
                    );
                }
                return null;
            })}

            {/* Close */}
            <Animated.View style={[styles.topLeft, {top: insets.top + 12, opacity: barOpacity}]}>
                <IconBtn name="xmark" onPress={() => router.back()} />
            </Animated.View>

            {/* Editor toolbar */}
            {!isEditorOpen && (
                <Animated.View style={[styles.editorToolbar, {top: insets.top + 12, opacity: barOpacity}]}>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowTextEditor(true)}>
                        <Text style={styles.toolbarAa}>Aa</Text>
                    </Pressable>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowStickerModal(true)}>
                        <Text style={styles.toolbarEmoji}>😄</Text>
                    </Pressable>
                </Animated.View>
            )}

            {/* Trash zone */}
            <TrashZone visible={trashVisible} active={trashActive} />

            {/* Bottom bar */}
            <Animated.View style={[styles.bottomBar, {bottom: bottomY, opacity: barOpacity}]}>
                <View style={[styles.zone, styles.zoneLeft]} />
                <View style={[styles.zone, styles.zoneCenter]}>
                    <IconBtn name="square.and.arrow.up" onPress={openShareModal} accent loading={sharing} />
                </View>
                <View style={[styles.zone, styles.zoneRight]}>
                    {ids.length > 1 && (
                        <>
                            <IconBtn name="chevron.left" onPress={() => setCurrentIndex(i => i - 1)} disabled={currentIndex === 0} />
                            <IconBtn name="chevron.right" onPress={() => setCurrentIndex(i => i + 1)} disabled={currentIndex === ids.length - 1} />
                        </>
                    )}
                </View>
            </Animated.View>

            {/* Text editor — new or editing existing */}
            {(showTextEditor || editingTextId !== null) && (
                <TextEditorOverlay
                    initial={getEditingTextData()}
                    onDone={handleTextEditorDone}
                    onCancel={handleTextEditorCancel}
                />
            )}

            {/* Sticker modal */}
            {showStickerModal && (
                <StickerModal
                    snapshot={currentSnapshot}
                    colorMap={colorMap}
                    onCustomSticker={(type) => {
                        setElements(prev => [...prev, {
                            id: Date.now().toString(),
                            type: 'custom',
                            stickerType: type,
                            themeIndex: 0,
                            snapshot: currentSnapshot,
                            colorMap,
                        }]);
                    }}
                    onGiphySticker={(media) => {
                        setElements(prev => [...prev, {id: Date.now().toString(), type: 'giphy', media}]);
                    }}
                    onClose={() => setShowStickerModal(false)}
                />
            )}

            {/* Share modal */}
            {showShareModal && (
                <Pressable style={styles.modalBackdrop} onPress={closeShareModal}>
                    <Animated.View style={[styles.modalSheet, {paddingBottom: insets.bottom + 24}, {
                        transform: [{translateY: shareModalAnim.interpolate({inputRange: [0, 1], outputRange: [400, 0]})}],
                        opacity: shareModalAnim.interpolate({inputRange: [0, 0.5, 1], outputRange: [0, 1, 1]}),
                    }]}>
                        <View style={styles.modalHandle} />
                        <Text style={styles.modalTitle}>Share to</Text>
                        <View style={styles.shareAppRow}>
                            {SHARE_TARGETS.map(target => (
                                <Pressable key={target.name} style={styles.shareAppBtn} onPress={() => handleShareTo(target)}>
                                    <ExpoImage source={target.logo} style={styles.shareAppLogo} contentFit="contain" cachePolicy="memory" />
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

const teStyles = StyleSheet.create({
    overlay: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.80)',
    },
    cancelBtn: {position: 'absolute', top: 52, left: 20, zIndex: 10, paddingHorizontal: 16, paddingVertical: 8},
    cancelText: {color: '#aaa', fontSize: 16, fontWeight: '500'},
    doneBtn: {position: 'absolute', top: 52, right: 20, zIndex: 10, paddingHorizontal: 16, paddingVertical: 8},
    doneText: {color: '#fff', fontSize: 16, fontWeight: '700'},

    // Input wrapper — centered horizontally, positioned above toolbar
    inputWrapper: {
        position: 'absolute',
        top: 100,
        left: 24,
        right: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    input: {
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        minWidth: 80,
        maxWidth: '100%',
    },

    // Toolbar
    toolbar: {
        position: 'absolute',
        left: 16,
        right: 16,
        gap: 8,
    },
    panelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 10,
    },
    primaryRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
        backgroundColor: '#1a1a1a',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
        justifyContent: 'space-between',
    },
    toolbarPill: {
        flex: 1,
        paddingVertical: 8,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    toolbarPillActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    toolbarPillText: {color: '#fff', fontSize: 14, fontWeight: '700'},
    colorDot: {width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)'},
    colorSwatch: {width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: 'transparent'},
    colorSwatchActive: {borderColor: '#fff'},
    pill: {paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)'},
    pillActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    pillText: {color: '#fff', fontSize: 14},
});


// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────
const styles = StyleSheet.create({
    textEditorToolbar: {
        position: 'absolute',
        left: 16,
        right: 16,
        backgroundColor: 'transparent',
        gap: 8,
    },
    textEditorPrimaryRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
        backgroundColor: '#1a1a1a',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
        justifyContent: 'space-between',
    },
    panelRow: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)'},
    toolbarPill: {
        flex: 1,
        paddingVertical: 8,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    toolbarPillActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    toolbarPillText: {color: '#fff', fontSize: 14, fontWeight: '700'},
    colorDot: {width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)'},
    colorSwatch: {width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: 'transparent'},
    colorSwatchActive: {borderColor: '#fff'},
    fontPill: {paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)'},
    fontPillActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    fontPillText: {color: '#fff', fontSize: 14},
    alignPill: {paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)'},
    alignPillActive: {backgroundColor: ACCENT, borderColor: ACCENT},

    container: {flex: 1, backgroundColor: BG},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    errorText: {color: '#7a837a', fontSize: 14},
    canvas: {position: 'absolute', top: 0, left: 0, width: W, height: H},
    draggable: {position: 'absolute'},
    topLeft: {position: 'absolute', left: 16},
    snapLineV: {position: 'absolute', left: W / 2, top: 0, width: 1, height: H, backgroundColor: ACCENT, opacity: 0.6},
    snapLineH: {position: 'absolute', top: H / 2, left: 0, width: W, height: 1, backgroundColor: ACCENT, opacity: 0.6},

    // Toolbar
    editorToolbar: {position: 'absolute', right: 16, gap: 12, alignItems: 'center'},
    toolbarBtn: {width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(14,16,15,0.65)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center'},
    toolbarAa: {color: '#fff', fontSize: 16, fontWeight: '700'},
    toolbarEmoji: {fontSize: 20},

    // Trash zone
    trashZone: {position: 'absolute', bottom: 0, left: 0, right: 0, height: TRASH_ZONE_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 6},
    trashCircle: {width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(239,68,68,0.2)', borderWidth: 1, borderColor: '#ef4444', alignItems: 'center', justifyContent: 'center'},
    trashCircleActive: {backgroundColor: 'rgba(239,68,68,0.5)'},
    trashIcon: {fontSize: 24},
    trashLabel: {color: '#ef4444', fontSize: 12, fontWeight: '600'},

    // Sticker modal
    stickerModalBackdrop: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end'},
    stickerModalSheet: {backgroundColor: '#171a17', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 12, maxHeight: H * 0.75},
    stickerSearchRow: {flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 12, backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10},
    stickerSearchInput: {flex: 1, fontSize: 15, padding: 0},
    customStickerSection: {marginBottom: 8},
    customStickerSectionTitle: {color: TEXT_DIM, fontSize: 11, fontWeight: '700', letterSpacing: 1, marginHorizontal: 16, marginBottom: 8, textTransform: 'uppercase'},
    customStickerRow: {paddingHorizontal: 16, gap: 10},
    customStickerChip: {alignItems: 'center', gap: 6, width: 72},
    customStickerChipIcon: {fontSize: 28},
    customStickerChipLabel: {color: TEXT_PRIMARY, fontSize: 11, fontWeight: '600', textAlign: 'center'},
    tagRow: {paddingHorizontal: 16, gap: 8, marginBottom: 10},
    tag: {paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
    tagActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    tagText: {color: '#aaa', fontSize: 13, fontWeight: '600'},
    tagTextActive: {color: BG},
    giphyGrid: {height: 300},

    // Text editor
    // Replace old text editor styles with these:
    textEditorOverlay: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.80)',
    },
    textEditorCancelTop: {position: 'absolute', top: 52, left: 20, zIndex: 10, paddingHorizontal: 16, paddingVertical: 8},
    textEditorCancelTopText: {color: '#aaa', fontSize: 16, fontWeight: '500'},
    textEditorDoneTop: {position: 'absolute', top: 52, right: 20, zIndex: 10, paddingHorizontal: 16, paddingVertical: 8},
    textEditorDoneTopText: {color: '#fff', fontSize: 16, fontWeight: '700'},

// Canvas area — text renders here
    textEditorCanvas: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        alignItems: 'center', justifyContent: 'center', padding: 24,
    },
    textEditorCanvasText: {fontSize: 32, fontWeight: '800', textAlign: 'center'},

// Hidden input captures keystrokes invisibly
    textEditorHiddenInput: {
        position: 'absolute',
        top: -1000,
        left: 0,
        right: 0,
        height: 100,
        opacity: 0,
    },

    // Toolbar sits at the bottom above the keyboard
    textEditorSecondaryRow: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 12, paddingVertical: 10, gap: 10,
        borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)',
    },
    fontToggleBtn: {
        paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16,
        backgroundColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)',
    },
    fontToggleBtnText: {color: '#fff', fontSize: 13},
    colorRowContent: {gap: 8, alignItems: 'center'},
    styleBtn: {paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)'},
    styleBtnActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    styleBtnText: {color: '#fff', fontSize: 14, fontWeight: '700'},

    // Bottom bar
    bottomBar: {position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24},
    zone: {width: (W - 48) / 3, alignItems: 'center', flexDirection: 'row'},
    zoneLeft: {justifyContent: 'flex-start'},
    zoneCenter: {justifyContent: 'center', gap: 10},
    zoneRight: {justifyContent: 'flex-end', gap: 8},

    // Icon button
    iconBtnWrapper: {position: 'relative'},
    iconBtnDepth: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 999, backgroundColor: ACCENT_DEPTH},
    iconBtnBase: {width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center'},
    iconBtnGlass: {backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER},
    iconBtnAccent: {backgroundColor: ACCENT},

    // Watermark
    watermarkFixed: {position: 'absolute', right: 16, bottom: 96},
    watermark: {backgroundColor: GLASS, borderRadius: 20, borderWidth: 1, borderColor: GLASS_BORDER, paddingHorizontal: 10, paddingVertical: 5},
    watermarkText: {color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 0.5},

    // Canvas cards
    titleCard: {backgroundColor: GLASS, borderRadius: 14, borderWidth: 1, borderColor: GLASS_BORDER, paddingHorizontal: 16, paddingVertical: 10, maxWidth: 220, alignItems: 'center', gap: 3},
    titleName: {color: TEXT_PRIMARY, fontSize: 15, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3},
    titleMeta: {color: TEXT_DIM, fontSize: 11, textAlign: 'center'},
    stackCard: {backgroundColor: GLASS, borderRadius: 14, borderWidth: 1, borderColor: GLASS_BORDER, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', gap: 1, minWidth: 160},
    stackLabel: {color: TEXT_DIM, fontSize: 9, fontWeight: '700', letterSpacing: 1.2},
    stackValue: {color: TEXT_PRIMARY, fontSize: 32, fontWeight: '800', letterSpacing: -1.5},
    stackBB: {color: TEXT_DIM, fontSize: 17, fontWeight: '700', letterSpacing: -0.5},
    stackValueRow: {flexDirection: 'row', alignItems: 'baseline', gap: 6},
    stackSlash: {color: TEXT_DIM, fontSize: 24, fontWeight: '200', opacity: 0.4},
    deltaRow: {flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2},
    deltaText: {fontSize: 15, fontWeight: '700'},
    roiText: {fontSize: 12, fontWeight: '600', opacity: 0.85},
    notesCard: {backgroundColor: 'rgba(14,16,15,0.82)', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 18, paddingVertical: 14, maxWidth: 280},
    notesText: {color: '#ffffff', fontSize: 15, fontWeight: '500', lineHeight: 22},
    chipsCard: {backgroundColor: GLASS, borderRadius: 14, borderWidth: 1, borderColor: GLASS_BORDER, padding: 12, gap: 8, minWidth: 280},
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

    // Modals
    modalBackdrop: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end'},
    modalSheet: {backgroundColor: '#171a17', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 12},
    modalHandle: {width: 36, height: 4, borderRadius: 2, backgroundColor: '#2a2e2a', alignSelf: 'center', marginBottom: 20},
    modalTitle: {color: TEXT_PRIMARY, fontSize: 16, fontWeight: '700', marginBottom: 20},
    shareAppRow: {flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 8},
    shareAppBtn: {alignItems: 'center', gap: 8, flex: 1},
    shareAppLogo: {width: 56, height: 56, borderRadius: 28, overflow: 'hidden'},
    shareAppName: {color: TEXT_DIM, fontSize: 11, fontWeight: '500', textAlign: 'center'},
    modalOptions: {gap: 10},
    modalOption: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: GLASS, borderRadius: 14, borderWidth: 1, borderColor: GLASS_BORDER, paddingHorizontal: 16, paddingVertical: 14},
    modalOptionActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    modalOptionText: {color: TEXT_PRIMARY, fontSize: 15, fontWeight: '600'},
    modalOptionTextActive: {color: BG},
});
