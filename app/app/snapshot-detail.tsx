import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
    ActivityIndicator,
    Alert,
    Animated,
    Dimensions,
    Keyboard,
    KeyboardEvent,
    PanResponder, Platform,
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
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import Share from 'react-native-share';
import * as MediaLibrary from 'expo-media-library';
import * as ExpoSharing from 'expo-sharing';
import {analytics} from '@/services/mixpanel';
import {FFmpegKit, ReturnCode} from 'ffmpeg-kit-react-native';
import {
    GiphyContent,
    GiphyContentType,
    GiphyGridView,
    GiphyMedia,
    GiphySDK,
    GiphyThemePreset,
} from '@giphy/react-native-sdk';
import Svg, {Path, Circle, Line, Text as SvgText, Defs, LinearGradient, Stop, G} from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';

GiphySDK.configure({apiKey: process.env.EXPO_PUBLIC_GIPHY_API_KEY!});

const {width: W, height: H} = Dimensions.get('window');

const ACCENT = '#D4E815';
const ACCENT_DEPTH = '#8aac00';
const BG = '#0e100f';
const TEXT_PRIMARY = '#f0f2f0';
const TEXT_DIM = '#ffffffaa';
const GLASS = 'rgba(14,16,15,0.55)';
const GLASS_BORDER = 'rgba(255,255,255,0.10)';
const DEPTH_OFFSET = 4;
const FACEBOOK_APP_ID = '934211069229145';
const TRASH_ZONE_HEIGHT = 100;

const VIDEO_FPS = 7;
const VIDEO_DURATION_MS = 6000;
const VIDEO_FRAME_COUNT = Math.round((VIDEO_DURATION_MS / 1000) * VIDEO_FPS);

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

const STICKER_THEMES = [
    {id: 'glass', bg: GLASS, border: GLASS_BORDER, text: TEXT_PRIMARY, label: 'Glass'},
    {id: 'lime', bg: 'rgba(212,232,21,0.15)', border: ACCENT, text: ACCENT, label: 'Lime'},
    {id: 'white', bg: '#ffffff', border: 'transparent', text: '#0e100f', label: 'White'},
    {id: 'outline', bg: 'transparent', border: TEXT_PRIMARY, text: TEXT_PRIMARY, label: 'Outline'},
];

const TEXT_COLORS = [
    '#FFFFFF', '#000000', '#D4E815', '#3B8DD4',
    '#4CAF50', '#FFB300', '#FF6B00', '#EF4444',
    '#E91E8C', '#9C27B0',
];

const POKER_TAGS = ['poker', 'casino', 'cards', 'chips', 'win', 'gg'];

const POKER_EMOJIS = [
    '♠️', '♥️', '♦️', '♣️',
    '🃏', '🎰', '🪙', '💰',
    '💵', '💸', '🤑', '💎',
    '🏆', '🥇', '🔥', '🚀',
    '😂', '😭', '😤', '🤬',
    '😎', '🤯', '🫠', '🙏',
    '👑', '💪', '👎', '💀',
    '🐢', '🧊', '😬', '🤔',
    '👀', '🍀', '📈', '📉',
];

const TAG_QUERIES: Record<string, string> = {
    chips: 'poker chips',
};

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
    players_remaining: number | null;
    total_players: number | null;
    notes: string | null;
    event: {
        id: string;
        name: string;
        starting_stack: number | null;
        starting_players: number | null;
        event_chips: { id: string; value: number; color: string | null }[];
    };
}

interface MiniSnapshot {
    total_value: number;
    created_at: string;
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
    localUri: string;
}

type CustomStickerType = 'event' | 'location' | 'bigblind' | 'chips' | 'notes' | 'stack' | 'datetime' | 'statsstrip' | 'stackgraph';

interface CustomStickerElement {
    id: string;
    type: 'custom';
    stickerType: CustomStickerType;
    themeIndex: number;
    snapshot: SnapshotDetail;
    colorMap: Record<string, string | null>;
    statsItems?: StatsItem[];
    topItems?: TopItem[];
    prevValue?: number | null;
    allSnapshots?: MiniSnapshot[];
    snapshotLimit?: 3 | 5 | 10 | null;
}

interface ElementPosition {
    defaultX?: number;
    defaultY?: number;
    centerHorizontally?: boolean;
    savedX?: number;
    savedY?: number;
    savedScale?: number;
    savedRotation?: number;
}

type AnyElement = (TextElement | GiphyStickerElement | CustomStickerElement) & ElementPosition;
type TextElementData = Omit<TextElement, 'id' | 'type'>;

type TopItem = 'eventname' | 'datetime';
type StatsItem = 'stack' | 'bigblind' | 'players' | 'avgstack';

// ─────────────────────────────────────────────
// Persistence helpers
// ─────────────────────────────────────────────
interface PersistedElement {
    id: string;
    type: 'text' | 'giphy' | 'custom';
    savedX: number;
    savedY: number;
    savedScale: number;
    savedRotation: number;
    centerHorizontally?: boolean;
    text?: string;
    color?: string;
    fontIndex?: number;
    align?: 'left' | 'center' | 'right';
    hasBackground?: boolean;
    italic?: boolean;
    localUri?: string;
    stickerType?: CustomStickerType;
    themeIndex?: number;
    statsItems?: StatsItem[];
    topItems?: TopItem[];
    snapshotLimit?: 3 | 5 | 10 | null;
}

function storageKey(eventId: string) {
    return `chips_story_layout_v1_${eventId}`;
}

function serialiseElements(
    elements: AnyElement[],
    positions: Record<string, { x: number; y: number; scale: number; rotation: number }>,
): PersistedElement[] {
    return elements.map(el => {
        const pos = positions[el.id];
        const base: PersistedElement = {
            id: el.id,
            type: el.type,
            savedX: pos?.x ?? el.savedX ?? el.defaultX ?? 0,
            savedY: pos?.y ?? el.savedY ?? el.defaultY ?? 0,
            savedScale: pos?.scale ?? el.savedScale ?? 1,
            savedRotation: pos?.rotation ?? el.savedRotation ?? 0,
            centerHorizontally: el.centerHorizontally,
        };
        if (el.type === 'text') {
            const t = el as TextElement;
            base.text = t.text;
            base.color = t.color;
            base.fontIndex = t.fontIndex;
            base.align = t.align;
            base.hasBackground = t.hasBackground;
            base.italic = t.italic;
        } else if (el.type === 'giphy') {
            const g = el as GiphyStickerElement;
            base.localUri = g.localUri;
        } else if (el.type === 'custom') {
            const c = el as CustomStickerElement;
            base.stickerType = c.stickerType;
            base.themeIndex = c.themeIndex;
            base.statsItems = c.statsItems;
            base.topItems = c.topItems;
            base.snapshotLimit = c.snapshotLimit ?? null;
        }
        return base;
    });
}

function deserialiseElements(
    persisted: PersistedElement[],
    snapshot: SnapshotDetail,
    colorMap: Record<string, string | null>,
    prevValue: number | null,
    allSnapshots: MiniSnapshot[],
): AnyElement[] {
    return persisted.map(p => {
        const pos: ElementPosition = {
            savedX: p.savedX,
            savedY: p.savedY,
            savedScale: p.savedScale ?? 1,
            savedRotation: p.savedRotation ?? 0,
            centerHorizontally: p.centerHorizontally,
            defaultX: p.savedX,
            defaultY: p.savedY,
        };
        if (p.type === 'text') {
            return {
                ...pos,
                id: p.id,
                type: 'text',
                text: p.text ?? '',
                color: p.color ?? '#FFFFFF',
                fontIndex: p.fontIndex ?? 0,
                align: p.align ?? 'center',
                hasBackground: p.hasBackground ?? false,
                italic: p.italic ?? false,
            } as AnyElement;
        }
        if (p.type === 'giphy') {
            return {
                ...pos,
                id: p.id,
                type: 'giphy',
                media: {} as GiphyMedia,
                localUri: p.localUri ?? '',
            } as AnyElement;
        }
        const limit = p.snapshotLimit ?? null;
        const base = allSnapshots.filter(s => s.created_at <= snapshot.created_at);
        const filteredSnaps = limit ? base.slice(-limit) : base;
        return {
            ...pos,
            id: p.id,
            type: 'custom',
            stickerType: p.stickerType ?? 'stack',
            themeIndex: p.themeIndex ?? 0,
            snapshot,
            colorMap,
            statsItems: p.statsItems,
            topItems: p.topItems,
            prevValue,
            snapshotLimit: limit,
            allSnapshots: p.stickerType === 'stackgraph' ? filteredSnaps : undefined,
        } as AnyElement;
    });
}

const ALL_STATS_ITEMS: { type: StatsItem; icon: string; label: string }[] = [
    {type: 'stack', icon: '💰', label: 'Stack'},
    {type: 'bigblind', icon: '🎯', label: 'Big Blind'},
    {type: 'players', icon: '👥', label: 'Players Left'},
    {type: 'avgstack', icon: '📊', label: 'Avg Stack'},
];

const ALL_TOP_ITEMS: { type: TopItem; icon: string; label: string }[] = [
    {type: 'eventname', icon: '🏆', label: 'Event Name'},
    {type: 'datetime', icon: '🕐', label: 'Date & Time'},
];

const SHARE_TARGETS = [
    {
        name: 'Instagram Stories',
        logo: require('@/assets/images/instagram-stories.png'),
        social: Share.Social.INSTAGRAM_STORIES,
        isStories: true,
        isNative: false,
        androidOnly: false,
    },
    {
        name: 'WhatsApp',
        logo: require('@/assets/images/whatsapp.jpg'),
        social: Share.Social.WHATSAPP,
        isStories: false,
        isNative: false,
        androidOnly: false,
    },
    {
        name: 'Telegram',
        logo: require('@/assets/images/telegram.jpg'),
        social: Share.Social.TELEGRAM,
        isStories: false,
        isNative: false,
        androidOnly: false,
    },
    {
        name: 'Discord',
        logo: require('@/assets/images/discord.png'),
        social: null,
        isStories: false,
        isNative: true,
        androidOnly: false,
    },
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

function formatShortDate(iso: string) {
    return new Date(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}

function hasAnimatedContent(elements: AnyElement[]): boolean {
    return elements.some(el => el.type === 'giphy');
}

async function captureCanvasAsVideo(compositeRef: any): Promise<string> {
    const frameDir = `${FileSystem.cacheDirectory}cs_frames/`;
    const dirInfo = await FileSystem.getInfoAsync(frameDir);
    if (dirInfo.exists) await FileSystem.deleteAsync(frameDir, {idempotent: true});
    await FileSystem.makeDirectoryAsync(frameDir, {intermediates: true});

    const interval = VIDEO_DURATION_MS / VIDEO_FRAME_COUNT;
    for (let i = 0; i < VIDEO_FRAME_COUNT; i++) {
        await new Promise<void>(r => setTimeout(r, interval));
        const uri = await captureRef(compositeRef, {format: 'jpg', quality: 0.92});
        const padded = String(i).padStart(4, '0');
        await FileSystem.copyAsync({from: uri, to: `${frameDir}frame${padded}.jpg`});
    }

    const outputPath = `${FileSystem.cacheDirectory}cs_story.mp4`;
    const outInfo = await FileSystem.getInfoAsync(outputPath);
    if (outInfo.exists) await FileSystem.deleteAsync(outputPath, {idempotent: true});

    const ffmpegCmd = [
        `-framerate ${VIDEO_FPS}`,
        `-i ${frameDir}frame%04d.jpg`,
        `-vf "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"`,
        `-c:v mpeg4`,
        `-r 15`,
        `-q:v 5`,
        `-movflags +faststart`,
        `-y ${outputPath}`,
    ].join(' ');

    const session = await FFmpegKit.execute(ffmpegCmd);
    const returnCode = await session.getReturnCode();
    if (!ReturnCode.isSuccess(returnCode)) {
        const logs = await session.getAllLogsAsString();
        throw new Error(`FFmpeg failed: ${logs}`);
    }

    await FileSystem.deleteAsync(frameDir, {idempotent: true});
    return outputPath;
}

// ─────────────────────────────────────────────
// Custom sticker definitions
// ─────────────────────────────────────────────
const CUSTOM_STICKERS: { type: CustomStickerType; label: string; icon: string }[] = [
    {type: 'event', label: 'Event', icon: '🏆'},
    {type: 'statsstrip', label: 'Stats Strip', icon: '📊'},
    {type: 'stack', label: 'Stack', icon: '💰'},
    {type: 'bigblind', label: 'Big Blind', icon: '🎯'},
    {type: 'chips', label: 'Chip Breakdown', icon: '🪙'},
    {type: 'notes', label: 'Notes', icon: '📝'},
    {type: 'datetime', label: 'Date & Time', icon: '🕐'},
    {type: 'stackgraph', label: 'Stack Graph', icon: '📈'},
];

// ─────────────────────────────────────────────
// MiniStackGraph
// ─────────────────────────────────────────────
const GRAPH_W = 220;
const GRAPH_H = 130;
const GRAPH_PAD = {top: 16, right: 12, bottom: 28, left: 40};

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

function MiniStackGraph({
                            snapshots,
                            startingStack,
                            themeIndex,
                        }: {
    snapshots: MiniSnapshot[];
    startingStack: number | null;
    themeIndex: number;
}) {
    const theme = STICKER_THEMES[themeIndex % STICKER_THEMES.length];
    const pad = GRAPH_PAD;
    const plotW = GRAPH_W - pad.left - pad.right;
    const plotH = GRAPH_H - pad.top - pad.bottom;

    const snapshotValues = snapshots.map(s => s.total_value);
    const allValues = startingStack != null ? [startingStack, ...snapshotValues] : snapshotValues;
    if (allValues.length === 0) return null;

    const rawMin = Math.min(...allValues);
    const rawMax = Math.max(...allValues);
    const rangePad = (rawMax - rawMin) * 0.15 || rawMax * 0.1 || 1;
    const minVal = Math.max(0, rawMin - rangePad);
    const maxVal = rawMax + rangePad;
    const range = maxVal - minVal || 1;

    const totalPoints = startingStack != null ? snapshots.length + 1 : snapshots.length;
    const toX = (i: number) =>
        pad.left + (totalPoints <= 1 ? plotW / 2 : (i / (totalPoints - 1)) * plotW);
    const toY = (v: number) =>
        pad.top + plotH - ((v - minVal) / range) * plotH;

    const points: { x: number; y: number; value: number; created_at?: string }[] = [];
    if (startingStack != null) {
        points.push({x: toX(0), y: toY(startingStack), value: startingStack});
    }
    snapshots.forEach((s, i) => {
        const idx = startingStack != null ? i + 1 : i;
        points.push({x: toX(idx), y: toY(s.total_value), value: s.total_value, created_at: s.created_at});
    });

    if (points.length === 0) return null;

    const linePath = smoothPath(points);
    const firstPt = points[0];
    const lastPt = points[points.length - 1];
    const areaPath = `${linePath} L ${lastPt.x} ${pad.top + plotH} L ${firstPt.x} ${pad.top + plotH} Z`;

    const lineColor = theme.id === 'white' ? '#0e100f' : ACCENT;
    const gridColor = theme.id === 'white' ? '#e5e5e5' : 'rgba(255,255,255,0.08)';
    const bgFill = theme.id === 'white' ? '#fff' : BG;
    const yTicks = [rawMin, rawMax].map(v => Math.round(v));

    const snapshotPoints = startingStack != null ? points.slice(1) : points;
    const lastSnapIdx = snapshotPoints.length - 1;
    const peakIdx = snapshotValues.indexOf(Math.max(...snapshotValues));
    const troughIdx = snapshotValues.indexOf(Math.min(...snapshotValues));
    const peakPt = snapshotPoints[peakIdx];
    const troughPt = snapshotPoints[troughIdx];
    const isPeakLast = peakIdx === lastSnapIdx;
    const isTroughLast = troughIdx === lastSnapIdx;
    const isSamePt = peakIdx === troughIdx;

    const firstSnapPt = startingStack != null ? points[1] : points[0];
    const lastSnapPt = points[points.length - 1];
    const firstSnapDate = firstSnapPt?.created_at ? formatShortDate(firstSnapPt.created_at) : null;
    const lastSnapDate = lastSnapPt?.created_at ? formatShortDate(lastSnapPt.created_at) : null;
    const showSameDate = firstSnapDate === lastSnapDate;

    return (
        <View style={{
            backgroundColor: theme.bg,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: theme.border,
            overflow: 'hidden',
        }}>
            <Svg width={GRAPH_W} height={GRAPH_H}>
                <Defs>
                    <LinearGradient id="miniAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor={lineColor} stopOpacity="0.25"/>
                        <Stop offset="100%" stopColor={lineColor} stopOpacity="0.01"/>
                    </LinearGradient>
                </Defs>

                {yTicks.map((tick, i) => {
                    const y = toY(tick);
                    if (y < pad.top || y > pad.top + plotH) return null;
                    return (
                        <G key={i}>
                            <Line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke={gridColor} strokeWidth={1}/>
                            <SvgText x={pad.left - 4} y={y + 3} fill={theme.text} fontSize={8} textAnchor="end" opacity={0.6}>
                                {abbreviate(tick)}
                            </SvgText>
                        </G>
                    );
                })}

                <Path d={areaPath} fill="url(#miniAreaGrad)"/>
                <Path d={linePath} fill="none" stroke={lineColor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/>

                {snapshotPoints.slice(0, -1).map((pt, i) => {
                    if (i === peakIdx || i === troughIdx) return null;
                    return <Circle key={`mid-${i}`} cx={pt.x} cy={pt.y} r={2.5} fill={bgFill} stroke={lineColor} strokeWidth={1.5}/>;
                })}

                {!isSamePt && !isTroughLast && (
                    <G>
                        <Circle cx={troughPt.x} cy={troughPt.y} r={4.5} fill={bgFill} stroke="#EF4444" strokeWidth={1.5}/>
                        <SvgText x={troughPt.x} y={troughPt.y + 13} fill="#EF4444" fontSize={7} textAnchor="middle">
                            {abbreviate(troughPt.value)}
                        </SvgText>
                    </G>
                )}

                {!isPeakLast && (
                    <G>
                        <Circle cx={peakPt.x} cy={peakPt.y} r={4.5} fill={bgFill} stroke={lineColor} strokeWidth={1.5}/>
                        <SvgText x={peakPt.x} y={peakPt.y - 8} fill={lineColor} fontSize={7} textAnchor="middle" fontWeight="700">
                            ▲ {abbreviate(peakPt.value)}
                        </SvgText>
                    </G>
                )}

                <Circle cx={lastPt.x} cy={lastPt.y} r={6} fill={lineColor} opacity={0.15}/>
                <Circle cx={lastPt.x} cy={lastPt.y} r={3.5} fill={bgFill} stroke={lineColor} strokeWidth={1.5}/>
                <Circle cx={lastPt.x} cy={lastPt.y} r={1.5} fill={lineColor}/>

                <SvgText x={lastPt.x - 6} y={lastPt.y - 9} fill={lineColor} fontSize={8} textAnchor="end" fontWeight="700">
                    {abbreviate(lastPt.value)}
                </SvgText>

                <Circle cx={firstPt.x} cy={firstPt.y} r={3} fill={bgFill} stroke={theme.text} strokeWidth={1.5} opacity={0.5}/>

                {firstSnapDate && (
                    <SvgText x={pad.left} y={GRAPH_H - 4} fill={theme.text} fontSize={7} textAnchor="start" opacity={0.5}>
                        {firstSnapDate}
                    </SvgText>
                )}
                {lastSnapDate && !showSameDate && firstSnapPt !== lastSnapPt && (
                    <SvgText x={pad.left + plotW} y={GRAPH_H - 4} fill={theme.text} fontSize={7} textAnchor="end" opacity={0.5}>
                        {lastSnapDate}
                    </SvgText>
                )}
            </Svg>
        </View>
    );
}

// ─────────────────────────────────────────────
// StackGraph Filter Bar
// ─────────────────────────────────────────────
const GRAPH_FILTER_OPTIONS: { label: string; value: 3 | 5 | 10 | null }[] = [
    {label: 'Last 3', value: 3},
    {label: 'Last 5', value: 5},
    {label: 'Last 10', value: 10},
    {label: 'All', value: null},
];

function StackGraphFilterBar({
                                 value,
                                 onChange,
                             }: {
    value: 3 | 5 | 10 | null;
    onChange: (v: 3 | 5 | 10 | null) => void;
}) {
    return (
        <View style={filterBarStyles.row}>
            {GRAPH_FILTER_OPTIONS.map(opt => {
                const active = opt.value === value;
                return (
                    <Pressable
                        key={String(opt.value)}
                        onPress={() => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            onChange(opt.value);
                        }}
                        style={[filterBarStyles.pill, active && filterBarStyles.pillActive]}
                    >
                        <Text style={[filterBarStyles.pillText, active && filterBarStyles.pillTextActive]}>
                            {opt.label}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const filterBarStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        gap: 6,
        justifyContent: 'center',
        paddingHorizontal: 20,
    },
    pill: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 20,
        backgroundColor: GLASS,
        borderWidth: 1,
        borderColor: GLASS_BORDER,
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

const modalFilterStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        gap: 8,
        paddingHorizontal: 16,
        marginBottom: 16,
    },
    pill: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 8,
        borderRadius: 20,
        backgroundColor: '#ffffff14',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
    },
    pillActive: {
        backgroundColor: ACCENT,
        borderColor: ACCENT,
    },
    pillText: {
        color: TEXT_DIM,
        fontSize: 13,
        fontWeight: '600',
    },
    pillTextActive: {
        color: BG,
        fontWeight: '800',
    },
});

// ─────────────────────────────────────────────
// CustomStickerContent
// ─────────────────────────────────────────────
function CustomStickerContent({el}: { el: CustomStickerElement }) {
    const theme = STICKER_THEMES[el.themeIndex % STICKER_THEMES.length];
    const s = el.snapshot;
    const chipCounts = Array.isArray(s.chip_counts) ? s.chip_counts : [];
    const activeChips = chipCounts.filter(c => c.count > 0).sort((a, b) => b.value - a.value);

    const labelStyle = {
        color: theme.text, fontSize: 9, fontWeight: '700' as const,
        letterSpacing: 1.2, opacity: 0.7, marginBottom: 4,
    };
    const valueStyle = {color: theme.text, fontSize: 16, fontWeight: '800' as const};

    if (el.stickerType === 'statsstrip') {
        const items = el.statsItems ?? ['stack', 'bigblind'];
        const showStack = items.includes('stack');
        const showBB = items.includes('bigblind') && s.big_blind != null;
        const bbs = s.big_blind != null ? Math.round(s.total_value / s.big_blind) : null;
        const pct = el.prevValue != null && el.prevValue > 0
            ? ((s.total_value - el.prevValue) / el.prevValue) * 100
            : null;
        const diff = el.prevValue != null ? s.total_value - el.prevValue : null;
        const isUp = diff != null && diff >= 0;

        const avgStack =
            s.players_remaining != null &&
            s.total_players != null &&
            s.event.starting_stack != null
                ? Math.round((s.total_players * s.event.starting_stack) / s.players_remaining)
                : null;

        const hasAbove = showStack || (showBB && !showStack);

        return (
            <View style={{
                backgroundColor: theme.bg,
                borderWidth: 1,
                borderColor: theme.border,
                borderRadius: 20,
                paddingHorizontal: 20,
                paddingVertical: 14,
                minWidth: 200,
                alignItems: 'center',
            }}>
                {showStack && (
                    <>
                        <View style={{flexDirection: 'row', alignItems: 'baseline', gap: 8}}>
                            <Text style={{color: theme.text, fontSize: 28, fontWeight: '900', letterSpacing: -0.5}}>
                                {s.total_value.toLocaleString()}
                            </Text>
                            {showBB && bbs != null && (
                                <Text style={{color: theme.text, fontSize: 14, fontWeight: '600', opacity: 0.6}}>
                                    / {bbs} BBs
                                </Text>
                            )}
                        </View>
                        {diff != null && pct != null && (
                            <View style={{flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4}}>
                                <Text style={{color: isUp ? '#D4E815' : '#EF4444', fontSize: 12, fontWeight: '700'}}>
                                    {isUp ? '▲' : '▼'} {Math.abs(diff).toLocaleString()}
                                </Text>
                                <Text style={{color: isUp ? '#D4E815' : '#EF4444', fontSize: 12, fontWeight: '700', opacity: 0.8}}>
                                    {isUp ? '+' : ''}{pct.toFixed(0)}%
                                </Text>
                            </View>
                        )}
                    </>
                )}

                {showBB && !showStack && bbs != null && (
                    <Text style={{color: theme.text, fontSize: 20, fontWeight: '800'}}>
                        {bbs} BBs
                    </Text>
                )}

                {items.includes('players') && s.players_remaining != null && (
                    <View style={{
                        marginTop: hasAbove ? 10 : 0,
                        paddingTop: hasAbove ? 10 : 0,
                        borderTopWidth: hasAbove ? 1 : 0,
                        borderTopColor: 'rgba(255,255,255,0.1)',
                        alignItems: 'center',
                    }}>
                        <Text style={{color: theme.text, fontSize: 14, fontWeight: '700'}}>
                            {s.players_remaining}
                            {s.total_players != null ? ` / ${s.total_players}` : ''} players left
                        </Text>
                    </View>
                )}

                {items.includes('avgstack') && avgStack != null && (
                    <View style={{
                        flexDirection: 'row', alignItems: 'center', gap: 6,
                        marginTop: (hasAbove || (items.includes('players') && s.players_remaining != null)) ? 6 : 0,
                        paddingTop: (!items.includes('players') && hasAbove) ? 10 : 0,
                        borderTopWidth: (!items.includes('players') && hasAbove) ? 1 : 0,
                        borderTopColor: 'rgba(255,255,255,0.1)',
                    }}>
                        <Text style={{color: theme.text, fontSize: 13, opacity: 0.7}}>Avg stack:</Text>
                        <Text style={{color: theme.text, fontSize: 13, fontWeight: '800'}}>
                            {avgStack.toLocaleString()}
                        </Text>
                    </View>
                )}
            </View>
        );
    }

    if (el.stickerType === 'stackgraph') {
        return (
            <MiniStackGraph
                snapshots={el.allSnapshots ?? [{total_value: s.total_value, created_at: s.created_at}]}
                startingStack={s.event.starting_stack}
                themeIndex={el.themeIndex}
            />
        );
    }

    if (el.stickerType === 'notes' && !s.notes) return null;

    const containerStyle = {
        backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border,
        borderRadius: 14, padding: 12, minWidth: 140, maxWidth: 240,
        alignItems: el.stickerType === 'notes' ? 'center' as const : 'flex-start' as const,
    };

    return (
        <View style={containerStyle}>
            {el.stickerType === 'event' && (() => {
                const topItems = el.topItems ?? ['eventname', 'datetime'];
                const showName = topItems.includes('eventname');
                const showDT = topItems.includes('datetime');
                if (!showName && !showDT) return null;
                return (
                    <>
                        {showName && <Text style={valueStyle} numberOfLines={2}>{s.event.name}</Text>}
                        {showDT && (
                            <Text style={{color: theme.text, fontSize: 11, fontWeight: '500', opacity: 0.6, marginTop: showName ? 4 : 0}}>
                                {formatDate(s.created_at)} · {formatTime(s.created_at)}
                            </Text>
                        )}
                    </>
                );
            })()}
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
                                {color && <View style={{width: 8, height: 8, borderRadius: 4, backgroundColor: color}}/>}
                                <Text style={{color: theme.text, fontSize: 12, fontWeight: '600'}}>{chip.value.toLocaleString()}</Text>
                                <Text style={{color: theme.text, fontSize: 12, opacity: 0.6}}>×{chip.count}</Text>
                            </View>
                        );
                    })}
                </>
            )}
            {el.stickerType === 'notes' && s.notes && (
                <Text style={{color: theme.text, fontSize: 13, fontWeight: '500', lineHeight: 18, textAlign: 'center'}} numberOfLines={3}>
                    {s.notes}
                </Text>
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
// TrashZone
// ─────────────────────────────────────────────
function TrashZone({visible, active}: { visible: boolean; active: boolean }) {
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
            {accent && <Animated.View pointerEvents="none" style={[styles.iconBtnDepth, {transform: [{translateY: depthTranslateY}], opacity: depthOpacity}]}/>}
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable style={[styles.iconBtnBase, accent ? styles.iconBtnAccent : styles.iconBtnGlass]}
                           onPress={onPress} onPressIn={handlePressIn} onPressOut={handlePressOut} disabled={disabled}>
                    {loading
                        ? <ActivityIndicator size="small" color={accent ? BG : TEXT_PRIMARY}/>
                        : <IconSymbol name={name} size={18} color={accent ? BG : TEXT_PRIMARY}/>
                    }
                </Pressable>
            </Animated.View>
        </View>
    );
}

// ─────────────────────────────────────────────
// DraggableElement
// ─────────────────────────────────────────────
const SNAP_THRESHOLD = 8;

function DraggableElement({
                              children, initialX, initialY, centerHorizontally = false,
                              initialScale = 1, initialRotation = 0,
                              onDragStart, onDragEnd, onTrashActive, onDelete, onTap,
                              onPositionChange,
                          }: {
    children: React.ReactNode;
    initialX: number;
    initialY: number;
    centerHorizontally?: boolean;
    initialScale?: number;
    initialRotation?: number;
    onDragStart?: () => void;
    onDragEnd?: () => void;
    onTrashActive?: (active: boolean) => void;
    onDelete?: () => void;
    onTap?: () => void;
    onPositionChange?: (x: number, y: number, scale: number, rotation: number) => void;
}) {
    const centred = useRef(false);
    const offset = useRef({x: initialX, y: initialY});
    const pan = useRef(new Animated.ValueXY({x: initialX, y: initialY})).current;
    const dragScale = useRef(new Animated.Value(1)).current;
    const pinchScale = useRef(new Animated.Value(initialScale)).current;
    const rotation = useRef(new Animated.Value(initialRotation)).current;
    const currentScale = useRef(initialScale);
    const currentRotation = useRef(initialRotation);
    const rotationAtGestureStart = useRef(initialRotation);
    const elementSize = useRef({w: 0, h: 0});
    const inTrash = useRef(false);
    const pressStart = useRef(0);
    const hasMoved = useRef(false);
    const initialDistance = useRef<number | null>(null);
    const initialAngle = useRef<number | null>(null);
    const scaleAtGestureStart = useRef(initialScale);
    const [snapH, setSnapH] = useState(false);
    const [snapV, setSnapV] = useState(false);
    const snapHTriggered = useRef(false);
    const snapVTriggered = useRef(false);
    const [snapRot, setSnapRot] = useState(false);
    const snapRotTriggered = useRef(false);

    function onLayout(e: any) {
        const {width, height} = e.nativeEvent.layout;
        elementSize.current = {w: width, h: height};
        if (centerHorizontally && !centred.current) {
            const cx = (W - width) / 2;
            pan.setValue({x: cx, y: initialY});
            offset.current = {x: cx, y: initialY};
            centred.current = true;
            onPositionChange?.(cx, initialY, currentScale.current, currentRotation.current);
        }
    }

    function isInTrashZone(y: number) {
        return y + elementSize.current.h > H - TRASH_ZONE_HEIGHT;
    }

    function getDistance(touches: any[]) {
        const [a, b] = touches;
        return Math.sqrt(Math.pow(a.pageX - b.pageX, 2) + Math.pow(a.pageY - b.pageY, 2));
    }

    function getAngle(touches: any[]) {
        const [a, b] = touches;
        return Math.atan2(b.pageY - a.pageY, b.pageX - a.pageX) * (180 / Math.PI);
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
                hasMoved.current = true;
                const dist = getDistance(touches);
                const angle = getAngle(touches);
                if (initialDistance.current === null) {
                    initialDistance.current = dist;
                    initialAngle.current = angle;
                    scaleAtGestureStart.current = currentScale.current;
                    rotationAtGestureStart.current = currentRotation.current;
                }
                const nextScale = Math.min(Math.max(scaleAtGestureStart.current * (dist / initialDistance.current), 0.3), 4);
                currentScale.current = nextScale;
                pinchScale.setValue(nextScale);
                const nextRotation = rotationAtGestureStart.current + (angle - initialAngle.current!);
                currentRotation.current = nextRotation;
                rotation.setValue(nextRotation);

                const ROT_SNAP_THRESHOLD = 6;
                const normalised = ((nextRotation % 360) + 360) % 360;
                const isSnapR = [0, 90, 180, 270].some(deg => {
                    const delta = Math.abs(normalised - deg);
                    return delta < ROT_SNAP_THRESHOLD || delta > 360 - ROT_SNAP_THRESHOLD;
                });
                if (isSnapR !== snapRotTriggered.current) {
                    snapRotTriggered.current = isSnapR;
                    setSnapRot(isSnapR);
                    if (isSnapR) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
                }
                return;
            }
            initialDistance.current = null;
            initialAngle.current = null;
            if (Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4) hasMoved.current = true;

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
            const finalY = offset.current.y + g.dy;

            if (isInTrashZone(finalY)) {
                onDelete?.();
                onTrashActive?.(false);
                inTrash.current = false;
                return;
            }
            if (!hasMoved.current && duration < 200) {
                onTap?.();
                pan.flattenOffset();
                Animated.spring(dragScale, {toValue: 1, useNativeDriver: true, speed: 30, bounciness: 4}).start();
                onDragEnd?.();
                return;
            }
            onDragEnd?.();
            pan.flattenOffset();
            const newX = offset.current.x + g.dx;
            const newY = offset.current.y + g.dy;
            offset.current = {x: newX, y: newY};
            onPositionChange?.(newX, newY, currentScale.current, currentRotation.current);
            setSnapH(false); setSnapV(false); setSnapRot(false);
            snapHTriggered.current = false; snapVTriggered.current = false; snapRotTriggered.current = false;
            inTrash.current = false;
            onTrashActive?.(false);
            Animated.spring(dragScale, {toValue: 1, useNativeDriver: true, speed: 30, bounciness: 4}).start();
        },
    })).current;

    return (
        <>
            {snapV && <View pointerEvents="none" style={styles.snapLineV}/>}
            {snapH && <View pointerEvents="none" style={styles.snapLineH}/>}
            {snapRot && <View pointerEvents="none" style={styles.snapLineV}/>}
            {snapRot && <View pointerEvents="none" style={styles.snapLineH}/>}
            <Animated.View
                {...panResponder.panHandlers}
                onLayout={onLayout}
                style={[styles.draggable, {
                    transform: [
                        {translateX: pan.x}, {translateY: pan.y},
                        {scale: Animated.multiply(dragScale, pinchScale)},
                        {rotate: rotation.interpolate({inputRange: [-360, 360], outputRange: ['-360deg', '360deg']})},
                    ],
                }]}
            >
                {children}
            </Animated.View>
        </>
    );
}

// ─────────────────────────────────────────────
// ChipsStoryModal
// ─────────────────────────────────────────────
function ChipsStoryModal({snapshot, colorMap, elements, onCustomSticker, onToggleStatsItem, onToggleTopItem, onStackGraphFilter, stackGraphFilter, onClose}: {
    snapshot: SnapshotDetail;
    colorMap: Record<string, string | null>;
    elements: AnyElement[];
    onCustomSticker: (type: CustomStickerType) => void;
    onToggleStatsItem: (item: StatsItem) => void;
    onToggleTopItem: (item: TopItem) => void;
    onStackGraphFilter: (v: 3 | 5 | 10 | null) => void;
    stackGraphFilter: 3 | 5 | 10 | null;
    onClose: () => void;
}) {
    const slideAnim = useRef(new Animated.Value(H)).current;

    const statsStrip = elements.find(el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'statsstrip') as (CustomStickerElement & ElementPosition) | undefined;
    const activeStatsItems: StatsItem[] = statsStrip?.statsItems ?? ['stack', 'bigblind'];
    const hasStackGraph = elements.some(el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'stackgraph');

    useEffect(() => {
        Animated.spring(slideAnim, {toValue: 0, useNativeDriver: true, speed: 20, bounciness: 6}).start();
    }, []);

    function close() {
        Animated.timing(slideAnim, {toValue: H, duration: 250, useNativeDriver: true}).start(onClose);
    }

    const availableStickers = CUSTOM_STICKERS.filter(cs => {
        if (cs.type === 'bigblind') return snapshot.big_blind != null;
        if (cs.type === 'notes') return snapshot.notes != null && snapshot.notes.length > 0;
        return true;
    });

    return (
        <Pressable style={styles.stickerModalBackdrop} onPress={close}>
            <Animated.View style={[styles.stickerModalSheet, {transform: [{translateY: slideAnim}]}]}>
                <Pressable>
                    <View style={styles.modalHandle}/>
                    <Text style={styles.modalTitle}>Chips Story Stickers</Text>

                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{paddingBottom: 40}}>
                        <Text style={styles.stickerSectionLabel}>EVENT CARD</Text>
                        <View style={[styles.customStickerGrid, {marginBottom: 16}]}>
                            {(() => {
                                const eventEl = elements.find(el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'event') as (CustomStickerElement & ElementPosition) | undefined;
                                const activeTopItems: TopItem[] = eventEl?.topItems ?? ['eventname', 'datetime'];
                                return ALL_TOP_ITEMS.map(item => {
                                    const isActive = activeTopItems.includes(item.type);
                                    return (
                                        <Pressable
                                            key={item.type}
                                            style={[styles.customStickerPill, isActive && styles.customStickerPillActive]}
                                            onPress={() => onToggleTopItem(item.type)}
                                        >
                                            <Text style={styles.customStickerPillIcon}>{item.icon}</Text>
                                            <Text style={[styles.customStickerPillLabel, isActive && {color: BG}]}>{item.label}</Text>
                                        </Pressable>
                                    );
                                });
                            })()}
                        </View>

                        <Text style={styles.stickerSectionLabel}>STATS STRIP</Text>
                        <View style={[styles.customStickerGrid, {marginBottom: 16}]}>
                            {ALL_STATS_ITEMS.filter(i => {
                                if (i.type === 'bigblind') return snapshot.big_blind != null;
                                if (i.type === 'players') return snapshot.players_remaining != null;
                                if (i.type === 'avgstack') return (
                                    snapshot.players_remaining != null &&
                                    snapshot.total_players != null &&
                                    snapshot.event.starting_stack != null
                                );
                                return true;
                            }).map(item => {
                                const isActive = activeStatsItems.includes(item.type);
                                return (
                                    <Pressable
                                        key={item.type}
                                        style={[styles.customStickerPill, isActive && styles.customStickerPillActive]}
                                        onPress={() => onToggleStatsItem(item.type)}
                                    >
                                        <Text style={styles.customStickerPillIcon}>{item.icon}</Text>
                                        <Text style={[styles.customStickerPillLabel, isActive && {color: BG}]}>{item.label}</Text>
                                    </Pressable>
                                );
                            })}
                        </View>

                        <Text style={styles.stickerSectionLabel}>CHIPS STORY</Text>
                        <View style={styles.customStickerGrid}>
                            {availableStickers
                                .filter(cs => cs.type !== 'statsstrip' && cs.type !== 'stack' && cs.type !== 'bigblind' && cs.type !== 'datetime' && cs.type !== 'event')
                                .map(cs => (
                                    <Pressable
                                        key={cs.type}
                                        style={styles.customStickerPill}
                                        onPress={() => { onCustomSticker(cs.type); close(); }}
                                    >
                                        <Text style={styles.customStickerPillIcon}>{cs.icon}</Text>
                                        <Text style={styles.customStickerPillLabel}>{cs.label}</Text>
                                    </Pressable>
                                ))
                            }
                        </View>

                        {hasStackGraph && (
                            <>
                                <Text style={[styles.stickerSectionLabel, {marginTop: 4}]}>STACK GRAPH · RANGE</Text>
                                <View style={modalFilterStyles.row}>
                                    {GRAPH_FILTER_OPTIONS.map(opt => {
                                        const active = opt.value === stackGraphFilter;
                                        return (
                                            <Pressable
                                                key={String(opt.value)}
                                                onPress={() => {
                                                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                                    onStackGraphFilter(opt.value);
                                                }}
                                                style={[modalFilterStyles.pill, active && modalFilterStyles.pillActive]}
                                            >
                                                <Text style={[modalFilterStyles.pillText, active && modalFilterStyles.pillTextActive]}>
                                                    {opt.label}
                                                </Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                            </>
                        )}
                    </ScrollView>
                </Pressable>
            </Animated.View>
        </Pressable>
    );
}

// ─────────────────────────────────────────────
// GifModal
// ─────────────────────────────────────────────
function GifModal({onGiphySticker, onEmojiSelect, onClose}: {
    onGiphySticker: (media: GiphyMedia) => void;
    onEmojiSelect: (emoji: string) => void;
    onClose: () => void;
}) {
    const [searchQuery, setSearchQuery] = useState('');
    const [activeTag, setActiveTag] = useState('poker');
    const slideAnim = useRef(new Animated.Value(H)).current;
    const keyboardHeight = useKeyboardHeight();

    useEffect(() => {
        Animated.spring(slideAnim, {toValue: 0, useNativeDriver: true, speed: 20, bounciness: 6}).start();
    }, []);

    function close() {
        Animated.timing(slideAnim, {toValue: H, duration: 250, useNativeDriver: true}).start(onClose);
    }

    const resolvedTag = TAG_QUERIES[activeTag] ?? activeTag;
    const giphyContent = searchQuery.length > 0
        ? GiphyContent.search({searchQuery, mediaType: GiphyContentType.Sticker})
        : GiphyContent.search({searchQuery: resolvedTag, mediaType: GiphyContentType.Sticker});

    const SHEET_HEIGHT = H * 0.85;
    const FIXED_CONTENT_HEIGHT = 12 + 24 + 56 + 12 + 52 + 40 + 24;
    const GIPHY_HEIGHT = SHEET_HEIGHT - FIXED_CONTENT_HEIGHT;

    return (
        <Pressable style={styles.stickerModalBackdrop} onPress={close}>
            <Animated.View style={[
                styles.stickerModalSheet,
                {height: SHEET_HEIGHT, transform: [{translateY: slideAnim}, {translateY: keyboardHeight > 0 ? -keyboardHeight : 0}]},
            ]}>
                <Pressable>
                    <View style={styles.modalHandle}/>

                    <Text style={styles.stickerSectionLabel}>POKER EMOJIS</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginBottom: 12}}
                                contentContainerStyle={{paddingHorizontal: 12, gap: 4, flexDirection: 'row', flexWrap: 'nowrap'}}>
                        {POKER_EMOJIS.map((emoji) => (
                            <Pressable key={emoji} style={styles.emojiBtn} onPress={() => { onEmojiSelect(emoji); close(); }}>
                                <Text style={styles.emojiBtnText}>{emoji}</Text>
                            </Pressable>
                        ))}
                    </ScrollView>

                    <View style={styles.stickerSearchRow}>
                        <IconSymbol name="magnifyingglass" size={16} color={TEXT_DIM}/>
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
                                <IconSymbol name="xmark.circle.fill" size={16} color={TEXT_DIM}/>
                            </Pressable>
                        )}
                    </View>

                    {searchQuery.length === 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}
                                    style={{height: 32, marginBottom: 8}} contentContainerStyle={styles.tagRow}>
                            {POKER_TAGS.map(t => (
                                <Pressable key={t} style={[styles.tag, activeTag === t && styles.tagActive]} onPress={() => setActiveTag(t)}>
                                    <Text style={[styles.tagText, activeTag === t && styles.tagTextActive]}>#{t}</Text>
                                </Pressable>
                            ))}
                        </ScrollView>
                    )}

                    <GiphyGridView
                        content={giphyContent}
                        cellPadding={3}
                        style={{height: GIPHY_HEIGHT}}
                        onMediaSelect={(e) => { onGiphySticker(e.nativeEvent.media); close(); }}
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
        const show = Keyboard.addListener('keyboardWillShow', (e: KeyboardEvent) => setKeyboardHeight(e.endCoordinates.height));
        const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardHeight(0));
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
        const i = TEXT_COLORS.indexOf(initial?.color ?? '#FFFFFF');
        return i >= 0 ? i : 0;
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
        if (text.trim()) onDone({text, color, fontIndex: fontIdx, align, hasBackground, italic});
        else onCancel();
    }

    const toolbarBottom = keyboardHeight + 12;
    const inputBottom = toolbarBottom + 160;

    return (
        <View style={teStyles.overlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropPress}/>
            <Pressable style={teStyles.cancelBtn} onPress={onCancel}>
                <Text style={teStyles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable style={teStyles.doneBtn} onPress={handleDone}>
                <Text style={teStyles.doneText}>Done</Text>
            </Pressable>

            <View style={[teStyles.inputWrapper, {bottom: inputBottom}]} pointerEvents="box-none">
                <TextInput
                    ref={inputRef} value={text} onChangeText={setText} multiline autoFocus textAlign={align}
                    placeholder="Tap to type..." placeholderTextColor="rgba(255,255,255,0.3)" selectionColor={ACCENT}
                    style={[
                        teStyles.input, {color, textAlign: align, fontStyle: italic ? 'italic' : 'normal'},
                        font.family ? {fontFamily: font.family} : {}, {fontWeight: font.weight},
                        hasBackground && {backgroundColor: bgColor, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6},
                    ]}
                />
            </View>

            <View style={[teStyles.toolbar, {bottom: toolbarBottom}]}>
                {activePanel === 'color' && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
                                contentContainerStyle={teStyles.panelRow}>
                        {TEXT_COLORS.map((c, i) => (
                            <Pressable key={c} onPress={() => setColorIdx(i)}
                                       style={[teStyles.colorSwatch, {backgroundColor: c}, i === colorIdx && teStyles.colorSwatchActive]}/>
                        ))}
                    </ScrollView>
                )}
                {activePanel === 'font' && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
                                contentContainerStyle={teStyles.panelRow}>
                        {FONTS.map((f, i) => (
                            <Pressable key={f.id} onPress={() => setFontIdx(i)}
                                       style={[teStyles.pill, i === fontIdx && teStyles.pillActive]}>
                                <Text style={[teStyles.pillText, f.family ? {fontFamily: f.family} : {}, {fontWeight: f.weight}, i === fontIdx && {color: BG}]}>
                                    {f.label}
                                </Text>
                            </Pressable>
                        ))}
                    </ScrollView>
                )}
                {activePanel === 'align' && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
                                contentContainerStyle={teStyles.panelRow}>
                        {(['left', 'center', 'right'] as const).map((a, i) => {
                            const icons = ['text.alignleft', 'text.aligncenter', 'text.alignright'] as const;
                            return (
                                <Pressable key={a} onPress={() => setAlign(a)}
                                           style={[teStyles.pill, align === a && teStyles.pillActive]}>
                                    <IconSymbol name={icons[i]} size={16} color={align === a ? BG : '#fff'}/>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                )}
                <View style={teStyles.primaryRow}>
                    <Pressable style={[teStyles.toolbarPill, activePanel === 'font' && teStyles.toolbarPillActive]}
                               onPress={() => togglePanel('font')}>
                        <Text style={[teStyles.toolbarPillText, font.family ? {fontFamily: font.family} : {}, {fontWeight: font.weight}, activePanel === 'font' && {color: BG}]}>
                            Aa
                        </Text>
                    </Pressable>
                    <Pressable style={[teStyles.toolbarPill, activePanel === 'color' && teStyles.toolbarPillActive]}
                               onPress={() => togglePanel('color')}>
                        <View style={[teStyles.colorDot, {backgroundColor: color}]}/>
                    </Pressable>
                    <Pressable style={[teStyles.toolbarPill, italic && teStyles.toolbarPillActive]}
                               onPress={() => setItalic(v => !v)}>
                        <Text style={[teStyles.toolbarPillText, {fontStyle: 'italic'}, italic && {color: BG}]}>I</Text>
                    </Pressable>
                    <Pressable style={[teStyles.toolbarPill, activePanel === 'align' && teStyles.toolbarPillActive]}
                               onPress={() => togglePanel('align')}>
                        <IconSymbol name={alignIcons[alignValues.indexOf(align)]} size={16} color={activePanel === 'align' ? BG : '#fff'}/>
                    </Pressable>
                    <Pressable style={[teStyles.toolbarPill, hasBackground && teStyles.toolbarPillActive]}
                               onPress={() => setHasBg(v => !v)}>
                        <Text style={[teStyles.toolbarPillText, hasBackground && {color: BG}]}>A</Text>
                    </Pressable>
                </View>
            </View>
        </View>
    );
}

function SharingOverlay({message}: { message: string }) {
    return (
        <View style={styles.sharingOverlay}>
            <View style={styles.sharingCard}>
                <ActivityIndicator color={ACCENT} size="large"/>
                <Text style={styles.sharingMessage}>{message}</Text>
            </View>
        </View>
    );
}

// ─────────────────────────────────────────────
// Main Screen
// ─────────────────────────────────────────────
export default function SnapshotDetailScreen() {
    const {snapshotId, snapshotIds} = useLocalSearchParams<{ snapshotId: string; snapshotIds?: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const ids = snapshotIds ? snapshotIds.split(',') : [snapshotId];
    const initialIndex = Math.max(0, ids.indexOf(snapshotId));

    const [snapshots, setSnapshots] = useState<SnapshotDetail[]>([]);
    const [prevValues, setPrevValues] = useState<Record<string, number | null>>({});
    const [fullEventHistory, setFullEventHistory] = useState<MiniSnapshot[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [sharing, setSharing] = useState(false);
    const [sharingMessage, setSharingMessage] = useState('');
    const [currentIndex, setCurrentIndex] = useState(initialIndex);
    const [showShareModal, setShowShareModal] = useState(false);
    const [elements, setElements] = useState<AnyElement[]>([]);
    const [showTextEditor, setShowTextEditor] = useState(false);
    const [editingTextId, setEditingTextId] = useState<string | null>(null);
    const [showChipsModal, setShowChipsModal] = useState(false);
    const [showGifModal, setShowGifModal] = useState(false);
    const [trashVisible, setTrashVisible] = useState(false);
    const [trashActive, setTrashActive] = useState(false);
    const [stackGraphFilter, setStackGraphFilter] = useState<3 | 5 | 10 | null>(null);
    const defaultElementsAdded = useRef(false);
    const layoutLoaded = useRef(false);

    const elementTransforms = useRef<Record<string, {x: number; y: number; scale: number; rotation: number}>>({});
    const compositeRef = useRef<View>(null);
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const persistLayout = useCallback((
        els: AnyElement[],
        transforms: typeof elementTransforms.current,
        eventId: string,
    ) => {
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(async () => {
            try {
                const serialised = serialiseElements(els, transforms);
                await AsyncStorage.setItem(storageKey(eventId), JSON.stringify(serialised));
            } catch (e) {
                console.warn('[ChipsStory] Failed to persist layout', e);
            }
        }, 600);
    }, []);

    const tryLoadPersistedLayout = useCallback(async (
        snap: SnapshotDetail,
        colorMap: Record<string, string | null>,
        prevValue: number | null,
        history: MiniSnapshot[],
    ): Promise<AnyElement[] | null> => {
        try {
            const raw = await AsyncStorage.getItem(storageKey(snap.event.id));
            if (!raw) return null;
            const persisted: PersistedElement[] = JSON.parse(raw);
            if (!Array.isArray(persisted) || persisted.length === 0) return null;
            return deserialiseElements(persisted, snap, colorMap, prevValue, history);
        } catch (e) {
            console.warn('[ChipsStory] Failed to load persisted layout', e);
            return null;
        }
    }, []);

    useEffect(() => {
        if (defaultElementsAdded.current) return;
        if (snapshots.length === 0) return;
        if (Object.keys(prevValues).length === 0) return;
        if (layoutLoaded.current) return;

        const snap = snapshots[currentIndex];
        const prev = prevValues[snap.id] ?? null;
        const colorMap = Object.fromEntries((snap.event.event_chips ?? []).map(c => [c.id, c.color]));
        const now = Date.now();

        tryLoadPersistedLayout(snap, colorMap, prev, fullEventHistory).then(loaded => {
            layoutLoaded.current = true;
            if (loaded) {
                setElements(loaded);
                // Restore stackGraphFilter from persisted stackgraph sticker
                const graphEl = loaded.find(
                    el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'stackgraph'
                ) as (CustomStickerElement & ElementPosition) | undefined;
                if (graphEl?.snapshotLimit !== undefined) {
                    setStackGraphFilter(graphEl.snapshotLimit ?? null);
                }
                const transforms: typeof elementTransforms.current = {};
                loaded.forEach(el => {
                    transforms[el.id] = {
                        x: el.savedX ?? el.defaultX ?? 0,
                        y: el.savedY ?? el.defaultY ?? 0,
                        scale: el.savedScale ?? 1,
                        rotation: el.savedRotation ?? 0,
                    };
                });
                elementTransforms.current = transforms;
            } else {
                const defaults: AnyElement[] = [
                    {
                        id: `${now}_event`,
                        type: 'custom', stickerType: 'event',
                        themeIndex: 0, snapshot: snap, colorMap,
                        topItems: ['eventname', 'datetime'],
                        defaultX: 0, defaultY: 100,
                        centerHorizontally: true,
                    },
                    {
                        id: `${now}_strip`,
                        type: 'custom', stickerType: 'statsstrip',
                        themeIndex: 0, snapshot: snap, colorMap,
                        statsItems: ['stack', 'bigblind'],
                        prevValue: prev,
                        centerHorizontally: true,
                        defaultX: 0, defaultY: H - 198,
                    },
                ];
                setElements(defaults);
            }
            defaultElementsAdded.current = true;
        });
    }, [snapshots, prevValues, fullEventHistory]);

    useEffect(() => {
        if (snapshots.length === 0) return;
        const snap = snapshots[currentIndex];
        const prev = prevValues[snap.id] ?? null;
        const colorMap = Object.fromEntries((snap.event.event_chips ?? []).map(c => [c.id, c.color]));

        setElements(els => els.map(el => {
            if (el.type !== 'custom') return el;
            const cel = el as CustomStickerElement & ElementPosition;
            if (cel.stickerType === 'stackgraph') {
                const base = fullEventHistory.filter(s => s.created_at <= snap.created_at);
                const limit = cel.snapshotLimit ?? null;
                return {
                    ...cel,
                    snapshot: snap,
                    colorMap,
                    allSnapshots: limit ? base.slice(-limit) : base,
                };
            }
            return {
                ...cel,
                snapshot: snap,
                colorMap,
                ...(cel.stickerType === 'statsstrip' ? {prevValue: prev} : {}),
            };
        }));
    }, [currentIndex, fullEventHistory]);

    const barOpacity = useRef(new Animated.Value(1)).current;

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
        setElements(prev => {
            const next = prev.filter(el => el.id !== id);
            delete elementTransforms.current[id];
            if (snapshots.length > 0) {
                persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
            }
            return next;
        });
        setTrashVisible(false);
        setTrashActive(false);
        Animated.timing(barOpacity, {toValue: 1, duration: 200, useNativeDriver: true}).start();
    }

    function cycleTheme(id: string) {
        Haptics.selectionAsync();
        setElements(prev => {
            const next = prev.map(el => el.id === id && el.type === 'custom' ? {
                ...el, themeIndex: ((el as CustomStickerElement).themeIndex + 1) % STICKER_THEMES.length,
            } : el);
            if (snapshots.length > 0) {
                persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
            }
            return next;
        });
    }

    const handlePositionChange = useCallback((id: string, x: number, y: number, scale: number, rotation: number) => {
        elementTransforms.current[id] = {x, y, scale, rotation};
        setElements(prev => {
            if (snapshots.length > 0) {
                persistLayout(prev, elementTransforms.current, snapshots[currentIndex].event.id);
            }
            return prev;
        });
    }, [snapshots, currentIndex, persistLayout]);

    // ── Stack graph filter handler ──
    function handleStackGraphFilter(limit: 3 | 5 | 10 | null) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setStackGraphFilter(limit);
        setElements(prev => {
            const next = prev.map(el => {
                if (el.type !== 'custom') return el;
                const cel = el as CustomStickerElement & ElementPosition;
                if (cel.stickerType !== 'stackgraph') return el;
                const snap = snapshots[currentIndex];
                const base = fullEventHistory.filter(s => s.created_at <= snap.created_at);
                return {
                    ...cel,
                    snapshotLimit: limit,
                    allSnapshots: limit ? base.slice(-limit) : base,
                };
            });
            if (snapshots.length > 0) {
                persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
            }
            return next;
        });
    }

    function getEditingTextData(): TextElementData | undefined {
        if (!editingTextId) return undefined;
        const el = elements.find(e => e.id === editingTextId);
        if (!el || el.type !== 'text') return undefined;
        return {text: el.text, color: el.color, fontIndex: el.fontIndex, align: el.align, hasBackground: el.hasBackground, italic: el.italic};
    }

    function handleTextEditorDone(data: TextElementData) {
        if (editingTextId) {
            setElements(prev => {
                const next = prev.map(el => el.id === editingTextId ? {...el, ...data} : el);
                if (snapshots.length > 0) persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
                return next;
            });
            setEditingTextId(null);
        } else {
            setElements(prev => {
                const next = [...prev, {...data, id: Date.now().toString(), type: 'text' as const}];
                if (snapshots.length > 0) persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
                return next;
            });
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
                    .select(`
                        id, total_value, chip_counts, created_at, photo_url,
                        big_blind, notes, players_remaining, total_players,
                        event:events(id, name, starting_stack, event_chips(id, value, color))
                    `)
                    .in('id', ids);
                if (error) throw error;

                const ordered = ids
                    .map(id => (data as SnapshotDetail[]).find(s => s.id === id))
                    .filter(Boolean) as SnapshotDetail[];
                setSnapshots(ordered);

                const eventId = ordered[0]?.event?.id;
                if (eventId) {
                    const {data: histData} = await supabase
                        .from('stack_snapshots')
                        .select('total_value, created_at')
                        .eq('event_id', eventId)
                        .order('created_at', {ascending: true});
                    setFullEventHistory(histData ?? []);
                }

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

            if (!compositeRef.current) return;

            const needsVideo = hasAnimatedContent(elements);

            if (needsVideo) {
                setSharingMessage('Dealing your cards… 🃏');
                const videoPath = await captureCanvasAsVideo(compositeRef.current);

                setSharingMessage('Stacking your chips… 🪙');
                const {status} = await MediaLibrary.requestPermissionsAsync();
                if (status === 'granted') {
                    const saveUri = videoPath.startsWith('file://') ? videoPath : `file://${videoPath}`;
                    await MediaLibrary.saveToLibraryAsync(saveUri);
                }

                analytics.track('snapshot_shared', {type: 'video', target: target.name});
                setSharingMessage('Going all in… 🚀');

                if (Platform.OS === 'android') {
                    const shareUri = videoPath.startsWith('file://') ? videoPath : `file://${videoPath}`;
                    await ExpoSharing.shareAsync(shareUri, {mimeType: 'video/mp4', UTI: 'public.mpeg-4'});
                } else {
                    const shareUri = videoPath.startsWith('file://') ? videoPath : `file://${videoPath}`;
                    await Share.shareSingle({
                        social: Share.Social.INSTAGRAM_STORIES,
                        backgroundVideo: shareUri,
                        appId: FACEBOOK_APP_ID,
                    } as any);
                }

                await FileSystem.deleteAsync(videoPath, {idempotent: true});
            } else {
                setSharingMessage('Capturing image…');
                const uri = await captureRef(compositeRef.current, {format: 'png', quality: 1.0});

                setSharingMessage('Saving to library…');
                const {status} = await MediaLibrary.requestPermissionsAsync();
                if (status === 'granted') await MediaLibrary.saveToLibraryAsync(uri);

                analytics.track('snapshot_shared', {type: 'image', target: target.name});

                if (target.isNative) {
                    await ExpoSharing.shareAsync(uri, {mimeType: 'image/png', UTI: 'public.png'});
                } else if (target.isStories) {
                    const base64 = await FileSystem.readAsStringAsync(uri, {encoding: FileSystem.EncodingType.Base64});
                    await Share.shareSingle({
                        social: Share.Social.INSTAGRAM_STORIES,
                        backgroundImage: `data:image/png;base64,${base64}`,
                        appId: FACEBOOK_APP_ID,
                    } as any);
                } else {
                    await ExpoSharing.shareAsync(uri, {mimeType: 'image/png', UTI: 'public.png'});
                }
            }
        } catch (err: any) {
            if (err?.message !== 'User did not share') Alert.alert('Share failed', err?.message ?? 'Something went wrong.');
        } finally {
            setSharing(false);
            setSharingMessage('');
        }
    }

    function handleToggleStatsItem(item: StatsItem) {
        Haptics.selectionAsync();
        setElements(prev => {
            const stripIdx = prev.findIndex(el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'statsstrip');
            let next: AnyElement[];

            if (stripIdx === -1) {
                const snap = snapshots[currentIndex];
                const cMap = Object.fromEntries((snap.event.event_chips ?? []).map(c => [c.id, c.color]));
                next = [...prev, {
                    id: Date.now().toString(),
                    type: 'custom', stickerType: 'statsstrip',
                    themeIndex: 0, snapshot: snap, colorMap: cMap,
                    statsItems: [item],
                    prevValue: prevValues[snap.id] ?? null,
                    centerHorizontally: true,
                    defaultX: 0, defaultY: H - 198,
                }];
            } else {
                const strip = prev[stripIdx] as CustomStickerElement & ElementPosition;
                const current = strip.statsItems ?? ['stack', 'bigblind'];
                const nextItems = current.includes(item)
                    ? current.filter(i => i !== item)
                    : [...current, item];

                if (nextItems.length === 0) {
                    next = prev.filter((_, i) => i !== stripIdx);
                } else {
                    next = [...prev];
                    next[stripIdx] = {...strip, statsItems: nextItems};
                }
            }

            if (snapshots.length > 0) persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
            return next;
        });
    }

    function handleToggleTopItem(item: TopItem) {
        Haptics.selectionAsync();
        setElements(prev => {
            const next = prev.map(el => {
                if (el.type !== 'custom') return el;
                const cel = el as CustomStickerElement & ElementPosition;
                if (cel.stickerType !== 'event') return el;
                const current = cel.topItems ?? ['eventname', 'datetime'];
                const nextItems = current.includes(item)
                    ? current.filter(i => i !== item)
                    : [...current, item];
                return {...cel, topItems: nextItems};
            });
            if (snapshots.length > 0) persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
            return next;
        });
    }

    const shareModalAnim = useRef(new Animated.Value(0)).current;

    function openShareModal() {
        setShowShareModal(true);
        Animated.spring(shareModalAnim, {toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6}).start();
    }

    function closeShareModal() {
        Animated.timing(shareModalAnim, {toValue: 0, duration: 220, useNativeDriver: true}).start(() => setShowShareModal(false));
    }

    if (loading) return (
        <View style={[styles.container, {paddingTop: insets.top}]}>
            <View style={styles.centered}><ActivityIndicator color={ACCENT}/></View>
        </View>
    );
    if (error || snapshots.length === 0) return (
        <View style={[styles.container, {paddingTop: insets.top}]}>
            <View style={styles.centered}>
                <Text style={styles.errorText}>{error ?? 'Snapshot not found.'}</Text>
            </View>
        </View>
    );

    const currentSnapshot = snapshots[currentIndex];
    const colorMap = Object.fromEntries((currentSnapshot.event.event_chips ?? []).map(c => [c.id, c.color]));
    const bottomY = insets.bottom + 24;
    const isEditorOpen = showTextEditor || editingTextId !== null || showChipsModal || showGifModal;

    return (
        <GestureHandlerRootView style={styles.container}>

            {/* ── Canvas (captured for sharing) ── */}
            <View ref={compositeRef} style={styles.canvas} collapsable={false}>
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={() => { if (!isEditorOpen) setShowTextEditor(true); }}
                >
                    <ExpoImage
                        source={{uri: currentSnapshot.photo_url}}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={200}
                    />
                    <View style={styles.watermarkFixed} pointerEvents="none">
                        <View style={styles.watermark}>
                            <Text style={styles.watermarkText}>Chips Story</Text>
                        </View>
                    </View>
                </Pressable>

                {elements.map(el => {
                    const ix = el.savedX ?? el.defaultX ?? W / 2 - 100;
                    const iy = el.savedY ?? el.defaultY ?? H / 2 - 40;
                    const iScale = el.savedScale ?? 1;
                    const iRotation = el.savedRotation ?? 0;

                    if (el.type === 'text') {
                        const font = FONTS[el.fontIndex];
                        const bgColor = el.color + '33';
                        return (
                            <DraggableElement
                                key={el.id}
                                initialX={ix} initialY={iy}
                                initialScale={iScale} initialRotation={iRotation}
                                onDragStart={handleDragStart} onDragEnd={handleDragEnd}
                                onTrashActive={setTrashActive} onDelete={() => deleteElement(el.id)}
                                onTap={() => setEditingTextId(el.id)}
                                onPositionChange={(x, y, scale, rotation) => handlePositionChange(el.id, x, y, scale, rotation)}
                            >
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
                            <DraggableElement
                                key={el.id}
                                initialX={ix} initialY={iy}
                                initialScale={iScale} initialRotation={iRotation}
                                onDragStart={handleDragStart} onDragEnd={handleDragEnd}
                                onTrashActive={setTrashActive} onDelete={() => deleteElement(el.id)}
                                onPositionChange={(x, y, scale, rotation) => handlePositionChange(el.id, x, y, scale, rotation)}
                            >
                                <ExpoImage source={{uri: el.localUri}} style={{width: 120, height: 120}} contentFit="contain" cachePolicy="memory"/>
                            </DraggableElement>
                        );
                    }
                    if (el.type === 'custom') {
                        return (
                            <DraggableElement
                                key={el.id}
                                initialX={ix} initialY={iy}
                                initialScale={iScale} initialRotation={iRotation}
                                centerHorizontally={!el.savedX && (el.centerHorizontally ?? false)}
                                onDragStart={handleDragStart} onDragEnd={handleDragEnd}
                                onTrashActive={setTrashActive} onDelete={() => deleteElement(el.id)}
                                onTap={() => cycleTheme(el.id)}
                                onPositionChange={(x, y, scale, rotation) => handlePositionChange(el.id, x, y, scale, rotation)}
                            >
                                <CustomStickerContent el={el}/>
                            </DraggableElement>
                        );
                    }
                    return null;
                })}
            </View>

            {/* ── UI chrome (NOT captured) ── */}
            <Animated.View style={[styles.topLeft, {top: insets.top + 12, opacity: barOpacity}]}>
                <IconBtn name="xmark" onPress={() => router.back()}/>
            </Animated.View>

            {!isEditorOpen && (
                <Animated.View style={[styles.editorToolbar, {bottom: H / 2 - 80, opacity: barOpacity}]}>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowTextEditor(true)}>
                        <Text style={styles.toolbarAa}>Aa</Text>
                    </Pressable>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowChipsModal(true)}>
                        <Text style={styles.toolbarEmoji}>♠️</Text>
                    </Pressable>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowGifModal(true)}>
                        <Text style={styles.toolbarEmoji}>😄</Text>
                    </Pressable>
                </Animated.View>
            )}

            <TrashZone visible={trashVisible} active={trashActive}/>

            <Animated.View style={[styles.bottomBar, {bottom: bottomY, opacity: barOpacity}]}>
                <View style={[styles.zone, styles.zoneLeft]}/>
                <View style={[styles.zone, styles.zoneCenter]}>
                    <IconBtn name="square.and.arrow.up" onPress={openShareModal} accent loading={sharing}/>
                </View>
                <View style={[styles.zone, styles.zoneRight]}>
                    {ids.length > 1 && (
                        <>
                            <IconBtn name="chevron.left" onPress={() => setCurrentIndex(i => i - 1)} disabled={currentIndex === 0}/>
                            <IconBtn name="chevron.right" onPress={() => setCurrentIndex(i => i + 1)} disabled={currentIndex === ids.length - 1}/>
                        </>
                    )}
                </View>
            </Animated.View>

            {(showTextEditor || editingTextId !== null) && (
                <TextEditorOverlay
                    initial={getEditingTextData()}
                    onDone={handleTextEditorDone}
                    onCancel={handleTextEditorCancel}
                />
            )}

            {showChipsModal && (
                <ChipsStoryModal
                    snapshot={currentSnapshot}
                    colorMap={colorMap}
                    elements={elements}
                    onToggleStatsItem={handleToggleStatsItem}
                    onToggleTopItem={handleToggleTopItem}
                    onStackGraphFilter={handleStackGraphFilter}
                    stackGraphFilter={stackGraphFilter}
                    onCustomSticker={(type) => {
                        const snap = snapshots[currentIndex];
                        const cMap = Object.fromEntries((snap.event.event_chips ?? []).map(c => [c.id, c.color]));
                        const base = fullEventHistory.filter(s => s.created_at <= snap.created_at);
                        const graphSnapshots = type === 'stackgraph'
                            ? (stackGraphFilter ? base.slice(-stackGraphFilter) : base)
                            : undefined;
                        setElements(prev => {
                            const next = [...prev, {
                                id: Date.now().toString(),
                                type: 'custom' as const, stickerType: type,
                                themeIndex: 0, snapshot: snap, colorMap: cMap,
                                ...(graphSnapshots !== undefined ? {allSnapshots: graphSnapshots, snapshotLimit: stackGraphFilter} : {}),
                                ...(type === 'notes' ? {centerHorizontally: true, defaultY: H / 2 - 40} : {}),
                            }];
                            persistLayout(next, elementTransforms.current, snap.event.id);
                            return next;
                        });
                    }}
                    onClose={() => setShowChipsModal(false)}
                />
            )}

            {showGifModal && (
                <GifModal
                    onGiphySticker={async (media) => {
                        const remoteUrl = media.data.images.fixed_width.url;
                        const localUri = `${FileSystem.cacheDirectory}giphy_${Date.now()}.gif`;
                        await FileSystem.downloadAsync(remoteUrl, localUri);
                        setElements(prev => {
                            const next = [...prev, {id: Date.now().toString(), type: 'giphy' as const, media, localUri}];
                            if (snapshots.length > 0) persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
                            return next;
                        });
                    }}
                    onEmojiSelect={(emoji) => {
                        setElements(prev => {
                            const next = [...prev, {
                                id: Date.now().toString(), type: 'text' as const, text: emoji,
                                color: '#FFFFFF', fontIndex: 0, align: 'center' as const, hasBackground: false, italic: false,
                            }];
                            if (snapshots.length > 0) persistLayout(next, elementTransforms.current, snapshots[currentIndex].event.id);
                            return next;
                        });
                    }}
                    onClose={() => setShowGifModal(false)}
                />
            )}

            {showShareModal && (
                <Pressable style={styles.modalBackdrop} onPress={closeShareModal}>
                    <Animated.View style={[styles.modalSheet, {paddingBottom: insets.bottom + 24}, {
                        transform: [{translateY: shareModalAnim.interpolate({inputRange: [0, 1], outputRange: [400, 0]})}],
                        opacity: shareModalAnim.interpolate({inputRange: [0, 0.5, 1], outputRange: [0, 1, 1]}),
                    }]}>
                        <View style={styles.modalHandle}/>
                        <Text style={styles.modalTitle}>Share to</Text>
                        <View style={styles.shareAppRow}>
                            {SHARE_TARGETS.filter(target => {
                                if (Platform.OS === 'android') return !target.isStories;
                                return true;
                            }).map(target => (
                                <Pressable key={target.name} style={styles.shareAppBtn} onPress={() => handleShareTo(target)}>
                                    <ExpoImage source={target.logo} style={styles.shareAppLogo} contentFit="contain" cachePolicy="memory"/>
                                    <Text style={styles.shareAppName}>{target.name}</Text>
                                    {target.isStories && hasAnimatedContent(elements) && (
                                        <View style={styles.videoBadge}>
                                            <Text style={styles.videoBadgeText}>VIDEO</Text>
                                        </View>
                                    )}
                                </Pressable>
                            ))}
                        </View>
                    </Animated.View>
                </Pressable>
            )}

            {sharing && sharingMessage.length > 0 && <SharingOverlay message={sharingMessage}/>}

        </GestureHandlerRootView>
    );
}

// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────
const teStyles = StyleSheet.create({
    overlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.80)'},
    cancelBtn: {position: 'absolute', top: 52, left: 20, zIndex: 10, paddingHorizontal: 16, paddingVertical: 8},
    cancelText: {color: '#aaa', fontSize: 16, fontWeight: '500'},
    doneBtn: {position: 'absolute', top: 52, right: 20, zIndex: 10, paddingHorizontal: 16, paddingVertical: 8},
    doneText: {color: '#fff', fontSize: 16, fontWeight: '700'},
    inputWrapper: {position: 'absolute', top: 100, left: 24, right: 24, alignItems: 'center', justifyContent: 'center'},
    input: {fontSize: 32, fontWeight: '800', textAlign: 'center', minWidth: 80, maxWidth: '100%'},
    toolbar: {position: 'absolute', left: 16, right: 16, gap: 8},
    panelRow: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, gap: 10},
    primaryRow: {
        flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, gap: 8,
        backgroundColor: '#1a1a1a', borderRadius: 20, borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)', justifyContent: 'space-between',
    },
    toolbarPill: {
        flex: 1, paddingVertical: 8, borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center',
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

const styles = StyleSheet.create({
    customStickerPillActive: {backgroundColor: ACCENT, borderWidth: 1, borderColor: ACCENT},
    container: {flex: 1, backgroundColor: BG},
    centered: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    errorText: {color: '#7a837a', fontSize: 14},
    canvas: {position: 'absolute', top: 0, left: 0, width: W, height: H},
    draggable: {position: 'absolute'},
    topLeft: {position: 'absolute', left: 16},
    snapLineV: {position: 'absolute', left: W / 2, top: 0, width: 1, height: H, backgroundColor: ACCENT, opacity: 0.6},
    snapLineH: {position: 'absolute', top: H / 2, left: 0, width: W, height: 1, backgroundColor: ACCENT, opacity: 0.6},

    editorToolbar: {position: 'absolute', right: 16, gap: 12, alignItems: 'center'},
    toolbarBtn: {
        width: 48, height: 48, borderRadius: 22,
        backgroundColor: 'rgba(14,16,15,0.65)', borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center',
    },
    toolbarAa: {color: '#fff', fontSize: 16, fontWeight: '700'},
    toolbarEmoji: {fontSize: 20},

    trashZone: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        height: TRASH_ZONE_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 6,
    },
    trashCircle: {
        width: 56, height: 56, borderRadius: 28,
        backgroundColor: 'rgba(239,68,68,0.2)', borderWidth: 1, borderColor: '#ef4444',
        alignItems: 'center', justifyContent: 'center',
    },
    trashCircleActive: {backgroundColor: 'rgba(239,68,68,0.5)'},
    trashIcon: {fontSize: 24},
    trashLabel: {color: '#ef4444', fontSize: 12, fontWeight: '600'},

    stickerModalBackdrop: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end',
    },
    stickerModalSheet: {backgroundColor: '#171a17', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 12},
    stickerSectionLabel: {
        color: TEXT_DIM, fontSize: 11, fontWeight: '700', letterSpacing: 1,
        marginHorizontal: 16, marginTop: 4, marginBottom: 10, textTransform: 'uppercase',
    },
    customStickerGrid: {flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, gap: 10, marginBottom: 16},
    customStickerPill: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        backgroundColor: '#ffffff', borderRadius: 50,
        paddingHorizontal: 16, paddingVertical: 7,
        width: (W - 44) / 2,
    },
    customStickerPillIcon: {fontSize: 20},
    customStickerPillLabel: {color: '#000000', fontSize: 14, fontWeight: '600'},
    stickerSearchRow: {
        flexDirection: 'row', alignItems: 'center', gap: 10,
        marginHorizontal: 16, marginBottom: 12,
        backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 10,
    },
    stickerSearchInput: {flex: 1, fontSize: 15, padding: 0},
    tagRow: {paddingHorizontal: 16, gap: 8, marginBottom: 4},
    tag: {
        paddingHorizontal: 12, paddingVertical: 2, borderRadius: 20,
        backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
    },
    tagText: {color: '#aaa', fontSize: 12, fontWeight: '600'},
    tagActive: {backgroundColor: ACCENT, borderColor: ACCENT},
    tagTextActive: {color: BG},

    bottomBar: {position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24},
    zone: {width: (W - 48) / 3, alignItems: 'center', flexDirection: 'row'},
    zoneLeft: {justifyContent: 'flex-start'},
    zoneCenter: {justifyContent: 'center', gap: 10},
    zoneRight: {justifyContent: 'flex-end', gap: 8},

    iconBtnWrapper: {position: 'relative'},
    iconBtnDepth: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 999, backgroundColor: ACCENT_DEPTH},
    iconBtnBase: {width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center'},
    iconBtnGlass: {backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER},
    iconBtnAccent: {backgroundColor: ACCENT},

    watermarkFixed: {position: 'absolute', right: 16, bottom: 96},
    watermark: {
        backgroundColor: GLASS, borderRadius: 20, borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 10, paddingVertical: 5,
    },
    watermarkText: {color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 0.5},

    modalBackdrop: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end'},
    modalSheet: {backgroundColor: '#171a17', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 12},
    modalHandle: {width: 36, height: 4, borderRadius: 2, backgroundColor: '#2a2e2a', alignSelf: 'center', marginBottom: 20},
    modalTitle: {color: TEXT_PRIMARY, fontSize: 16, fontWeight: '700', marginBottom: 16, marginHorizontal: 16},
    shareAppRow: {flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 8},
    shareAppBtn: {alignItems: 'center', gap: 8, flex: 1},
    shareAppLogo: {width: 56, height: 56, borderRadius: 28, overflow: 'hidden'},
    shareAppName: {color: TEXT_DIM, fontSize: 11, fontWeight: '500', textAlign: 'center'},
    videoBadge: {backgroundColor: ACCENT, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, marginTop: -4},
    videoBadgeText: {color: BG, fontSize: 9, fontWeight: '800', letterSpacing: 0.5},

    emojiBtn: {width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)', alignItems: 'center', justifyContent: 'center'},
    emojiBtnText: {fontSize: 24},

    sharingOverlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center'},
    sharingCard: {
        backgroundColor: '#171a17', borderRadius: 20, borderWidth: 1, borderColor: GLASS_BORDER,
        paddingHorizontal: 32, paddingVertical: 28, alignItems: 'center', gap: 16, minWidth: 200,
    },
    sharingMessage: {color: TEXT_PRIMARY, fontSize: 14, fontWeight: '600', textAlign: 'center'},
});
