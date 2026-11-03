// app/snapshot-detail.tsx
//
// The story editor: a snapshot photo full screen with draggable Chips Story
// stickers, text, GIFs and emoji on top, exported as an image (or a 6-second
// video when a GIF is on it) to the photo library and a share target. Opened
// from a snapshot in event history and after "Save & share" on stack details.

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
import {LinearGradient as ExpoLinearGradient} from 'expo-linear-gradient';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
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
import {color, font, radius, type} from '@/constants/design';
import {Icon, type IconName} from '@/components/cs/icon';
import {Badge} from '@/components/cs/controls';
import {BrandChip, PokerChip} from '@/components/cs/art';
import {SheetGrabber, StatePanel, abbreviate, formatNumber} from '@/components/cs/layout';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {DEMO_SNAPSHOTS, demoEvent, demoSnapshot, type DemoSnapshot} from '@/services/screenshot-fixtures';

GiphySDK.configure({apiKey: process.env.EXPO_PUBLIC_GIPHY_API_KEY!});

const {width: W, height: H} = Dimensions.get('window');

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

// Tapping a Chips Story sticker cycles through these looks.
const STICKER_THEMES = [
    {id: 'glass', bg: color.overlay, border: color.borderStrong, text: color.text, sub: color.textSecondary, up: color.lime, down: color.negative, label: 'Glass'},
    {id: 'lime', bg: 'rgba(212,232,21,0.16)', border: color.lime, text: color.lime, sub: 'rgba(212,232,21,0.72)', up: color.lime, down: color.negative, label: 'Lime'},
    {id: 'white', bg: color.text, border: 'transparent', text: color.onAccent, sub: '#5B6259', up: '#4F6B00', down: '#C2362B', label: 'White'},
    {id: 'outline', bg: 'transparent', border: color.text, text: color.text, sub: 'rgba(242,241,234,0.72)', up: color.lime, down: color.negative, label: 'Outline'},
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

/** Screenshot builds: a demo snapshot in the shape of the Supabase query below. */
function demoSnapshotDetail(s: DemoSnapshot): SnapshotDetail {
    const ev = demoEvent(s.event_id);
    return {
        id: s.id,
        total_value: s.total_value,
        chip_counts: s.chip_counts,
        created_at: s.created_at,
        photo_url: s.photo_url,
        big_blind: s.big_blind,
        players_remaining: s.players_remaining,
        total_players: s.total_players,
        notes: s.notes,
        event: {
            id: ev.id,
            name: ev.name,
            starting_stack: ev.starting_stack,
            starting_players: null,
            event_chips: ev.event_chips.map(c => ({id: c.id, value: c.value, color: c.color})),
        },
    };
}

const ALL_STATS_ITEMS: { type: StatsItem; icon: string; label: string }[] = [
    {type: 'stack', icon: '💰', label: 'Stack'},
    {type: 'bigblind', icon: '🎯', label: 'Big blind'},
    {type: 'players', icon: '👥', label: 'Players left'},
    {type: 'avgstack', icon: '📊', label: 'Avg stack'},
];

const ALL_TOP_ITEMS: { type: TopItem; icon: string; label: string }[] = [
    {type: 'eventname', icon: '🏆', label: 'Event name'},
    {type: 'datetime', icon: '🕐', label: 'Date & time'},
];

const SHARE_TARGETS: {
    name: string;
    label: string;
    icon: IconName;
    gradient: [string, string, ...string[]];
    social: any;
    isStories: boolean;
    isNative: boolean;
    androidOnly: boolean;
}[] = [
    {
        name: 'Instagram Stories',
        label: 'Stories',
        icon: 'camera',
        gradient: ['#FCB045', '#DB2980', '#8233B5'],
        social: Share.Social.INSTAGRAM_STORIES,
        isStories: true,
        isNative: false,
        androidOnly: false,
    },
    {
        name: 'WhatsApp',
        label: 'WhatsApp',
        icon: 'message',
        gradient: ['#26D466', '#128C54'],
        social: Share.Social.WHATSAPP,
        isStories: false,
        isNative: false,
        androidOnly: false,
    },
    {
        name: 'Telegram',
        label: 'Telegram',
        icon: 'send',
        gradient: ['#29A8EB', '#2180C9'],
        social: Share.Social.TELEGRAM,
        isStories: false,
        isNative: false,
        androidOnly: false,
    },
    {
        name: 'Discord',
        label: 'Discord',
        icon: 'users',
        gradient: ['#5966F2', '#454DCC'],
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

async function captureCanvasAsVideo(compositeRef: any, onProgress?: (fraction: number) => void): Promise<string> {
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
        onProgress?.((i + 1) / VIDEO_FRAME_COUNT);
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
    {type: 'statsstrip', label: 'Stats strip', icon: '📊'},
    {type: 'stack', label: 'Stack', icon: '💰'},
    {type: 'bigblind', label: 'Big blind', icon: '🎯'},
    {type: 'chips', label: 'Chip breakdown', icon: '🪙'},
    {type: 'notes', label: 'Notes', icon: '📝'},
    {type: 'datetime', label: 'Date & time', icon: '🕐'},
    {type: 'stackgraph', label: 'Stack graph', icon: '📈'},
];

// ─────────────────────────────────────────────
// MiniStackGraph
// ─────────────────────────────────────────────
const GRAPH_W = 220;
const GRAPH_H = 130;
const GRAPH_PAD = {top: 16, right: 12, bottom: 28, left: 40};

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

    const light = theme.id === 'white';
    const lineColor = light ? color.onAccent : color.lime;
    const gridColor = light ? 'rgba(11,14,12,0.12)' : 'rgba(255,255,255,0.08)';
    const bgFill = light ? color.text : color.canvas;
    const troughColor = theme.down;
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
        <View style={[stickerStyles.graph, {backgroundColor: theme.bg, borderColor: theme.border}]}>
            <Svg width={GRAPH_W} height={GRAPH_H}>
                <Defs>
                    <LinearGradient id="miniAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor={lineColor} stopOpacity="0.28"/>
                        <Stop offset="100%" stopColor={lineColor} stopOpacity="0.01"/>
                    </LinearGradient>
                </Defs>

                {yTicks.map((tick, i) => {
                    const y = toY(tick);
                    if (y < pad.top || y > pad.top + plotH) return null;
                    return (
                        <G key={i}>
                            <Line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke={gridColor} strokeWidth={1} strokeDasharray="3 3"/>
                            <SvgText x={pad.left - 4} y={y + 3} fill={theme.sub} fontSize={8} fontFamily={font.mono} textAnchor="end">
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
                        <Circle cx={troughPt.x} cy={troughPt.y} r={4.5} fill={bgFill} stroke={troughColor} strokeWidth={1.5}/>
                        <SvgText x={troughPt.x} y={troughPt.y + 13} fill={troughColor} fontSize={7} fontFamily={font.mono} textAnchor="middle">
                            {abbreviate(troughPt.value)}
                        </SvgText>
                    </G>
                )}

                {!isPeakLast && (
                    <G>
                        <Circle cx={peakPt.x} cy={peakPt.y} r={4.5} fill={bgFill} stroke={lineColor} strokeWidth={1.5}/>
                        <SvgText x={peakPt.x} y={peakPt.y - 8} fill={lineColor} fontSize={7} fontFamily={font.monoMedium} textAnchor="middle">
                            ▲ {abbreviate(peakPt.value)}
                        </SvgText>
                    </G>
                )}

                <Circle cx={lastPt.x} cy={lastPt.y} r={6} fill={lineColor} opacity={0.18}/>
                <Circle cx={lastPt.x} cy={lastPt.y} r={3.5} fill={bgFill} stroke={lineColor} strokeWidth={1.5}/>
                <Circle cx={lastPt.x} cy={lastPt.y} r={1.5} fill={lineColor}/>

                <SvgText x={lastPt.x - 6} y={lastPt.y - 9} fill={lineColor} fontSize={8} fontFamily={font.monoMedium} textAnchor="end">
                    {abbreviate(lastPt.value)}
                </SvgText>

                <Circle cx={firstPt.x} cy={firstPt.y} r={3} fill={bgFill} stroke={theme.sub} strokeWidth={1.5}/>

                {firstSnapDate && (
                    <SvgText x={pad.left} y={GRAPH_H - 4} fill={theme.sub} fontSize={7} fontFamily={font.mono} textAnchor="start">
                        {firstSnapDate}
                    </SvgText>
                )}
                {lastSnapDate && !showSameDate && firstSnapPt !== lastSnapPt && (
                    <SvgText x={pad.left + plotW} y={GRAPH_H - 4} fill={theme.sub} fontSize={7} fontFamily={font.mono} textAnchor="end">
                        {lastSnapDate}
                    </SvgText>
                )}
            </Svg>
        </View>
    );
}

const GRAPH_FILTER_OPTIONS: { label: string; value: 3 | 5 | 10 | null }[] = [
    {label: 'Last 3', value: 3},
    {label: 'Last 5', value: 5},
    {label: 'Last 10', value: 10},
    {label: 'All', value: null},
];

// ─────────────────────────────────────────────
// CustomStickerContent
// ─────────────────────────────────────────────
function CustomStickerContent({el}: { el: CustomStickerElement }) {
    const theme = STICKER_THEMES[el.themeIndex % STICKER_THEMES.length];
    const s = el.snapshot;
    const chipCounts = Array.isArray(s.chip_counts) ? s.chip_counts : [];
    const activeChips = chipCounts.filter(c => c.count > 0).sort((a, b) => b.value - a.value);
    const surface = {backgroundColor: theme.bg, borderColor: theme.border};
    const overline = [type.overline, {color: theme.sub, marginBottom: 4}];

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

        const showPlayers = items.includes('players') && s.players_remaining != null;
        const showAvg = items.includes('avgstack') && avgStack != null;
        const hasLeft = showStack || (showBB && bbs != null);
        const hasRight = showPlayers || showAvg;

        return (
            <View style={[stickerStyles.strip, surface]}>
                {hasLeft && (
                    <View style={{gap: 2}}>
                        {showStack ? (
                            <>
                                <View style={{flexDirection: 'row', alignItems: 'baseline', gap: 6}}>
                                    <Text style={[type.numL, {color: theme.text}]}>{formatNumber(s.total_value)}</Text>
                                    {showBB && bbs != null && (
                                        <Text style={[type.numS, {color: theme.sub}]}>/ {formatNumber(bbs)} BBs</Text>
                                    )}
                                </View>
                                {diff != null && pct != null && (
                                    <Text style={[type.numS, {color: isUp ? theme.up : theme.down}]}>
                                        {isUp ? '▲' : '▼'} {formatNumber(Math.abs(diff))}{'  '}{isUp ? '+' : ''}{pct.toFixed(1)}%
                                    </Text>
                                )}
                            </>
                        ) : (
                            <Text style={[type.numL, {color: theme.text}]}>{formatNumber(bbs!)} BBs</Text>
                        )}
                    </View>
                )}

                {hasLeft && hasRight && (
                    <View style={[stickerStyles.stripDivider, {backgroundColor: theme.id === 'white' ? 'rgba(11,14,12,0.14)' : color.borderStrong}]}/>
                )}

                {hasRight && (
                    <View style={{gap: 2}}>
                        {showPlayers && (
                            <Text style={[type.labelS, {color: theme.text}]}>
                                {formatNumber(s.players_remaining!)}
                                {s.total_players != null ? ` / ${formatNumber(s.total_players)}` : ''} left
                            </Text>
                        )}
                        {showAvg && (
                            <Text style={[type.numS, {color: theme.sub}]}>Avg stack: {abbreviate(avgStack!)}</Text>
                        )}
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

    if (el.stickerType === 'event') {
        const topItems = el.topItems ?? ['eventname', 'datetime'];
        const showName = topItems.includes('eventname');
        const showDT = topItems.includes('datetime');
        return (
            <View style={[stickerStyles.eventCard, surface]}>
                {showName && (
                    <Text style={[type.titleM, {color: theme.text, textAlign: 'center'}]} numberOfLines={2}>{s.event.name}</Text>
                )}
                {showDT && (
                    <Text style={[type.numS, {color: theme.sub}]}>
                        {formatDate(s.created_at)} · {formatTime(s.created_at)}
                    </Text>
                )}
            </View>
        );
    }

    return (
        <View style={[stickerStyles.card, surface, el.stickerType === 'notes' && {alignItems: 'center'}]}>
            {el.stickerType === 'stack' && (
                <>
                    <Text style={overline}>Stack</Text>
                    <Text style={[type.numL, {color: theme.text}]}>{formatNumber(s.total_value)}</Text>
                </>
            )}
            {el.stickerType === 'bigblind' && s.big_blind != null && (
                <>
                    <Text style={overline}>Big blind</Text>
                    <Text style={[type.numM, {color: theme.text}]}>{formatNumber(s.big_blind)}</Text>
                    <Text style={[type.numS, {color: theme.sub, marginTop: 2}]}>{formatNumber(Math.round(s.total_value / s.big_blind))} BBs</Text>
                </>
            )}
            {el.stickerType === 'chips' && (
                <>
                    <Text style={overline}>Chip breakdown</Text>
                    {activeChips.slice(0, 4).map(chip => {
                        const chipHex = el.colorMap[chip.chip_id];
                        return (
                            <View key={chip.chip_id} style={stickerStyles.chipRow}>
                                {chipHex && <PokerChip base={chipHex} size={14}/>}
                                <Text style={[type.numS, {color: theme.text}]}>{formatNumber(chip.value)}</Text>
                                <Text style={[type.numS, {color: theme.sub}]}>×{chip.count}</Text>
                            </View>
                        );
                    })}
                </>
            )}
            {el.stickerType === 'notes' && s.notes && (
                <Text style={[type.bodyM, {color: theme.text, textAlign: 'center'}]} numberOfLines={3}>
                    {s.notes}
                </Text>
            )}
            {el.stickerType === 'datetime' && (
                <>
                    <Text style={overline}>Time</Text>
                    <Text style={[type.numM, {color: theme.text}]}>{formatTime(s.created_at)}</Text>
                    <Text style={[type.numS, {color: theme.sub, marginTop: 2}]}>{formatDate(s.created_at)}</Text>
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
        <Animated.View style={[styles.trashZone, {opacity}]}>
            <ExpoLinearGradient
                pointerEvents="none"
                colors={['rgba(255,107,94,0)', active ? 'rgba(255,107,94,0.32)' : 'rgba(255,107,94,0.16)']}
                style={styles.trashGlow}
            />
            <Animated.View style={{alignItems: 'center', gap: 8, transform: [{scale}]}}>
                <View style={[styles.trashCircle, active && styles.trashCircleActive]}>
                    <Icon name="trash" size={24} color={color.text}/>
                </View>
                <Text style={[type.labelS, {color: color.text}]}>Drop to delete</Text>
            </Animated.View>
        </Animated.View>
    );
}

// ─────────────────────────────────────────────
// ChromeButton — round glass / lime buttons over the photo
// ─────────────────────────────────────────────
function ChromeButton({icon, onPress, label, lime = false, disabled = false, loading = false}: {
    icon: IconName; onPress: () => void; label: string; lime?: boolean; disabled?: boolean; loading?: boolean;
}) {
    const pressAnim = useRef(new Animated.Value(1)).current;
    const size = lime ? 56 : 44;
    const fg = lime ? color.onAccent : color.text;
    const handlePressIn = () => {
        if (disabled) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {toValue: 0.92, useNativeDriver: true, speed: 40, bounciness: 0}).start();
    };
    const handlePressOut = () => {
        Animated.spring(pressAnim, {toValue: 1, useNativeDriver: true, speed: 30, bounciness: 4}).start();
    };
    return (
        <Animated.View style={[{transform: [{scale: pressAnim}]}, disabled && {opacity: 0.35}]}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                style={[styles.chromeBtn, {width: size, height: size}, lime ? styles.chromeBtnLime : styles.chromeBtnGlass]}
                onPress={onPress} onPressIn={handlePressIn} onPressOut={handlePressOut} disabled={disabled}
            >
                {loading
                    ? <ActivityIndicator size="small" color={fg}/>
                    : <Icon name={icon} size={lime ? 24 : 20} color={fg}/>
                }
            </Pressable>
        </Animated.View>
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
// Sheet pieces
// ─────────────────────────────────────────────

/** Emoji + label toggle in the Chips Story sheet: lime when on, raised when off. */
function StickerToggle({icon, label, active, onPress}: { icon: string; label: string; active: boolean; onPress: () => void }) {
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityState={{selected: active}}
            style={({pressed}) => [sheetStyles.toggle, active ? sheetStyles.toggleOn : sheetStyles.toggleOff, pressed && {opacity: 0.85}]}
        >
            <Text style={type.labelM}>{icon}</Text>
            <Text style={[type.labelM, {color: active ? color.onAccent : color.text}]}>{label}</Text>
        </Pressable>
    );
}

/** Small capsule choice (range, hashtags): light fill when selected. */
function SmallPill({label, active, onPress}: { label: string; active: boolean; onPress: () => void }) {
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityState={{selected: active}}
            style={({pressed}) => [sheetStyles.pill, active ? sheetStyles.pillOn : sheetStyles.pillOff, pressed && {opacity: 0.8}]}
        >
            <Text style={[type.labelS, {color: active ? color.onAccent : color.textSecondary}]}>{label}</Text>
        </Pressable>
    );
}

// ─────────────────────────────────────────────
// ChipsStoryModal
// ─────────────────────────────────────────────
function ChipsStoryModal({snapshot, elements, onCustomSticker, onToggleStatsItem, onToggleTopItem, onStackGraphFilter, stackGraphFilter, onClose}: {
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
    const insets = useSafeAreaInsets();

    const statsStrip = elements.find(el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'statsstrip') as (CustomStickerElement & ElementPosition) | undefined;
    const activeStatsItems: StatsItem[] = statsStrip?.statsItems ?? ['stack', 'bigblind'];
    const hasStackGraph = elements.some(el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'stackgraph');
    const eventEl = elements.find(el => el.type === 'custom' && (el as CustomStickerElement).stickerType === 'event') as (CustomStickerElement & ElementPosition) | undefined;
    const activeTopItems: TopItem[] = eventEl?.topItems ?? ['eventname', 'datetime'];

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
        <Pressable style={sheetStyles.backdrop} onPress={close}>
            <Animated.View style={[sheetStyles.sheet, {maxHeight: H * 0.82, transform: [{translateY: slideAnim}]}]}>
                <Pressable>
                    <SheetGrabber style={{marginBottom: 18}}/>
                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{gap: 18, paddingBottom: insets.bottom + 24}}>
                        <Text style={type.titleL}>Chips Story stickers</Text>

                        <View style={sheetStyles.group}>
                            <Text style={sheetStyles.groupLabel}>Event card</Text>
                            <View style={sheetStyles.wrap}>
                                {ALL_TOP_ITEMS.map(item => (
                                    <StickerToggle
                                        key={item.type}
                                        icon={item.icon}
                                        label={item.label}
                                        active={activeTopItems.includes(item.type)}
                                        onPress={() => onToggleTopItem(item.type)}
                                    />
                                ))}
                            </View>
                        </View>

                        <View style={sheetStyles.group}>
                            <Text style={sheetStyles.groupLabel}>Stats strip</Text>
                            <View style={sheetStyles.wrap}>
                                {ALL_STATS_ITEMS.filter(i => {
                                    if (i.type === 'bigblind') return snapshot.big_blind != null;
                                    if (i.type === 'players') return snapshot.players_remaining != null;
                                    if (i.type === 'avgstack') return (
                                        snapshot.players_remaining != null &&
                                        snapshot.total_players != null &&
                                        snapshot.event.starting_stack != null
                                    );
                                    return true;
                                }).map(item => (
                                    <StickerToggle
                                        key={item.type}
                                        icon={item.icon}
                                        label={item.label}
                                        active={activeStatsItems.includes(item.type)}
                                        onPress={() => onToggleStatsItem(item.type)}
                                    />
                                ))}
                            </View>
                        </View>

                        <View style={sheetStyles.group}>
                            <Text style={sheetStyles.groupLabel}>Add to story</Text>
                            <View style={sheetStyles.wrap}>
                                {availableStickers
                                    .filter(cs => cs.type !== 'statsstrip' && cs.type !== 'stack' && cs.type !== 'bigblind' && cs.type !== 'datetime' && cs.type !== 'event')
                                    .map(cs => (
                                        <StickerToggle
                                            key={cs.type}
                                            icon={cs.icon}
                                            label={`+ ${cs.label}`}
                                            active={false}
                                            onPress={() => { onCustomSticker(cs.type); close(); }}
                                        />
                                    ))
                                }
                            </View>
                        </View>

                        {hasStackGraph && (
                            <View style={sheetStyles.group}>
                                <Text style={sheetStyles.groupLabel}>Stack graph · range</Text>
                                <View style={sheetStyles.wrap}>
                                    {GRAPH_FILTER_OPTIONS.map(opt => (
                                        <SmallPill
                                            key={String(opt.value)}
                                            label={opt.label}
                                            active={opt.value === stackGraphFilter}
                                            onPress={() => {
                                                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                                onStackGraphFilter(opt.value);
                                            }}
                                        />
                                    ))}
                                </View>
                            </View>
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
// Heights of everything in the GIF sheet except the GIPHY grid, so the grid
// can take the rest of a fixed-height sheet.
const GIF_SHEET_FIXED = 10 + 5 + 18 + 14 + 12 + 42 + 16 + 48 + 12 + 34 + 12 + 12 + 14 + 24;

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
    const GIPHY_HEIGHT = SHEET_HEIGHT - GIF_SHEET_FIXED;

    return (
        <Pressable style={sheetStyles.backdrop} onPress={close}>
            <Animated.View style={[
                sheetStyles.sheet,
                {height: SHEET_HEIGHT, transform: [{translateY: slideAnim}, {translateY: keyboardHeight > 0 ? -keyboardHeight : 0}]},
            ]}>
                <Pressable>
                    <SheetGrabber style={{marginBottom: 18}}/>

                    <Text style={[sheetStyles.groupLabel, {marginBottom: 12}]}>Poker emojis</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}
                                style={{marginHorizontal: -20, marginBottom: 16, flexGrow: 0}}
                                contentContainerStyle={{paddingHorizontal: 20, gap: 6}}>
                        {POKER_EMOJIS.map((emoji) => (
                            <Pressable key={emoji} style={sheetStyles.emojiBtn} onPress={() => { onEmojiSelect(emoji); close(); }}>
                                <Text style={sheetStyles.emojiText}>{emoji}</Text>
                            </Pressable>
                        ))}
                    </ScrollView>

                    <View style={sheetStyles.search}>
                        <Icon name="search" size={18} color={color.textTertiary}/>
                        <TextInput
                            style={[type.bodyL, sheetStyles.searchInput]}
                            placeholder="Search stickers…"
                            placeholderTextColor={color.textTertiary}
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                            selectionColor={color.lime}
                            returnKeyType="search"
                        />
                        {searchQuery.length > 0 && (
                            <Pressable onPress={() => setSearchQuery('')} hitSlop={10} accessibilityLabel="Clear search">
                                <Icon name="close" size={16} color={color.textTertiary}/>
                            </Pressable>
                        )}
                    </View>

                    {searchQuery.length === 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}
                                    style={{marginHorizontal: -20, marginBottom: 12, flexGrow: 0}}
                                    contentContainerStyle={{paddingHorizontal: 20, gap: 6}}>
                            {POKER_TAGS.map(t => (
                                <SmallPill key={t} label={`#${t}`} active={activeTag === t} onPress={() => setActiveTag(t)}/>
                            ))}
                        </ScrollView>
                    )}

                    <GiphyGridView
                        content={giphyContent}
                        cellPadding={6}
                        style={{height: GIPHY_HEIGHT}}
                        onMediaSelect={(e) => { onGiphySticker(e.nativeEvent.media); close(); }}
                        theme={GiphyThemePreset.Dark}
                    />
                    <Text style={[sheetStyles.groupLabel, {marginTop: 12}]}>Powered by GIPHY</Text>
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

const ALIGN_ICONS: Record<'left' | 'center' | 'right', IconName> = {
    left: 'align-left',
    center: 'align-center',
    right: 'align-right',
};

/** Round 44pt button in the text editor's toolbar: light fill when on. */
function ToolButton({active, onPress, label, children}: {
    active: boolean; onPress: () => void; label: string; children: React.ReactNode;
}) {
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{selected: active}}
            style={[teStyles.toolButton, active ? teStyles.toolButtonOn : teStyles.toolButtonOff]}
        >
            {children}
        </Pressable>
    );
}

function TextEditorOverlay({onDone, onCancel, initial}: {
    onDone: (el: TextElementData) => void;
    onCancel: () => void;
    initial?: TextElementData;
}) {
    const inputRef = useRef<TextInput>(null);
    const insets = useSafeAreaInsets();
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
    const textColor = TEXT_COLORS[colorIdx];
    const bgColor = textColor + '33';
    const textFont = FONTS[fontIdx];

    function togglePanel(mode: ToolbarMode) {
        setActivePanel(prev => prev === mode ? 'none' : mode);
    }

    function handleDone() {
        if (text.trim()) onDone({text, color: textColor, fontIndex: fontIdx, align, hasBackground, italic});
    }

    function handleBackdropPress() {
        if (text.trim()) onDone({text, color: textColor, fontIndex: fontIdx, align, hasBackground, italic});
        else onCancel();
    }

    const toolbarBottom = keyboardHeight + 12;
    const inputBottom = toolbarBottom + 160;
    const fg = (on: boolean) => (on ? color.onAccent : color.text);

    return (
        <View style={teStyles.overlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropPress}/>
            <View style={[teStyles.topRow, {top: insets.top + 4}]}>
                <Pressable onPress={onCancel} hitSlop={12} accessibilityRole="button">
                    <Text style={[type.titleM, {color: color.textSecondary}]}>Cancel</Text>
                </Pressable>
                <Pressable onPress={handleDone} style={teStyles.doneBtn} accessibilityRole="button">
                    <Text style={[type.labelM, {color: color.onAccent}]}>Done</Text>
                </Pressable>
            </View>

            <View style={[teStyles.inputWrapper, {bottom: inputBottom}]} pointerEvents="box-none">
                <TextInput
                    ref={inputRef} value={text} onChangeText={setText} multiline autoFocus textAlign={align}
                    placeholder="Tap to type…" placeholderTextColor="rgba(242,241,234,0.3)" selectionColor={color.lime}
                    style={[
                        teStyles.input, {color: textColor, textAlign: align, fontStyle: italic ? 'italic' : 'normal'},
                        textFont.family ? {fontFamily: textFont.family} : {}, {fontWeight: textFont.weight},
                        hasBackground && {backgroundColor: bgColor, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6},
                    ]}
                />
            </View>

            <View style={[teStyles.toolbar, {bottom: toolbarBottom}]}>
                <View style={teStyles.primaryRow}>
                    <ToolButton label="Font" active={activePanel === 'font'} onPress={() => togglePanel('font')}>
                        <Text style={[teStyles.toolGlyph, textFont.family ? {fontFamily: textFont.family} : {}, {fontWeight: textFont.weight, color: fg(activePanel === 'font')}]}>
                            Aa
                        </Text>
                    </ToolButton>
                    <ToolButton label="Colour" active={activePanel === 'color'} onPress={() => togglePanel('color')}>
                        <View style={[teStyles.colorDot, {backgroundColor: textColor}]}/>
                    </ToolButton>
                    <ToolButton label="Italic" active={italic} onPress={() => setItalic(v => !v)}>
                        <Text style={[teStyles.italicGlyph, {color: fg(italic)}]}>I</Text>
                    </ToolButton>
                    <ToolButton label="Alignment" active={activePanel === 'align'} onPress={() => togglePanel('align')}>
                        <Icon name={ALIGN_ICONS[align]} size={18} color={fg(activePanel === 'align')}/>
                    </ToolButton>
                    <ToolButton label="Background" active={hasBackground} onPress={() => setHasBg(v => !v)}>
                        <Text style={[teStyles.toolGlyph, {color: fg(hasBackground)}]}>A</Text>
                    </ToolButton>
                </View>

                {activePanel === 'color' && (
                    <View style={teStyles.colorPanel}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
                                    contentContainerStyle={teStyles.colorRow}>
                            {TEXT_COLORS.map((c, i) => (
                                <Pressable key={c} onPress={() => setColorIdx(i)} accessibilityLabel={`Colour ${c}`}
                                           style={[teStyles.colorSwatch, {backgroundColor: c}, i === colorIdx && teStyles.colorSwatchActive]}/>
                            ))}
                        </ScrollView>
                    </View>
                )}
                {activePanel === 'font' && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
                                contentContainerStyle={teStyles.panelRow}>
                        {FONTS.map((f, i) => (
                            <Pressable key={f.id} onPress={() => setFontIdx(i)}
                                       style={[teStyles.fontPill, i === fontIdx ? teStyles.toolButtonOn : teStyles.toolButtonOff]}>
                                <Text style={[teStyles.fontPillText, f.family ? {fontFamily: f.family} : {}, {fontWeight: f.weight, color: fg(i === fontIdx)}]}>
                                    {f.label}
                                </Text>
                            </Pressable>
                        ))}
                    </ScrollView>
                )}
                {activePanel === 'align' && (
                    <View style={teStyles.alignRow}>
                        {(['left', 'center', 'right'] as const).map(a => (
                            <ToolButton key={a} label={`Align ${a}`} active={align === a} onPress={() => setAlign(a)}>
                                <Icon name={ALIGN_ICONS[a]} size={18} color={fg(align === a)}/>
                            </ToolButton>
                        ))}
                    </View>
                )}
            </View>
        </View>
    );
}

function SharingOverlay({message, progress, detail}: { message: string; progress: number | null; detail?: string }) {
    return (
        <View style={styles.sharingOverlay}>
            <View style={styles.sharingCard}>
                <ActivityIndicator color={color.lime} size="large" style={{height: 56}}/>
                <Text style={[type.titleM, {textAlign: 'center'}]}>{message}</Text>
                {progress != null && (
                    <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, {width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`}]}/>
                    </View>
                )}
                {detail ? <Text style={[type.bodyS, {color: color.textTertiary, textAlign: 'center'}]}>{detail}</Text> : null}
            </View>
        </View>
    );
}

// ─────────────────────────────────────────────
// Main Screen
// ─────────────────────────────────────────────
export default function SnapshotDetailScreen() {
    const {snapshotId, snapshotIds, sheet} = useLocalSearchParams<{ snapshotId: string; snapshotIds?: string; sheet?: string }>();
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
    const [shareProgress, setShareProgress] = useState<number | null>(null);
    const [currentIndex, setCurrentIndex] = useState(initialIndex);
    const [showShareModal, setShowShareModal] = useState(false);
    const [elements, setElements] = useState<AnyElement[]>([]);
    const [showTextEditor, setShowTextEditor] = useState(false);
    const [textEditorSeed, setTextEditorSeed] = useState<TextElementData | undefined>(undefined);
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
        if (SCREENSHOT_MODE) return;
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
        if (SCREENSHOT_MODE) return null;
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
                        // Screenshot builds show the full strip, as in the store screenshots.
                        statsItems: SCREENSHOT_MODE ? ['stack', 'bigblind', 'players', 'avgstack'] : ['stack', 'bigblind'],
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
        setTextEditorSeed(undefined);
    }

    function handleTextEditorCancel() {
        setEditingTextId(null);
        setShowTextEditor(false);
        setTextEditorSeed(undefined);
    }

    /** Screenshot builds: `&sheet=` opens one of the editor's sheets or overlays. */
    function openScreenshotSheet(which: string | undefined) {
        if (which === 'stickers') setShowChipsModal(true);
        else if (which === 'gifs') setShowGifModal(true);
        else if (which === 'share') openShareModal();
        else if (which === 'text') {
            setTextEditorSeed({text: 'Final table,\nbaby 🔥', color: '#D4E815', fontIndex: 0, align: 'center', hasBackground: false, italic: false});
            setShowTextEditor(true);
        } else if (which === 'export') {
            setSharing(true);
            setSharingMessage('Stacking your chips… 🪙');
            setShareProgress(0.6);
        }
    }

    useEffect(() => {
        async function load() {
            if (SCREENSHOT_MODE) {
                const ordered = ids.map(id => demoSnapshotDetail(demoSnapshot(id)));
                setSnapshots(ordered);
                setFullEventHistory(DEMO_SNAPSHOTS.map(s => ({total_value: s.total_value, created_at: s.created_at})));
                setPrevValues(Object.fromEntries(ordered.map(s => {
                    const i = DEMO_SNAPSHOTS.findIndex(d => d.id === s.id);
                    return [s.id, i > 0 ? DEMO_SNAPSHOTS[i - 1].total_value : null];
                })));
                setLoading(false);
                openScreenshotSheet(sheet);
                return;
            }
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
                    .map(id => (data as unknown as SnapshotDetail[]).find(s => s.id === id))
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
        if (SCREENSHOT_MODE) {
            setShowShareModal(false);
            return;
        }
        try {
            setSharing(true);
            setShowShareModal(false);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

            if (!compositeRef.current) return;

            const needsVideo = hasAnimatedContent(elements);

            if (needsVideo) {
                setSharingMessage('Dealing your cards… 🃏');
                setShareProgress(0);
                const videoPath = await captureCanvasAsVideo(compositeRef.current, p => setShareProgress(p * 0.85));

                setSharingMessage('Stacking your chips… 🪙');
                setShareProgress(0.92);
                const {status} = await MediaLibrary.requestPermissionsAsync();
                if (status === 'granted') {
                    const saveUri = videoPath.startsWith('file://') ? videoPath : `file://${videoPath}`;
                    await MediaLibrary.saveToLibraryAsync(saveUri);
                }

                analytics.track('snapshot_shared', {type: 'video', target: target.name});
                setSharingMessage('Going all in… 🚀');
                setShareProgress(1);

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
            setShareProgress(null);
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

    const closeButton = (
        <View style={[styles.topLeft, {top: insets.top + 4}]}>
            <ChromeButton icon="close" label="Close" onPress={() => router.back()}/>
        </View>
    );

    if (loading) return (
        <View style={[styles.container, styles.centered]}>
            <ActivityIndicator color={color.lime}/>
            {closeButton}
        </View>
    );
    if (error || snapshots.length === 0) return (
        <View style={[styles.container, styles.centered]}>
            <StatePanel kind="error" title="Something went wrong" body={error ?? 'Snapshot not found.'}/>
            {closeButton}
        </View>
    );

    const currentSnapshot = snapshots[currentIndex];
    const colorMap = Object.fromEntries((currentSnapshot.event.event_chips ?? []).map(c => [c.id, c.color]));
    const bottomY = Math.max(insets.bottom, 18) + 2;
    const isEditorOpen = showTextEditor || editingTextId !== null || showChipsModal || showGifModal;
    const animated = hasAnimatedContent(elements);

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
                            <Text style={[type.labelS, {color: color.lime}]}>Chips Story</Text>
                        </View>
                    </View>
                </Pressable>

                {elements.map(el => {
                    const ix = el.savedX ?? el.defaultX ?? W / 2 - 100;
                    const iy = el.savedY ?? el.defaultY ?? H / 2 - 40;
                    const iScale = el.savedScale ?? 1;
                    const iRotation = el.savedRotation ?? 0;

                    if (el.type === 'text') {
                        const elFont = FONTS[el.fontIndex];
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
                                    elFont.family ? {fontFamily: elFont.family} : {},
                                    {fontWeight: elFont.weight},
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
            <Animated.View style={[styles.topLeft, {top: insets.top + 4, opacity: barOpacity}]}>
                <ChromeButton icon="close" label="Close" onPress={() => router.back()}/>
            </Animated.View>

            {!isEditorOpen && (
                <Animated.View style={[styles.editorToolbar, {top: H / 2 - 126, opacity: barOpacity}]}>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowTextEditor(true)}
                               accessibilityRole="button" accessibilityLabel="Add text">
                        <Text style={type.labelL}>Aa</Text>
                    </Pressable>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowChipsModal(true)}
                               accessibilityRole="button" accessibilityLabel="Chips Story stickers">
                        <BrandChip size={26}/>
                    </Pressable>
                    <Pressable style={styles.toolbarBtn} onPress={() => setShowGifModal(true)}
                               accessibilityRole="button" accessibilityLabel="GIFs and emoji">
                        <Text style={type.labelS}>GIF</Text>
                    </Pressable>
                </Animated.View>
            )}

            <TrashZone visible={trashVisible} active={trashActive}/>

            <Animated.View style={[styles.bottomBar, {bottom: bottomY, opacity: barOpacity}]}>
                <View style={[styles.zone, styles.zoneLeft]}/>
                <View style={[styles.zone, styles.zoneCenter]}>
                    <ChromeButton icon="share" label="Share" onPress={openShareModal} lime loading={sharing}/>
                </View>
                <View style={[styles.zone, styles.zoneRight]}>
                    {ids.length > 1 && (
                        <>
                            <ChromeButton icon="chevron-left" label="Previous snapshot" onPress={() => setCurrentIndex(i => i - 1)} disabled={currentIndex === 0}/>
                            <ChromeButton icon="chevron-right" label="Next snapshot" onPress={() => setCurrentIndex(i => i + 1)} disabled={currentIndex === ids.length - 1}/>
                        </>
                    )}
                </View>
            </Animated.View>

            {(showTextEditor || editingTextId !== null) && (
                <TextEditorOverlay
                    initial={getEditingTextData() ?? textEditorSeed}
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
                <Pressable style={sheetStyles.backdrop} onPress={closeShareModal}>
                    <Animated.View style={[sheetStyles.sheet, {paddingBottom: insets.bottom + 24}, {
                        transform: [{translateY: shareModalAnim.interpolate({inputRange: [0, 1], outputRange: [400, 0]})}],
                        opacity: shareModalAnim.interpolate({inputRange: [0, 0.5, 1], outputRange: [0, 1, 1]}),
                    }]}>
                        <View style={{gap: 18}}>
                            <SheetGrabber/>
                            <Text style={type.titleL}>Share to</Text>
                            <View style={sheetStyles.shareRow}>
                                {SHARE_TARGETS.filter(target => {
                                    if (Platform.OS === 'android') return !target.isStories;
                                    return true;
                                }).map(target => (
                                    <Pressable key={target.name} style={sheetStyles.shareTarget} onPress={() => handleShareTo(target)}
                                               accessibilityRole="button" accessibilityLabel={`Share to ${target.name}`}>
                                        <ExpoLinearGradient
                                            colors={target.gradient}
                                            start={{x: 0, y: 0}}
                                            end={{x: 1, y: 1}}
                                            style={sheetStyles.shareTile}
                                        >
                                            <Icon name={target.icon} size={28} color="#FFFFFF"/>
                                        </ExpoLinearGradient>
                                        <Text style={type.labelS}>{target.label}</Text>
                                        {target.isStories && animated
                                            ? <Badge label="Video" tone="solid"/>
                                            : <View style={{height: 22}}/>}
                                    </Pressable>
                                ))}
                            </View>
                            <Text style={[type.bodyS, {color: color.textTertiary}]}>
                                Your story is also saved to your photo library. Stickers with GIFs export as a {VIDEO_DURATION_MS / 1000}-second video.
                            </Text>
                        </View>
                    </Animated.View>
                </Pressable>
            )}

            {sharing && sharingMessage.length > 0 && (
                <SharingOverlay
                    message={sharingMessage}
                    progress={shareProgress}
                    detail={shareProgress != null ? `Rendering a ${VIDEO_DURATION_MS / 1000}s video` : undefined}
                />
            )}

        </GestureHandlerRootView>
    );
}

// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────
const stickerStyles = StyleSheet.create({
    eventCard: {
        alignItems: 'center', gap: 4, maxWidth: W - 48,
        paddingHorizontal: 18, paddingVertical: 12, borderRadius: 18, borderWidth: 1,
    },
    strip: {
        flexDirection: 'row', alignItems: 'center', gap: 16,
        paddingHorizontal: 18, paddingVertical: 12, borderRadius: 18, borderWidth: 1,
    },
    stripDivider: {width: 1, height: 40},
    card: {
        alignItems: 'flex-start', minWidth: 120, maxWidth: 240,
        padding: 14, borderRadius: 18, borderWidth: 1,
    },
    chipRow: {flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4},
    graph: {borderRadius: 18, borderWidth: 1, overflow: 'hidden'},
});

const sheetStyles = StyleSheet.create({
    backdrop: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end',
    },
    sheet: {
        backgroundColor: color.surface,
        borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        borderWidth: 1, borderBottomWidth: 0, borderColor: color.borderSubtle,
        paddingTop: 10, paddingHorizontal: 20,
    },
    group: {gap: 10},
    groupLabel: {...type.overline, color: color.textTertiary},
    wrap: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
    toggle: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingLeft: 12, paddingRight: 14, paddingVertical: 8, borderRadius: radius.full,
    },
    toggleOn: {backgroundColor: color.lime},
    toggleOff: {backgroundColor: color.raised, borderWidth: 1, borderColor: color.borderStrong},
    pill: {height: 34, paddingHorizontal: 14, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center'},
    pillOn: {backgroundColor: color.text},
    pillOff: {backgroundColor: color.raised, borderWidth: 1, borderColor: color.borderSubtle},
    emojiBtn: {width: 42, height: 42, borderRadius: 12, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center'},
    emojiText: {fontSize: 22},
    search: {
        flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, marginBottom: 12,
        paddingHorizontal: 14, borderRadius: radius.md,
        backgroundColor: color.sunken, borderWidth: 1, borderColor: color.borderStrong,
    },
    searchInput: {flex: 1, padding: 0},
    shareRow: {flexDirection: 'row', justifyContent: 'space-between'},
    shareTarget: {alignItems: 'center', gap: 8},
    shareTile: {width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center'},
});

const teStyles = StyleSheet.create({
    overlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.80)'},
    topRow: {
        position: 'absolute', left: 0, right: 0, height: 44, zIndex: 10,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20,
    },
    doneBtn: {backgroundColor: color.lime, borderRadius: radius.full, paddingHorizontal: 16, paddingVertical: 8},
    inputWrapper: {position: 'absolute', top: 100, left: 24, right: 24, alignItems: 'center', justifyContent: 'center'},
    input: {fontSize: 32, fontWeight: '800', textAlign: 'center', minWidth: 80, maxWidth: '100%'},
    toolbar: {position: 'absolute', left: 16, right: 16, gap: 12, alignItems: 'center'},
    primaryRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
    toolButton: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
    toolButtonOn: {backgroundColor: color.text, borderWidth: 1, borderColor: color.text},
    toolButtonOff: {backgroundColor: color.overlay, borderWidth: 1, borderColor: color.borderStrong},
    toolGlyph: {fontFamily: font.sansSemiBold, fontSize: 17, lineHeight: 22},
    italicGlyph: {fontFamily: font.serifItalic, fontSize: 22, lineHeight: 26},
    colorDot: {width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: 'rgba(242,241,234,0.5)'},
    colorPanel: {
        height: 50, borderRadius: radius.full, justifyContent: 'center',
        backgroundColor: color.overlay, borderWidth: 1, borderColor: color.borderStrong,
    },
    colorRow: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8},
    colorSwatch: {width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: 'rgba(242,241,234,0.18)'},
    colorSwatchActive: {borderColor: color.text, transform: [{scale: 1.12}]},
    panelRow: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, gap: 8},
    fontPill: {height: 36, paddingHorizontal: 14, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center'},
    fontPillText: {fontSize: 15},
    alignRow: {flexDirection: 'row', gap: 10},
});

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.canvas},
    centered: {alignItems: 'center', justifyContent: 'center'},
    canvas: {position: 'absolute', top: 0, left: 0, width: W, height: H},
    draggable: {position: 'absolute'},
    topLeft: {position: 'absolute', left: 16},
    snapLineV: {position: 'absolute', left: W / 2, top: 0, width: 1, height: H, backgroundColor: color.lime, opacity: 0.85},
    snapLineH: {position: 'absolute', top: H / 2, left: 0, width: W, height: 1, backgroundColor: color.lime, opacity: 0.85},

    editorToolbar: {position: 'absolute', right: 16, gap: 12, alignItems: 'center'},
    toolbarBtn: {
        width: 48, height: 48, borderRadius: 24,
        backgroundColor: color.overlay, borderWidth: 1,
        borderColor: color.borderStrong, alignItems: 'center', justifyContent: 'center',
    },

    trashZone: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        height: TRASH_ZONE_HEIGHT, alignItems: 'center', justifyContent: 'center',
    },
    trashGlow: {position: 'absolute', left: 0, right: 0, bottom: 0, height: TRASH_ZONE_HEIGHT + 90},
    trashCircle: {
        width: 56, height: 56, borderRadius: 28,
        backgroundColor: 'rgba(255,107,94,0.55)', borderWidth: 1, borderColor: color.negative,
        alignItems: 'center', justifyContent: 'center',
    },
    trashCircleActive: {backgroundColor: color.negative, transform: [{scale: 1.12}]},

    bottomBar: {position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16},
    zone: {width: (W - 32) / 3, alignItems: 'center', flexDirection: 'row'},
    zoneLeft: {justifyContent: 'flex-start'},
    zoneCenter: {justifyContent: 'center', gap: 10},
    zoneRight: {justifyContent: 'flex-end', gap: 8},

    chromeBtn: {borderRadius: 999, alignItems: 'center', justifyContent: 'center'},
    chromeBtnGlass: {backgroundColor: color.overlay, borderWidth: 1, borderColor: color.borderStrong},
    chromeBtnLime: {
        backgroundColor: color.lime,
        shadowColor: color.lime, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: {width: 0, height: 8},
    },

    watermarkFixed: {position: 'absolute', right: 16, bottom: 96},
    watermark: {
        backgroundColor: color.overlay, borderRadius: radius.full, borderWidth: 1, borderColor: color.borderStrong,
        paddingHorizontal: 10, paddingVertical: 4,
    },

    sharingOverlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center'},
    sharingCard: {
        width: 278, backgroundColor: color.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: color.borderSubtle,
        paddingHorizontal: 28, paddingTop: 28, paddingBottom: 26, alignItems: 'center', gap: 14,
    },
    progressTrack: {width: 220, height: 6, borderRadius: 3, backgroundColor: color.borderStrong, overflow: 'hidden'},
    progressFill: {height: 6, borderRadius: 3, backgroundColor: color.lime},
});
