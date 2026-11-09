// components/editor/sheets.tsx
//
// The editor's bottom sheets, in the app theme:
//   StickersSheet — Figma "v2 · Editor — stickers": Stats · Event · Chips · Hands · Badges, theme row
//   GifSheet      — "— GIFs": search, poker tags, GIPHY grid
//   MediaSheet    — the event's stack photos and the photo library
//   ReadySheet    — "— share to": saved to Photos, targets, watermark and format
//   RenderingOverlay — "— exporting video": progress ring over the canvas

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Dimensions, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { GiphyContent, GiphyContentType, GiphyGridView, GiphyThemePreset, type GiphyMedia } from '@giphy/react-native-sdk';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Pill, SheetGrabber } from '@/components/cs/layout';
// `t` is the theme's type scale here, so the catalogue goes by `tr`.
import { formatNumber, t as tr } from '@/lib/i18n';
import { BADGES, FORMAT_LABEL, STICKER_THEMES, sticker, type Format, type StickerEl, type StickerKind, type StickerTheme } from './model';
import { SKINS, StickerLayer } from './stickers';
import { SHARE_TARGETS, VIDEO_SECONDS, type Rendered, type ShareTarget } from './export';
import type { EditorData, EditorSnap } from './data';

const H = Dimensions.get('window').height;

export function Sheet({ title, onClose, children, height }: { title?: string; onClose: () => void; children: React.ReactNode; height?: number }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const y = useRef(new Animated.Value(H)).current;
    useEffect(() => {
        Animated.timing(y, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }, [y]);
    const close = () => Animated.timing(y, { toValue: H, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(onClose);
    // The backdrop fades with the slide rather than appearing whole ahead of the sheet (cs/sheet-modal).
    const dim = y.interpolate({ inputRange: [0, H], outputRange: [1, 0], extrapolate: 'clamp' });
    return (
        <View style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay, opacity: dim }]}>
                <Pressable style={StyleSheet.absoluteFill} onPress={close} />
            </Animated.View>
            <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + 16, height, transform: [{ translateY: y }] }]}>
                <SheetGrabber style={{ marginBottom: 10 }} />
                {title ? (
                    <View style={s.head}>
                        <Text style={t.titleL}>{title}</Text>
                        <Pressable onPress={close} hitSlop={12} accessibilityLabel={tr.common.close}>
                            <Icon name="close" size={20} color={c.text} />
                        </Pressable>
                    </View>
                ) : null}
                {children}
            </Animated.View>
        </View>
    );
}

// ── Stickers ──────────────────────────────────────────────────────────

const STICKER_TABS = ['Stats', 'Event', 'Chips', 'Hands', 'Badges'] as const;
type StickerTab = typeof STICKER_TABS[number];
const TAB_LABEL: Record<StickerTab, string> = {
    get Stats() { return tr.editor.stickers.tabs.stats; }, get Event() { return tr.editor.stickers.tabs.event; }, get Chips() { return tr.editor.stickers.tabs.chips; },
    get Hands() { return tr.editor.stickers.tabs.hands; }, get Badges() { return tr.editor.stickers.tabs.badges; },
};
const TAB_KINDS: Record<Exclude<StickerTab, 'Hands' | 'Badges'>, StickerKind[]> = {
    Stats: ['stack', 'bb', 'graph', 'players', 'strip'],
    Event: ['event', 'result', 'time', 'notes'],
    Chips: ['chips'],
};
const KIND_LABEL: Record<StickerKind, string> = tr.editor.kinds;

export function StickersSheet({ data, snap, theme, onTheme, onAdd, onHandReel, onClose }: {
    data: EditorData; snap: EditorSnap | null; theme: StickerTheme;
    onTheme: (t: StickerTheme) => void;
    onAdd: (el: StickerEl) => void;
    onHandReel: () => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [tab, setTab] = useState<StickerTab>('Stats');
    const tileW = (Dimensions.get('window').width - 40 - 10) / 2;
    const add = (kind: StickerKind, extra: Partial<StickerEl> = {}) => {
        onAdd(sticker(kind, { cx: 0.5, cy: 0.5 }, theme, extra));
        onClose();
    };
    const kinds = tab === 'Hands' || tab === 'Badges' ? [] : TAB_KINDS[tab].filter((k) => {
        if (k === 'result') return !!data.event.result;
        if (k === 'notes') return !!snap?.notes;
        return true;
    });

    return (
        <Sheet title={tr.editor.stickers.title} onClose={onClose} height={H * 0.58}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
                {STICKER_TABS.map((x) => <Pill key={x} label={TAB_LABEL[x]} selected={tab === x} onPress={() => setTab(x)} />)}
            </ScrollView>
            <ScrollView style={{ flex: 1, marginTop: 14 }} contentContainerStyle={s.grid} showsVerticalScrollIndicator={false}>
                {kinds.map((k) => {
                    const el = sticker(k, { cx: 0.5, cy: 0.5 }, theme);
                    return (
                        <Pressable key={k} onPress={() => add(k)} style={[s.tile, { width: k === 'strip' || k === 'stack' ? '100%' : tileW }]} accessibilityLabel={tr.editor.stickers.add(KIND_LABEL[k])}>
                            {/* Previews keep their full layout size, so they sit centred in a fixed box and are scaled down. */}
                            <View pointerEvents="none" style={s.preview}>
                                <View style={{ transform: [{ scale: k === 'stack' || k === 'strip' ? 0.62 : 0.56 }] }}>
                                    <StickerLayer el={el} data={data} snap={snap} />
                                </View>
                            </View>
                            <Text style={[t.labelS, { color: c.textSecondary }]}>{KIND_LABEL[k]}</Text>
                        </Pressable>
                    );
                })}
                {tab === 'Badges' ? BADGES.map((b) => (
                    <Pressable key={b} onPress={() => add('badge', { label: b })} style={[s.tile, { width: tileW, alignItems: 'center' }]} accessibilityLabel={tr.editor.stickers.add(b)}>
                        <View pointerEvents="none"><StickerLayer el={sticker('badge', { cx: 0, cy: 0 }, theme, { label: b })} data={data} snap={snap} /></View>
                    </Pressable>
                )) : null}
                {tab === 'Hands' ? (
                    <Pressable onPress={onHandReel} style={[s.tile, { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
                        <View style={[s.iconTile, { backgroundColor: c.accentSoft }]}><Icon name="zap" size={20} color={c.accentInk} /></View>
                        <View style={{ flex: 1, gap: 2 }}>
                            <Text style={t.titleM}>{tr.editor.stickers.handReel}</Text>
                            <Text style={[t.bodyS, { color: c.textTertiary }]}>{tr.editor.stickers.handReelBody}</Text>
                        </View>
                        <Icon name="chevron-right" size={18} color={c.textTertiary} />
                    </Pressable>
                ) : null}
            </ScrollView>
            <View style={s.themeRow}>
                <Text style={[t.overline, { color: c.textTertiary }]}>{tr.editor.stickers.theme}</Text>
                {STICKER_THEMES.map((x) => (
                    <Pressable key={x} onPress={() => onTheme(x)} accessibilityLabel={tr.editor.stickers.themeA11y(tr.editor.themes[x])}
                        style={[s.swatch, { backgroundColor: x === 'ink' ? '#0C0C16' : SKINS[x].bg, borderColor: theme === x ? c.accentInk : c.borderStrong, borderWidth: theme === x ? 2 : 1 }]} />
                ))}
            </View>
        </Sheet>
    );
}

// ── GIFs ──────────────────────────────────────────────────────────────

const GIF_TAGS = ['all in', 'ship it', 'bad beat', 'the nuts', 'poker', 'gg'];

export function GifSheet({ onPick, onClose }: { onPick: (media: GiphyMedia) => void; onClose: () => void }) {
    const { c, t, scheme } = useTheme();
    const s = useStyles(makeStyles);
    const [query, setQuery] = useState('');
    const [tag, setTag] = useState(GIF_TAGS[0]);
    const [kb, setKb] = useState(0);
    useEffect(() => {
        const a = Keyboard.addListener('keyboardWillShow', (e) => setKb(e.endCoordinates.height));
        const b = Keyboard.addListener('keyboardWillHide', () => setKb(0));
        return () => { a.remove(); b.remove(); };
    }, []);
    const content = GiphyContent.search({ searchQuery: query || tag, mediaType: GiphyContentType.Sticker });
    return (
        <Sheet onClose={onClose} height={H * 0.62 + kb * 0.4}>
            <View style={s.search}>
                <Icon name="search" size={18} color={c.textTertiary} />
                <TextInput value={query} onChangeText={setQuery} placeholder={tr.editor.gifs.search} placeholderTextColor={c.textTertiary}
                    style={[t.bodyL, { flex: 1, padding: 0, color: c.text }]} selectionColor={c.accentInk} returnKeyType="search" />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -20, marginTop: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
                {GIF_TAGS.map((x) => <Pill key={x} label={x} selected={!query && tag === x} onPress={() => { setQuery(''); setTag(x); }} />)}
            </ScrollView>
            <GiphyGridView content={content} cellPadding={6} style={{ flex: 1, marginTop: 12 }}
                theme={scheme === 'dark' ? GiphyThemePreset.Dark : GiphyThemePreset.Light}
                onMediaSelect={(e) => { onPick(e.nativeEvent.media); onClose(); }} />
            <Text style={[t.labelS, { color: c.textTertiary, marginTop: 8 }]}>Powered by GIPHY</Text>
        </Sheet>
    );
}

// ── Media ─────────────────────────────────────────────────────────────

export function MediaSheet({ data, currentId, photoUri, onPickSnapshot, onPickPhoto, onClose }: {
    data: EditorData; currentId: string | null; photoUri: string | null;
    onPickSnapshot: (snap: EditorSnap) => void;
    onPickPhoto: (uri: string) => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [library, setLibrary] = useState<{ id: string; uri: string }[] | null>(null);
    const [denied, setDenied] = useState(false);
    const cell = (Dimensions.get('window').width - 40 - 16) / 3;

    useEffect(() => {
        (async () => {
            const { status } = await MediaLibrary.requestPermissionsAsync(false);
            if (status !== 'granted') { setDenied(true); return; }
            const page = await MediaLibrary.getAssetsAsync({ first: 30, mediaType: 'photo', sortBy: [[MediaLibrary.SortBy.creationTime, false]] });
            // ph:// asset URIs render in expo-image; localUri is fetched lazily on pick.
            setLibrary(page.assets.map((a) => ({ id: a.id, uri: a.uri })));
        })().catch(() => setDenied(true));
    }, []);

    async function pickAsset(id: string) {
        const info = await MediaLibrary.getAssetInfoAsync(id);
        onPickPhoto(info.localUri ?? info.uri);
        onClose();
    }

    const shots = [...data.snapshots].reverse();
    return (
        <Sheet title={tr.editor.media.title} onClose={onClose} height={H * 0.62}>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
                <Text style={[t.overline, { color: c.textTertiary }]}>{tr.editor.media.stacks(data.event.name)}</Text>
                <View style={s.photoGrid}>
                    {shots.map((x) => {
                        const on = !photoUri && x.id === currentId;
                        return (
                            <Pressable key={x.id} onPress={() => { onPickSnapshot(x); onClose(); }} style={[s.photo, { width: cell, height: cell * 1.3, borderColor: on ? c.accentInk : 'transparent' }]}>
                                {x.photo_url ? <ExpoImage source={{ uri: x.photo_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : (
                                    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }]}>
                                        <Icon name="pencil" size={16} color={c.textTertiary} />
                                    </View>
                                )}
                                <View style={[s.photoLabel, { backgroundColor: c.glass }]}>
                                    <Text style={[t.numS, { color: c.text }]}>{formatNumber(x.total_value)}</Text>
                                </View>
                            </Pressable>
                        );
                    })}
                </View>
                <Text style={[t.overline, { color: c.textTertiary, marginTop: 8 }]}>{tr.editor.media.library}</Text>
                {denied ? <Text style={[t.bodyS, { color: c.textTertiary }]}>{tr.editor.media.denied}</Text> : null}
                {!library && !denied ? <ActivityIndicator color={c.accentInk} /> : null}
                <View style={s.photoGrid}>
                    {library?.map((a) => (
                        <Pressable key={a.id} onPress={() => pickAsset(a.id)} style={[s.photo, { width: cell, height: cell * 1.3, borderColor: 'transparent' }]}>
                            <ExpoImage source={{ uri: a.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                        </Pressable>
                    ))}
                </View>
            </ScrollView>
        </Sheet>
    );
}

// ── Ready to post ─────────────────────────────────────────────────────

export function ReadySheet({ file, saved, watermark, format, busy, onWatermark, onFormat, onShare, onClose }: {
    file: Rendered; saved: boolean; watermark: boolean; format: Format; busy: boolean;
    onWatermark: () => void; onFormat: () => void;
    onShare: (target: ShareTarget) => void; onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <Sheet onClose={onClose}>
            <View style={s.readyHead}>
                <View style={s.thumb}>
                    {file.kind === 'image' ? <ExpoImage source={{ uri: file.uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : (
                        <View style={[StyleSheet.absoluteFill, { backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }]}><Icon name="film" size={22} color={c.accentInk} /></View>
                    )}
                    {busy ? <View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color="#FFFFFF" /></View> : null}
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                    <Text style={t.titleL}>{tr.editor.ready.title}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {saved ? <Icon name="check" size={14} color={c.accentInk} /> : null}
                        <Text style={[t.bodyS, { color: c.textSecondary }]}>
                            {saved ? tr.editor.ready.saved : tr.editor.ready.notSaved}{` · ${file.w}×${file.h}${file.kind === 'video' ? ` ${tr.editor.ready.video}` : ''}`}
                        </Text>
                    </View>
                </View>
            </View>
            <View style={s.targets}>
                {SHARE_TARGETS.map((x) => (
                    <Pressable key={x.key} onPress={() => onShare(x.key)} disabled={busy} style={{ alignItems: 'center', gap: 6, opacity: busy ? 0.5 : 1 }} accessibilityLabel={tr.editor.ready.shareTo(x.key === 'reels' && file.kind === 'image' ? tr.editor.ready.post : x.label)}>
                        <LinearGradient colors={x.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.target}>
                            <Icon name={x.icon} size={22} color="#FFFFFF" />
                        </LinearGradient>
                        <Text style={[t.labelS, { color: c.textSecondary }]}>{x.key === 'reels' && file.kind === 'image' ? tr.editor.ready.post : x.label}</Text>
                    </Pressable>
                ))}
            </View>
            <View style={s.options}>
                <Pressable style={s.option} onPress={onWatermark} disabled={busy}>
                    <Text style={[t.bodyM, { flexShrink: 1, marginRight: 12 }]}>{tr.editor.ready.watermark}</Text>
                    <Text style={[t.bodyM, { color: c.textTertiary }]}>{watermark ? tr.common.on : tr.common.off}</Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.borderSubtle, marginHorizontal: 16 }} />
                <Pressable style={s.option} onPress={onFormat} disabled={busy}>
                    <Text style={t.bodyM}>{tr.editor.chrome.format}</Text>
                    <Text style={[t.bodyM, { color: c.textTertiary }]}>{FORMAT_LABEL[format]}</Text>
                </Pressable>
            </View>
        </Sheet>
    );
}

// ── Rendering ─────────────────────────────────────────────────────────

export function RenderingOverlay({ progress, onCancel }: { progress: number; onCancel: () => void }) {
    const insets = useSafeAreaInsets();
    const R = 34;
    const C = 2 * Math.PI * R;
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.62)' }]}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 84, height: 84, alignItems: 'center', justifyContent: 'center' }}>
                    <Svg width={84} height={84} style={StyleSheet.absoluteFill}>
                        <Circle cx={42} cy={42} r={R} stroke="rgba(255,255,255,0.18)" strokeWidth={6} fill="none" />
                        <Circle cx={42} cy={42} r={R} stroke="#7C5CFF" strokeWidth={6} fill="none" strokeLinecap="round"
                            strokeDasharray={`${C}`} strokeDashoffset={C * (1 - progress)} transform="rotate(-90 42 42)" />
                    </Svg>
                    <Text style={{ color: '#FFFFFF', fontSize: 20, fontVariant: ['tabular-nums'] }}>{`${Math.round(progress * 100)}%`}</Text>
                </View>
            </View>
            <View style={{ alignItems: 'center', gap: 6, paddingBottom: insets.bottom + 28 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '600' }}>{tr.editor.rendering.title}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13 }}>{tr.editor.rendering.note(VIDEO_SECONDS)}</Text>
                <Pressable onPress={onCancel} hitSlop={12} style={{ marginTop: 14 }}><Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '600' }}>{tr.common.cancel}</Text></Pressable>
            </View>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: {
        position: 'absolute', left: 0, right: 0, bottom: 0,
        backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        borderWidth: 1, borderBottomWidth: 0, borderColor: c.borderSubtle, paddingTop: 10, paddingHorizontal: 20,
    },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 12 },
    tile: { backgroundColor: c.raised, borderRadius: radius.lg, padding: 12, gap: 8, overflow: 'hidden' },
    preview: { height: 78, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    themeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 12 },
    swatch: { width: 30, height: 22, borderRadius: 6 },
    search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 46, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: c.raised },
    photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    photo: { borderRadius: radius.sm, overflow: 'hidden', borderWidth: 2, justifyContent: 'flex-end' },
    photoLabel: { margin: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, alignSelf: 'flex-start' },
    readyHead: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
    thumb: { width: 54, height: 96, borderRadius: 10, overflow: 'hidden', backgroundColor: c.raised },
    targets: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
    target: { width: 58, height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    options: { backgroundColor: c.raised, borderRadius: radius.lg },
    option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, height: 50 },
});
