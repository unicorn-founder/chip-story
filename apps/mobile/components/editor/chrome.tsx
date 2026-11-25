// components/editor/chrome.tsx
//
// The editor's frame, laid out like CapCut: a stage, a top bar with the
// format pill and Export, a playback row (fullscreen · size or time · undo/redo),
// a multi-track timeline — the template as the main clip track with "+" at its
// end, one bar per layer below it — and an icon toolbar that swaps to a
// clip toolbar ("«" Edit · Style · Duplicate · Forward · Delete) while a layer
// is selected. Tools open as panels with underlined tabs and a ✓.
//
// It follows the app's light/dark theme (useEditorColors); only what sits on
// video or on a coloured track bar stays white.

import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Image as ExpoImage } from 'expo-image';
import { font } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { t } from '@/lib/i18n';
import { FORMAT_RATIO, type El, type Format, type StickerKind, type Template } from './model';

const WHITE = '#FFFFFF';

/** The editor's surfaces in the current theme: a darker stage and deck in dark, the app's greys in light. */
export function useEditorColors() {
    const { c, scheme } = useTheme();
    const dark = scheme === 'dark';
    return useMemo(() => ({
        stage: dark ? '#000000' : c.sunken,
        deck: dark ? '#0E0E12' : c.surface,
        panel: dark ? '#121218' : c.surface,
        chip: dark ? '#24242E' : c.raised,
        track: dark ? '#1C1C24' : c.raised,
        fg: c.text,
        muted: c.textSecondary,
        faint: dark ? 'rgba(255,255,255,0.28)' : 'rgba(15,18,34,0.25)',
        line: c.borderSubtle,
        ring: c.borderStrong,
    }), [c, dark]);
}
export type EditorColors = ReturnType<typeof useEditorColors>;

function useS() {
    const e = useEditorColors();
    return useMemo(() => makeS(e), [e]);
}

// ── Top bar ───────────────────────────────────────────────────────────

/** An export under way, in place of Save and Export: what it's doing, how far along (0–1), and a tap for more. */
export type TopBarBusy = { label: string; progress: number; onPress: () => void };

export function TopBar({ format, textOpen = false, exportDisabled = false, onClose, onFormat, onExport, onSave, onPreview, busy, exportLabel, title }: {
    /** Omit for a fixed-format editor (the 9:16 hand reel). */
    format?: Format; textOpen?: boolean; exportDisabled?: boolean;
    onClose: () => void; onFormat?: () => void; onExport: () => void;
    /** A quieter Save before Export (the hand reel: render it into the app without Photos). */
    onSave?: () => void;
    /** Watch the whole reel full screen first (the hand reel). */
    onPreview?: () => void;
    /** An export running in the background: a progress pill instead of Save and Export. */
    busy?: TopBarBusy | null;
    /** The main button's word, when it isn't Export (the end card editor's Save). */
    exportLabel?: string;
    /** A title in the middle (the end card editor). */
    title?: string;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    return (
        <View style={s.topBar}>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel={t.common.close} style={s.topIcon}>
                <Icon name="close" size={24} color={e.fg} />
            </Pressable>
            <View style={{ flex: 1 }} />
            {title ? <Text style={[s.topTitle, { color: e.fg }]} numberOfLines={1} pointerEvents="none">{title}</Text> : null}
            {format && onFormat && !textOpen ? (
                <Pressable onPress={onFormat} style={s.formatPill} accessibilityLabel={t.editor.chrome.format}>
                    <Text style={s.formatText}>{FORMAT_RATIO[format]}</Text>
                    <Icon name="chevron-down" size={12} color={e.fg} />
                </Pressable>
            ) : null}
            {onPreview && !textOpen ? (
                <Pressable onPress={onPreview} style={[s.export, s.previewButton, { backgroundColor: e.track }]} accessibilityRole="button">
                    <Icon name="play" size={12} color={e.fg} />
                    <Text style={[s.exportText, { color: e.fg }]}>{t.editor.chrome.preview}</Text>
                </Pressable>
            ) : null}
            {busy && !textOpen ? <BusyPill busy={busy} /> : (
                <>
                    {onSave && !textOpen ? (
                        <Pressable onPress={onSave} disabled={exportDisabled} style={[s.export, { backgroundColor: e.track, opacity: exportDisabled ? 0.4 : 1 }]} accessibilityRole="button">
                            <Text style={[s.exportText, { color: e.fg }]}>{t.common.save}</Text>
                        </Pressable>
                    ) : null}
                    <Pressable onPress={onExport} disabled={exportDisabled} style={[s.export, { backgroundColor: c.accent, opacity: exportDisabled ? 0.4 : 1 }]} accessibilityRole="button">
                        <Text style={s.exportText}>{textOpen ? t.common.done : exportLabel ?? t.editor.chrome.export}</Text>
                    </Pressable>
                </>
            )}
        </View>
    );
}

/** An export running while the editor stays usable: a spinner, the step (not when `compact`), the percentage and a bar along its foot. */
export function BusyPill({ busy, compact = false }: { busy: TopBarBusy; compact?: boolean }) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    const pct = Math.round(Math.max(0, Math.min(1, busy.progress)) * 100);
    return (
        <Pressable onPress={busy.onPress} style={[s.export, s.busy, { backgroundColor: e.track }]} accessibilityRole="button" accessibilityLabel={`${busy.label}, ${pct}%`}>
            <ActivityIndicator size="small" color={e.fg} style={s.busySpinner} />
            {compact ? null : <Text style={[s.exportText, s.busyLabel, { color: e.fg }]} numberOfLines={1}>{busy.label}</Text>}
            <Text style={[s.exportText, s.busyPct, { color: e.muted }]}>{pct}%</Text>
            <View style={[s.busyBar, { width: `${pct}%`, backgroundColor: c.accent }]} />
        </Pressable>
    );
}

// ── Playback row ──────────────────────────────────────────────────────

export function PlaybackRow({ label, canUndo, canRedo, onUndo, onRedo, onFullscreen, playing, onPlay, extra }: {
    /** The time; a node when it changes every frame (the end card editor's clock). */
    label: React.ReactNode; canUndo: boolean; canRedo: boolean;
    onUndo: () => void; onRedo: () => void; onFullscreen: () => void;
    /** A video editor: play/pause in the middle, the time beside fullscreen. */
    playing?: boolean; onPlay?: () => void;
    /** One more control, before undo and redo. */
    extra?: React.ReactNode;
}) {
    const e = useEditorColors();
    const s = useS();
    return (
        <View style={s.playback}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Pressable onPress={onFullscreen} hitSlop={10} accessibilityLabel={t.editor.chrome.previewFullScreen}>
                    <Icon name="maximize" size={20} color={e.fg} />
                </Pressable>
                {onPlay ? <Text style={s.playbackLabel}>{label}</Text> : null}
            </View>
            {onPlay ? (
                <Pressable onPress={onPlay} hitSlop={12} style={s.play} accessibilityLabel={playing ? t.editor.chrome.pause : t.editor.chrome.play}>
                    <Icon name={playing ? 'pause' : 'play'} size={22} color={e.fg} />
                </Pressable>
            ) : <Text style={s.playbackLabel}>{label}</Text>}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
                {extra}
                <Pressable onPress={onUndo} disabled={!canUndo} hitSlop={10} accessibilityLabel={t.editor.chrome.undo}>
                    <Icon name="undo" size={20} color={canUndo ? e.fg : e.faint} />
                </Pressable>
                <Pressable onPress={onRedo} disabled={!canRedo} hitSlop={10} accessibilityLabel={t.editor.chrome.redo}>
                    <Icon name="redo" size={20} color={canRedo ? e.fg : e.faint} />
                </Pressable>
            </View>
        </View>
    );
}

// ── Timeline ──────────────────────────────────────────────────────────

const kindLabel = (kind: StickerKind): string => (kind === 'chips' ? t.editor.art.chips : t.editor.kinds[kind]);

export function layerLabel(el: El): string {
    if (el.type === 'text') return el.text.replace(/\s+/g, ' ');
    if (el.type === 'gif') return 'GIF';
    return el.kind === 'badge' ? el.label ?? kindLabel('badge') : kindLabel(el.kind);
}

const TEMPLATE_ICON: Record<Template, IconName> = { story: 'image', chart: 'trending-up', recap: 'trophy' };

/**
 * The main track shows the template as a filmstrip; each layer gets a bar of its
 * own, topmost layer first, like CapCut's overlay and text tracks. A video
 * export (a GIF on the canvas) adds a ruler.
 */
export function Timeline({ template, thumb, elements, selectedId, seconds, onSelect, onCover, onAdd }: {
    template: Template; thumb: string | null; elements: El[]; selectedId: string | null; seconds: number | null;
    onSelect: (id: string) => void; onCover: () => void; onAdd: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    const layers = [...elements].reverse();
    return (
        <View style={s.timeline}>
            {seconds ? (
                <View style={s.ruler}>
                    {Array.from({ length: seconds + 1 }, (_, i) => (
                        <Text key={i} style={s.rulerText}>{`00:0${i}`}</Text>
                    ))}
                </View>
            ) : null}
            <View style={s.mainRow}>
                <Pressable onPress={onCover} style={s.cover} accessibilityLabel={t.editor.tools.templates}>
                    {thumb ? <ExpoImage source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                    <View style={s.coverShade} />
                    <Icon name={TEMPLATE_ICON[template]} size={14} color="#FFFFFF" />
                    <Text style={s.coverText} numberOfLines={1}>{t.editor.chrome.cover}</Text>
                </Pressable>
                <View style={s.strip}>
                    {Array.from({ length: 6 }, (_, i) => (
                        <View key={i} style={s.frame}>
                            {thumb ? <ExpoImage source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : (
                                <View style={[StyleSheet.absoluteFill, { backgroundColor: e.track, alignItems: 'center', justifyContent: 'center' }]}>
                                    <Icon name={TEMPLATE_ICON[template]} size={14} color={c.accentInk} />
                                </View>
                            )}
                        </View>
                    ))}
                </View>
                <Pressable onPress={onAdd} style={s.add} accessibilityLabel={t.editor.chrome.addSticker}>
                    <Icon name="plus" size={22} color={c.canvas} />
                </Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 5, paddingBottom: 6 }} showsVerticalScrollIndicator={false}>
                {layers.length === 0 ? (
                    <Pressable onPress={onAdd} style={s.addLayer}>
                        <Icon name="plus" size={14} color={e.muted} />
                        <Text style={s.addLayerText} numberOfLines={1}>{t.editor.chrome.addLayer}</Text>
                    </Pressable>
                ) : layers.map((el) => {
                    const on = el.id === selectedId;
                    const tint = el.type === 'text' ? '#7C5CFF' : el.type === 'gif' ? '#3A6FD8' : '#5D3BE7';
                    return (
                        <Pressable key={el.id} onPress={() => onSelect(el.id)} accessibilityLabel={t.editor.layer.select(layerLabel(el))}
                            style={[s.bar, { backgroundColor: on ? tint : `${tint}B3` }, on && s.barOn]}>
                            {on ? <View style={[s.handle, { left: 0 }]} /> : null}
                            {el.type === 'gif' ? <ExpoImage source={{ uri: el.uri }} style={s.barThumb} contentFit="cover" /> : (
                                <Icon name={el.type === 'text' ? 'type' : el.type === 'sticker' && el.kind === 'badge' ? 'trophy' : 'star'} size={12} color="#FFFFFF" />
                            )}
                            <Text style={s.barText} numberOfLines={1}>{layerLabel(el)}</Text>
                            {on ? <View style={[s.handle, { right: 0 }]} /> : null}
                        </Pressable>
                    );
                })}
            </ScrollView>
        </View>
    );
}

// ── Toolbars ──────────────────────────────────────────────────────────

export type ToolItem = { key: string; label: string; icon: IconName; active?: boolean; disabled?: boolean; danger?: boolean };

/** One tool's width in the row, and so the step More pages by. */
const TOOL_W = 64;

/**
 * The white icon row along the bottom. With `onBack` it is the clip toolbar, led by «.
 * `pinned` sits at the right end, outside the tools and set apart by a rule.
 *
 * `more`: a row that merely can be swiped is a row most people never swipe. When
 * the tools run past the edge, More sits pinned after them and pages the row on
 * by the whole tools that fit; at the far end it turns into Back, so it is never
 * a dead end (as in Smaipa's editor dock).
 */
export function Toolbar({ items, onPress, onBack, pinned, more }: {
    items: ToolItem[];
    onPress: (key: string) => void;
    onBack?: () => void;
    pinned?: { label: string; hint?: string; icon: IconName; onPress: () => void };
    more?: boolean;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    const scroller = useRef<ScrollView>(null);
    const [viewport, setViewport] = useState(0);
    const [content, setContent] = useState(0);
    const [atEnd, setAtEnd] = useState(false);
    /** The live offset, so a second tap pages on from where the first one is heading. */
    const offset = useRef(0);
    const pages = !!more && !onBack;
    const overflows = pages && viewport > 0 && content > viewport + 1;

    function page() {
        void Haptics.selectionAsync();
        const max = Math.max(0, content - viewport);
        const whole = Math.max(1, Math.floor(viewport / TOOL_W));
        // Land on a tool's edge (the row starts after its 8pt inset), never part-way through one.
        const shownFirst = Math.max(0, Math.round((offset.current - 8) / TOOL_W));
        const next = atEnd ? 0 : Math.min(8 + (shownFirst + whole) * TOOL_W, max);
        offset.current = next;
        // Turned now rather than on the scroll event, so the word under the thumb is right when the row settles.
        setAtEnd(next >= max);
        scroller.current?.scrollTo({ x: next, animated: true });
    }

    return (
        <View style={s.toolbar}>
            {onBack ? (
                <Pressable onPress={onBack} style={s.back} accessibilityLabel={t.editor.chrome.backToTools}>
                    <Icon name="chevron-left" size={18} color={e.fg} />
                    <View style={{ marginLeft: -12 }}><Icon name="chevron-left" size={18} color={e.fg} /></View>
                </Pressable>
            ) : null}
            <ScrollView
                ref={scroller}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: onBack ? 4 : 8 }}
                onLayout={(ev) => setViewport(ev.nativeEvent.layout.width)}
                onContentSizeChange={(w) => setContent(w)}
                onScroll={(ev) => {
                    const { contentOffset, contentSize, layoutMeasurement } = ev.nativeEvent;
                    offset.current = contentOffset.x;
                    setAtEnd(contentOffset.x >= contentSize.width - layoutMeasurement.width - 2);
                }}
                scrollEventThrottle={64}
            >
                {items.map((x) => {
                    const tint = x.disabled ? e.faint : x.danger ? c.negative : x.active ? c.accentInk : e.fg;
                    return (
                        <Pressable key={x.key} onPress={() => onPress(x.key)} disabled={x.disabled} style={s.tool} accessibilityRole="button" accessibilityLabel={x.label}>
                            <Icon name={x.icon} size={22} color={tint} />
                            <Text style={[s.toolText, { color: tint }]} numberOfLines={1}>{x.label}</Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
            {overflows ? (
                <Pressable onPress={page} style={({ pressed }) => [s.more, pressed && { opacity: 0.6 }]} accessibilityRole="button"
                    accessibilityLabel={atEnd ? t.editor.chrome.back : t.editor.chrome.more}>
                    <View style={s.moreIcon}>
                        <Icon name={atEnd ? 'chevron-left' : 'chevron-right'} size={18} color={e.fg} />
                        <View style={{ marginLeft: -12 }}><Icon name={atEnd ? 'chevron-left' : 'chevron-right'} size={18} color={e.fg} /></View>
                    </View>
                    <Text style={[s.toolText, { color: e.fg }]} numberOfLines={1}>{atEnd ? t.editor.chrome.back : t.editor.chrome.more}</Text>
                </Pressable>
            ) : null}
            {pinned && !onBack ? (
                <>
                    {/* A clear rule, not the hairline the deck uses: the chat is set apart from the tools. */}
                    <View style={[s.pinLine, { backgroundColor: c.borderStrong }]} />
                    <Pressable onPress={pinned.onPress} style={({ pressed }) => [s.tool, s.pinned, pressed && { opacity: 0.7 }]}
                        accessibilityRole="button" accessibilityLabel={pinned.label} accessibilityHint={pinned.hint}>
                        <View style={[s.pinBadge, { backgroundColor: c.accent }]}><Icon name={pinned.icon} size={17} color={c.onAccent} /></View>
                        <Text style={[s.toolText, s.pinText, { color: c.accentInk }]} numberOfLines={1}>{pinned.label}</Text>
                    </Pressable>
                </>
            ) : null}
        </View>
    );
}

// ── Panels ────────────────────────────────────────────────────────────

/** A tool drawer: underlined tabs on the left, ✓ on the right, content below. */
export function Panel<T extends string>({ tabs, tab, onTab, onDone, children }: {
    tabs: { key: T; label: string }[]; tab: T; onTab: (t: T) => void; onDone: () => void; children: React.ReactNode;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    return (
        <View style={s.panel}>
            <View style={s.panelHead}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 22 }}>
                    {tabs.map((x) => (
                        <Pressable key={x.key} onPress={() => onTab(x.key)} style={{ paddingVertical: 10 }}>
                            <Text style={[s.tab, { color: tab === x.key ? e.fg : e.muted }]}>{x.label}</Text>
                            {tab === x.key ? <View style={[s.tabLine, { backgroundColor: c.accentInk }]} /> : null}
                        </Pressable>
                    ))}
                </ScrollView>
                <Pressable onPress={onDone} hitSlop={12} accessibilityLabel={t.common.done}>
                    <Icon name="check" size={24} color={e.fg} />
                </Pressable>
            </View>
            <View style={{ flex: 1 }}>{children}</View>
        </View>
    );
}

/** CapCut's round tool button: an icon in a circle, label underneath. */
export function RoundTool({ icon, label, on, onPress, swatch, disabled = false }: { icon?: IconName; label: string; on: boolean; onPress: () => void; swatch?: string; disabled?: boolean }) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    return (
        <Pressable onPress={onPress} disabled={disabled} style={[s.round, disabled && { opacity: 0.4 }]} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label}>
            <View style={[s.roundCircle, { backgroundColor: swatch ?? (on ? c.accent : e.track), borderColor: on ? c.accentInk : e.ring, borderWidth: on ? 2 : 1 }]}>
                {icon ? <Icon name={icon} size={20} color={on && !swatch ? c.onAccent : e.fg} /> : null}
            </View>
            <Text style={[s.roundText, { color: on ? e.fg : e.muted }]} numberOfLines={1}>{label}</Text>
        </Pressable>
    );
}

/** An aspect-ratio choice drawn as its outline, as in CapCut's crop tool. */
export function RatioTool({ ratio, label, on, onPress }: { ratio: number; label: string; on: boolean; onPress: () => void }) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    const h = 30;
    const w = Math.round(h / ratio);
    const tint = on ? c.accentInk : e.fg;
    return (
        <Pressable onPress={onPress} style={s.round} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label}>
            <View style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: w > 40 ? 40 : w, height: w > 40 ? 40 * ratio : h, borderWidth: 2, borderColor: tint, borderRadius: 4 }} />
            </View>
            <Text style={[s.roundText, { color: on ? e.fg : e.muted }]}>{label}</Text>
        </Pressable>
    );
}

/**
 * A slider in the editor's look: a thin track, an accent fill, a white knob and
 * the value on the right. Drag or tap anywhere on the track. `onChange` fires
 * live while dragging; `onSlide(true/false)` brackets the drag, so the editor
 * can make the whole drag one undo step.
 */
export function Slider({ value, min = 0, max = 1, step = 0.01, format, onChange, onSlide, mark }: {
    value: number; min?: number; max?: number; step?: number;
    format: (v: number) => string;
    onChange: (v: number) => void;
    onSlide?: (sliding: boolean) => void;
    /** A notch on the track, e.g. 100 % on a size slider. */
    mark?: number;
}) {
    const { c } = useTheme();
    const s = useS();
    const [width, setWidth] = useState(0);
    const live = useRef({ width, min, max, step, onChange, onSlide, value });
    live.current = { width, min, max, step, onChange, onSlide, value };
    const x0 = useRef(0);
    const at = (x: number) => {
        const L = live.current;
        const f = Math.max(0, Math.min(1, x / (L.width || 1)));
        const raw = L.min + f * (L.max - L.min);
        return Math.round(raw / L.step) * L.step;
    };
    const responder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
            x0.current = e.nativeEvent.locationX;
            live.current.onSlide?.(true);
            live.current.onChange(at(x0.current));
        },
        onPanResponderMove: (_, g) => {
            const v = at(x0.current + g.dx);
            if (v !== live.current.value) live.current.onChange(v);
        },
        onPanResponderRelease: () => { void Haptics.selectionAsync(); live.current.onSlide?.(false); },
        onPanResponderTerminate: () => { live.current.onSlide?.(false); },
    })).current;
    const f = Math.max(0, Math.min(1, (value - min) / (max - min)));
    const m = mark !== undefined ? (mark - min) / (max - min) : null;
    return (
        <View style={s.sliderRow}>
            <View style={s.sliderHit} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...responder.panHandlers}
                accessibilityRole="adjustable" accessibilityValue={{ text: format(value) }}>
                <View pointerEvents="none" style={s.sliderTrack}>
                    <View style={[s.sliderFill, { width: `${f * 100}%`, backgroundColor: c.accent }]} />
                </View>
                {m !== null ? <View pointerEvents="none" style={[s.sliderMark, { left: `${m * 100}%` }]} /> : null}
                <View pointerEvents="none" style={[s.sliderKnob, { left: f * width - 11 }]} />
            </View>
            <Text style={s.sliderValue}>{format(value)}</Text>
        </View>
    );
}

const makeS = (e: EditorColors) => StyleSheet.create({
    sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    sliderHit: { flex: 1, height: 32, justifyContent: 'center' },
    sliderTrack: { height: 4, borderRadius: 2, backgroundColor: e.ring, overflow: 'hidden' },
    sliderFill: { height: 4 },
    sliderMark: { position: 'absolute', top: 11, width: 2, height: 10, marginLeft: -1, borderRadius: 1, backgroundColor: e.muted },
    sliderKnob: { position: 'absolute', top: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: WHITE, borderWidth: StyleSheet.hairlineWidth, borderColor: e.ring, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
    sliderValue: { width: 46, textAlign: 'right', fontFamily: font.monoMedium, fontSize: 13, color: e.fg },
    topBar: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
    topTitle: { position: 'absolute', left: 80, right: 80, textAlign: 'center', fontFamily: font.sansSemiBold, fontSize: 17 },
    topIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
    formatPill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 6, backgroundColor: e.chip },
    formatText: { fontFamily: font.sansSemiBold, fontSize: 12, color: e.fg },
    export: { height: 32, paddingHorizontal: 14, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    exportText: { fontFamily: font.sansSemiBold, fontSize: 14, color: WHITE },
    previewButton: { flexDirection: 'row', gap: 6, paddingHorizontal: 12 },
    busy: { flexDirection: 'row', gap: 7, flexShrink: 1, overflow: 'hidden', paddingLeft: 10, paddingRight: 12 },
    busySpinner: { transform: [{ scale: 0.8 }] },
    busyLabel: { flexShrink: 1, fontSize: 13 },
    busyPct: { fontSize: 13, fontVariant: ['tabular-nums'] },
    busyBar: { position: 'absolute', left: 0, bottom: 0, height: 3 },
    playback: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
    playbackLabel: { fontFamily: font.mono, fontSize: 12, color: e.muted },
    play: { position: 'absolute', left: '50%', marginLeft: -16, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
    timeline: { flex: 1, backgroundColor: e.deck, paddingTop: 6 },
    ruler: { flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 82, paddingRight: 56, marginBottom: 4 },
    rulerText: { fontFamily: font.mono, fontSize: 9, color: e.muted },
    mainRow: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8, marginBottom: 6 },
    cover: { width: 56, height: 50, borderRadius: 6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: e.track },
    coverShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
    coverText: { fontFamily: font.sansMedium, fontSize: 10, color: WHITE },
    strip: { flex: 1, height: 46, flexDirection: 'row', borderRadius: 6, overflow: 'hidden' },
    frame: { flex: 1, borderRightWidth: 1, borderRightColor: e.deck, overflow: 'hidden' },
    add: { width: 34, height: 34, borderRadius: 6, backgroundColor: e.fg, alignItems: 'center', justifyContent: 'center' },
    addLayer: { marginLeft: 76, marginRight: 54, height: 28, borderRadius: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: e.ring, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
    addLayerText: { fontFamily: font.sansMedium, fontSize: 11, color: e.muted },
    bar: { marginLeft: 76, marginRight: 54, height: 28, borderRadius: 6, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, overflow: 'hidden' },
    barOn: { borderWidth: 2, borderColor: e.fg },
    barThumb: { width: 18, height: 18, borderRadius: 3 },
    barText: { flex: 1, fontFamily: font.sansMedium, fontSize: 11, color: WHITE },
    handle: { position: 'absolute', top: 0, bottom: 0, width: 8, backgroundColor: WHITE },
    toolbar: { height: 64, flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: e.line },
    back: { width: 40, height: 44, marginLeft: 10, borderRadius: 8, backgroundColor: e.chip, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    tool: { width: 64, alignItems: 'center', gap: 5 },
    more: { width: 56, height: 64, alignItems: 'center', justifyContent: 'center', gap: 5 },
    moreIcon: { flexDirection: 'row', height: 22, alignItems: 'center' },
    toolText: { fontFamily: font.sans, fontSize: 11 },
    pinned: { marginRight: 6, gap: 3 },
    pinBadge: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    pinText: { fontFamily: font.sansSemiBold },
    pinLine: { width: 1.5, height: 40, borderRadius: 1, marginLeft: 2, marginRight: 6 },
    panel: { flex: 1, backgroundColor: e.panel, paddingHorizontal: 16 },
    panelHead: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: e.line },
    tab: { fontFamily: font.sansMedium, fontSize: 14 },
    tabLine: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, borderRadius: 1 },
    round: { width: 68, alignItems: 'center', gap: 6 },
    roundCircle: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    roundText: { fontFamily: font.sans, fontSize: 11 },
});
