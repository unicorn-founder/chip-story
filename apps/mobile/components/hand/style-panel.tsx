// components/hand/style-panel.tsx
//
// The reel editor's Style drawer: Kit (a style kit's art for the whole reel,
// or the built-in look below; New describes a kit of your own; a picked kit
// lists its pieces to add one by one, with a Clean–Busy slider), Presets (built-in templates, your saved
// styles, and "save this look"), then one tab per kind of element — Text,
// Overlay, Stamp — with every colour, font, size, opacity, corner radius and
// visible part. Text styles the selected text alone, or with none selected
// the look every text without its own follows; the overlay and stamp looks
// are shared by every runout overlay. Colours take a swatch or any hex code.
// Overlay also picks how equity percentages animate — a preference for every
// reel (lib/hand/motion.ts), not part of the style.
// Changes apply live; each is one undo step in the editor.

import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Panel, Slider, useEditorColors, type EditorColors } from '@/components/editor/chrome';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { TEXT_FONTS } from '@/components/editor/model';
import {
    PRESETS, SWATCHES, deleteMyStyle, isHex, normalizeHex, saveMyStyle, setPreferredStyle, useMyStyles, withAlpha,
    type HookFont, type ReelStyle,
} from '@/lib/hand/style';
import { EQUITY_ANIMS, setEquityAnim, useEquityAnim, type EquityAnim } from '@/lib/hand/motion';
import { useKits, type BubbleKind, type Kit } from '@/lib/hand/kits';
import type { KitPieceChoice } from '@/lib/hand/autoedit';
import { DENSITY_STOPS } from '@/lib/hand/density';
import { formatNumber, t } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';

export type StyleTab = 'kit' | 'presets' | 'hook' | 'overlay' | 'stamp';

const pct = (v: number) => formatNumber(v, { style: 'percent', maximumFractionDigits: 0 });
const L = t.hand.style;

export function StylePanel({ tab, onTab, onDone, style, onStyle, overlay, onOverlay, hookSize, overlaySize, onSize, onSlide, textScope, onEquityAnim, kitId, onKit, density, onDensity, pieces, onCreateKit, onAddPiece }: {
    tab: StyleTab; onTab: (t: StyleTab) => void; onDone: () => void;
    style: ReelStyle;
    /** One edit: recorded for undo, unless `live` (a slider mid-drag; onSlide brackets those). */
    onStyle: (fn: (s: ReelStyle) => ReelStyle, live?: boolean) => void;
    /** The selected runout overlay's variant; null when none is selected. */
    overlay: 'card' | 'strip' | null; onOverlay: (o: 'card' | 'strip') => void;
    /** The selected text's and runout overlay's sizes; null hides the slider. */
    hookSize: number | null; overlaySize: number | null;
    /** Whether the Text tab styles one selected text or every text without its own look. */
    textScope: 'one' | 'all';
    onSize: (part: 'hook' | 'overlay', scale: number, live?: boolean) => void;
    /** A slider drag starting and ending: the editor turns the drag into one undo step. */
    onSlide: (sliding: boolean) => void;
    /** An equity animation picked: the editor shows it on the preview. */
    onEquityAnim?: (a: EquityAnim) => void;
    /** The reel's style kit, null for the built-in look; picking one lays the reel out again (one undo step). */
    kitId: string | null; onKit: (id: string | null) => void;
    /** How busy, 0..1: live while the slider moves (onSlide brackets it). */
    density: number; onDensity: (v: number) => void;
    /** How many of the kit's pieces show at this How busy. */
    pieces: { shown: number; total: number };
    /** New: describe a kit of your own (components/hand/create-kit-sheet). */
    onCreateKit: () => void;
    /** One of the picked kit's pieces onto the reel at the playhead. */
    onAddPiece: (piece: KitPieceChoice) => void;
}) {
    const { c } = useTheme();
    const s = useS();
    const mine = useMyStyles();
    const equityAnim = useEquityAnim();
    const [name, setName] = useState('');
    const set = <K extends 'hook' | 'overlay' | 'stamp'>(k: K, patch: Partial<ReelStyle[K]>, live = false) =>
        onStyle((s) => ({ ...s, [k]: { ...s[k], ...patch } }), live);
    const opacity = (label: string, value: number, apply: (a: number) => void) => (
        <SliderRow label={label}>
            <Slider value={value} min={0.1} max={1} format={pct} onChange={apply} onSlide={onSlide} />
        </SliderRow>
    );
    const size = (part: 'hook' | 'overlay', value: number | null) => value === null ? null : (
        <SliderRow label={L.size}>
            <Slider value={value} min={0.5} max={1.8} mark={1} format={pct} onChange={(z) => onSize(part, z, true)} onSlide={onSlide} />
        </SliderRow>
    );

    function apply(p: ReelStyle) {
        void Haptics.selectionAsync();
        onStyle(() => p);
        setPreferredStyle(p);
    }

    function save() {
        const n = name.trim() || L.myStyle(mine.length + 1);
        const saved = saveMyStyle(style, n);
        onStyle(() => saved);
        setName('');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }

    return (
        <Panel
            tabs={[{ key: 'kit', label: L.tabs.kit }, { key: 'presets', label: L.tabs.presets }, { key: 'hook', label: L.tabs.hook }, { key: 'overlay', label: L.tabs.overlay }, { key: 'stamp', label: L.tabs.stamp }]}
            tab={tab} onTab={onTab} onDone={onDone}
        >
            <ScrollView contentContainerStyle={{ paddingTop: 12, paddingBottom: 16, gap: 14 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {tab === 'kit' ? (
                    <KitTab kitId={kitId} onKit={onKit} density={density} onDensity={onDensity} onSlide={onSlide} pieces={pieces} styleName={style.name} onCreate={onCreateKit} onAddPiece={onAddPiece} />
                ) : null}

                {tab === 'presets' ? (
                    <>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                            {[...PRESETS, ...mine].map((p) => (
                                <PresetTile key={p.id} preset={p} on={style.id === p.id}
                                    onPress={() => apply(p)}
                                    onLongPress={p.id.startsWith('mine:') ? () => Alert.alert(L.deleteStyle(p.name), undefined, [
                                        { text: t.common.cancel, style: 'cancel' },
                                        { text: t.common.delete, style: 'destructive', onPress: () => deleteMyStyle(p.id) },
                                    ]) : undefined} />
                            ))}
                        </ScrollView>
                        <View style={s.saveRow}>
                            <TextInput value={name} onChangeText={setName} placeholder={L.namePlaceholder} placeholderTextColor={c.textTertiary}
                                maxLength={24} style={s.input} returnKeyType="done" onSubmitEditing={save} />
                            <Pressable onPress={save} style={s.saveBtn} accessibilityRole="button">
                                <Text style={s.saveText}>{L.saveStyle}</Text>
                            </Pressable>
                        </View>
                        <Text style={s.hint}>{L.savedHint}</Text>
                    </>
                ) : null}

                {tab === 'hook' ? (
                    <>
                        <Text style={s.hint}>{textScope === 'one' ? L.textOne : L.textAll}</Text>
                        <Row label={L.font}>
                            {TEXT_FONTS.map((f) => (
                                <Chip key={f.key} on={style.hook.font === f.key} onPress={() => set('hook', { font: f.key as HookFont })}>
                                    <ChipText on={style.hook.font === f.key} style={TEXT_FAMILY[f.key]}>{f.label}</ChipText>
                                </Chip>
                            ))}
                            <Chip on={style.hook.caps} onPress={() => set('hook', { caps: !style.hook.caps })}><ChipText on={style.hook.caps}>AA</ChipText></Chip>
                        </Row>
                        {size('hook', hookSize)}
                        <ColorRow label={L.text} value={style.hook.color} onChange={(v) => set('hook', { color: v ?? '#FFFFFF' })} />
                        <ColorRow label={L.box} value={style.hook.bg} onChange={(v) => set('hook', { bg: v })} allowNone />
                        {style.hook.bg ? opacity(L.boxOpacity, style.hook.bgOpacity, (a) => set('hook', { bgOpacity: a }, true)) : null}
                        {opacity(L.hookOpacity, style.hook.alpha, (a) => set('hook', { alpha: a }, true))}
                    </>
                ) : null}

                {tab === 'overlay' ? (
                    <>
                        <Text style={s.hint}>{overlay ? L.overlayOne : L.overlayAll}</Text>
                        {overlay ? (
                            <Row label={L.layout}>
                                {(['card', 'strip'] as const).map((o) => (
                                    <Chip key={o} on={overlay === o} onPress={() => onOverlay(o)}><ChipText on={overlay === o}>{t.hand[o]}</ChipText></Chip>
                                ))}
                            </Row>
                        ) : null}
                        {size('overlay', overlaySize)}
                        <Row label={L.equityAnim}>
                            {EQUITY_ANIMS.map((a) => (
                                <Chip key={a.id} on={equityAnim === a.id} onPress={() => { setEquityAnim(a.id); onEquityAnim?.(a.id); }}>
                                    <ChipText on={equityAnim === a.id}>{a.label}</ChipText>
                                </Chip>
                            ))}
                        </Row>
                        <ColorRow label={L.background} value={style.overlay.bg} onChange={(v) => set('overlay', { bg: v ?? '#000000' })} />
                        {opacity(L.backgroundOpacity, style.overlay.opacity, (a) => set('overlay', { opacity: a }, true))}
                        {opacity(L.overlayOpacity, style.overlay.alpha, (a) => set('overlay', { alpha: a }, true))}
                        <ColorRow label={L.text} value={style.overlay.text} onChange={(v) => set('overlay', { text: v ?? '#FFFFFF' })} />
                        <ColorRow label={L.secondary} value={style.overlay.muted} onChange={(v) => set('overlay', { muted: v ?? '#8B8EA8' })} />
                        <ColorRow label={L.accent} value={style.overlay.accent} onChange={(v) => set('overlay', { accent: v ?? '#7C5CFF' })} />
                        <ColorRow label={L.winning} value={style.overlay.win} onChange={(v) => set('overlay', { win: v ?? '#34D27B' })} />
                        <SliderRow label={L.corners}>
                            <Slider value={style.overlay.radius} min={0} max={32} step={1} format={(r) => `${r}`}
                                onChange={(r) => set('overlay', { radius: r }, true)} onSlide={onSlide} />
                        </SliderRow>
                        <Row label={L.show}>
                            {([['event', L.event], ['location', L.location], ['stacks', L.stacks], ['pot', poker.pot]] as const).map(([k, l]) => (
                                <Chip key={k} on={style.overlay[k]} onPress={() => set('overlay', { [k]: !style.overlay[k] })}>
                                    {style.overlay[k] ? <Icon name="check" size={13} color={c.onAccent} /> : null}
                                    <ChipText on={style.overlay[k]}>{l}</ChipText>
                                </Chip>
                            ))}
                        </Row>
                    </>
                ) : null}

                {tab === 'stamp' ? (
                    <>
                        <View style={[s.stampPreview, { backgroundColor: style.stamp.bg, opacity: style.stamp.alpha }]}><Text style={[s.stampPreviewText, { color: style.stamp.color }]}>{poker.stamps.win}</Text></View>
                        <ColorRow label={L.background} value={style.stamp.bg} onChange={(v) => set('stamp', { bg: v ?? '#7C5CFF' })} />
                        <ColorRow label={L.text} value={style.stamp.color} onChange={(v) => set('stamp', { color: v ?? '#FFFFFF' })} />
                        {opacity(L.stampOpacity, style.stamp.alpha, (a) => set('stamp', { alpha: a }, true))}
                        <Text style={s.hint}>{L.stampHint}</Text>
                    </>
                ) : null}
            </ScrollView>
        </Panel>
    );
}

/** A mini overlay in the preset's colours, so presets read at a glance. */
function PresetTile({ preset, on, onPress, onLongPress }: { preset: ReelStyle; on: boolean; onPress: () => void; onLongPress?: () => void }) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    const o = preset.overlay;
    return (
        <Pressable onPress={onPress} onLongPress={onLongPress} style={{ width: 92, gap: 6 }} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={L.styleA11y(preset.name)}>
            <View style={[s.tile, { borderColor: on ? c.accentInk : e.line, borderWidth: on ? 2 : 1 }]}>
                <View style={[s.tileHook, { backgroundColor: preset.hook.bg ?? 'transparent' }]}>
                    <Text style={[{ fontSize: 9, color: preset.hook.color }, TEXT_FAMILY[preset.hook.font]]} numberOfLines={1}>{preset.hook.caps ? 'HOOK' : 'Hook'}</Text>
                </View>
                <View style={[s.tileCard, { backgroundColor: withAlpha(o.bg, o.opacity), borderRadius: o.radius / 4 }]}>
                    <View style={[s.tileRow, { borderColor: o.accent }]}><Text style={{ fontSize: 8, color: o.win, fontFamily: font.monoMedium }}>68%</Text></View>
                    <View style={[s.tileBar, { backgroundColor: o.accent }]} />
                </View>
            </View>
            <Text style={[s.tileName, { color: on ? e.fg : e.muted }]} numberOfLines={1}>{preset.name}</Text>
        </Pressable>
    );
}

/** What each How busy level keeps, as the Figma spec says it: by the nearest stop, calmest first. */
function busyHint(v: number): string {
    const stop = DENSITY_STOPS.reduce((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a));
    if (stop === DENSITY_STOPS[0]) return L.busyClean;
    if (stop === DENSITY_STOPS[1]) return L.busyBalanced;
    return L.busyLoud;
}

function KitTab({ kitId, onKit, density, onDensity, onSlide, pieces, styleName, onCreate, onAddPiece }: {
    kitId: string | null; onKit: (id: string | null) => void;
    density: number; onDensity: (v: number) => void; onSlide: (sliding: boolean) => void;
    pieces: { shown: number; total: number }; styleName: string;
    onCreate: () => void; onAddPiece: (piece: KitPieceChoice) => void;
}) {
    const s = useS();
    const all = useKits();
    const kits = all.filter((k) => k.status !== 'failed');
    const kit = all.find((k) => k.id === kitId && k.status === 'ready') ?? null;
    const pick = (k: Kit | null) => {
        if (k?.status === 'drawing') { Alert.alert(L.drawingTitle(k.name), L.drawingBody); return; }
        if ((k?.id ?? null) === kitId) return;
        void Haptics.selectionAsync();
        onKit(k?.id ?? null);
    };
    return (
        <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                <KitTile name={styleName} on={!kitId} onPress={() => pick(null)} />
                {kits.map((k) => <KitTile key={k.id} kit={k} name={k.status === 'drawing' ? L.drawingTile(k.progress.done, k.progress.total) : k.name} on={kitId === k.id} onPress={() => pick(k)} />)}
                <KitTile name={L.newKit} add onPress={onCreate} />
            </ScrollView>
            {kit ? (
                <>
                    <Text style={s.label}>{L.pieces}</Text>
                    <KitPieces kit={kit} onAdd={onAddPiece} />
                    <View style={s.busyHead}>
                        <Text style={s.label}>{L.howClean}</Text>
                        <Text style={s.count}>{L.piecesOf(pieces.shown, pieces.total)}</Text>
                    </View>
                    {/* How clean is How busy the other way round: busy on the left, clean on the right. */}
                    <Slider value={1 - density} min={0} max={1} step={0.05} format={pct} onChange={(v) => onDensity(1 - v)} onSlide={onSlide} />
                    <View style={s.ends}>
                        <Text style={s.hint}>{L.busier}</Text>
                        <Text style={s.hint}>{L.cleaner}</Text>
                    </View>
                    <Text style={s.hint}>{busyHint(density)}</Text>
                </>
            ) : (
                <Text style={s.hint}>{L.kitHint}</Text>
            )}
        </>
    );
}

/** The kit's pieces as tiles: tap one to put it on the reel at the playhead. */
function KitPieces({ kit, onAdd }: { kit: Kit; onAdd: (piece: KitPieceChoice) => void }) {
    const s = useS();
    const bubble = (b: BubbleKind) => ({ key: b, label: b === 'allin' ? poker.allIn : b === 'bet' ? poker.bet : poker.check, source: kit.source(b), piece: { kind: 'bubble', bubble: b } as KitPieceChoice });
    const items = [
        { key: 'board', label: L.pieceBoard, source: kit.source('board'), piece: { kind: 'board' } as KitPieceChoice },
        { key: 'plates', label: L.piecePlates, source: kit.source('nameplate'), piece: { kind: 'plates' } as KitPieceChoice },
        bubble('check'), bubble('bet'), bubble('allin'),
        ...kit.pieces.stickers.flatMap((st) => {
            const source = kit.stickerSource(st.name);
            return source ? [{ key: `sticker-${st.name}`, label: st.name, source, piece: { kind: 'sticker', name: st.name } as KitPieceChoice }] : [];
        }),
    ];
    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {items.map((x) => (
                <Pressable key={x.key} onPress={() => { void Haptics.selectionAsync(); onAdd(x.piece); }} style={{ width: 76, gap: 5 }}
                    accessibilityRole="button" accessibilityLabel={L.addPiece(x.label)}>
                    <View style={s.pieceTile}>
                        <Image source={x.source} style={{ width: 64, height: 52 }} contentFit="contain" transition={0} />
                        <View style={s.pieceAdd}><Icon name="plus" size={11} color="#FFFFFF" /></View>
                    </View>
                    <Text style={s.pieceName} numberOfLines={1}>{x.label}</Text>
                </Pressable>
            ))}
        </ScrollView>
    );
}

function KitTile({ kit, name, on = false, add = false, onPress }: { kit?: Kit; name: string; on?: boolean; add?: boolean; onPress: () => void }) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    const drawing = kit?.status === 'drawing';
    return (
        <Pressable onPress={onPress} style={{ width: 84, gap: 6 }} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={add ? L.createTitle : L.styleA11y(name)}>
            <View style={[s.kitTile, { borderColor: on ? c.accentInk : e.line, borderWidth: on ? 2 : 1 }, add && { borderStyle: 'dashed', backgroundColor: 'transparent' }]}>
                {drawing ? <ActivityIndicator color="#FFFFFF" />
                    : kit ? <Image source={kit.source('mascot')} style={{ width: 70, height: 70 }} contentFit="contain" transition={0} />
                        : add ? <Icon name="plus" size={24} color={c.accentInk} />
                            : <Text style={s.kitBuiltIn}>{`${poker.allIn}.`}</Text>}
            </View>
            <Text style={[s.tileName, { color: on ? e.fg : e.muted }]} numberOfLines={1}>{name}</Text>
        </Pressable>
    );
}

function SliderRow({ label, children }: { label: string; children: React.ReactNode }) {
    const s = useS();
    return (
        <View style={{ gap: 2 }}>
            <Text style={s.label}>{label}</Text>
            {children}
        </View>
    );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    const s = useS();
    return (
        <View style={{ gap: 7 }}>
            <Text style={s.label}>{label}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, alignItems: 'center' }} keyboardShouldPersistTaps="handled">
                {children}
            </ScrollView>
        </View>
    );
}

function Chip({ on, onPress, children }: { on: boolean; onPress: () => void; children: React.ReactNode }) {
    const { c } = useTheme();
    const e = useEditorColors();
    const s = useS();
    return (
        <Pressable onPress={() => { void Haptics.selectionAsync(); onPress(); }}
            style={[s.chip, { backgroundColor: on ? c.accent : e.chip }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
            {children}
        </Pressable>
    );
}

function ChipText({ on, style, children }: { on: boolean; style?: object; children: React.ReactNode }) {
    const { c } = useTheme();
    const s = useS();
    return <Text style={[s.chipText, style, { color: on ? c.onAccent : c.text }]}>{children}</Text>;
}

/** Swatches, plus a hex field for any colour; `allowNone` adds "None" (the hook box). */
function ColorRow({ label, value, onChange, allowNone = false }: { label: string; value: string | null; onChange: (v: string | null) => void; allowNone?: boolean }) {
    const { c } = useTheme();
    const s = useS();
    const [hex, setHex] = useState('');
    const commit = () => { if (isHex(hex)) { onChange(normalizeHex(hex)); setHex(''); } };
    const current = value?.toUpperCase() ?? null;
    return (
        <Row label={label}>
            {allowNone ? (
                <Pressable onPress={() => onChange(null)} accessibilityLabel={L.none(label)}
                    style={[s.swatch, s.none, current === null && { borderColor: c.accentInk, borderWidth: 2.5 }]}>
                    <View style={s.noneLine} />
                </Pressable>
            ) : null}
            {SWATCHES.map((col) => (
                <Pressable key={col} onPress={() => { void Haptics.selectionAsync(); onChange(col); }} accessibilityLabel={`${label}: ${col}`}
                    style={[s.swatch, { backgroundColor: col }, current === col && { borderColor: c.accentInk, borderWidth: 2.5 }]} />
            ))}
            <View style={[s.hexBox, current && !SWATCHES.includes(current) && { borderColor: c.accentInk }]}>
                {current && !SWATCHES.includes(current) ? <View style={[s.hexDot, { backgroundColor: current }]} /> : <Text style={s.hexHash}>#</Text>}
                <TextInput value={hex} onChangeText={setHex} placeholder={current && !SWATCHES.includes(current) ? current.slice(1) : 'hex'}
                    placeholderTextColor={c.textTertiary} autoCapitalize="characters" autoCorrect={false} maxLength={7}
                    style={s.hexInput} returnKeyType="done" onSubmitEditing={commit} onBlur={commit} />
            </View>
        </Row>
    );
}

function useS() {
    const { c } = useTheme();
    const e = useEditorColors();
    return useMemo(() => makeS(e, c.accent, c.onAccent), [e, c.accent, c.onAccent]);
}

const makeS = (e: EditorColors, accent: string, onAccent: string) => StyleSheet.create({
    label: { fontFamily: font.sansMedium, fontSize: 11, color: e.muted, letterSpacing: 0.3 },
    hint: { fontFamily: font.sans, fontSize: 11, color: e.muted },
    chip: { height: 32, minWidth: 40, paddingHorizontal: 12, borderRadius: radius.full, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
    chipText: { fontFamily: font.sansMedium, fontSize: 13, color: e.fg },
    swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: e.ring },
    none: { backgroundColor: e.track, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    noneLine: { width: 34, height: 2, backgroundColor: '#FF6B6B', transform: [{ rotate: '-45deg' }] },
    hexBox: { height: 32, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: radius.full, borderWidth: 1, borderColor: e.line, backgroundColor: e.track },
    hexDot: { width: 16, height: 16, borderRadius: 8 },
    hexHash: { fontFamily: font.monoMedium, fontSize: 13, color: e.muted },
    hexInput: { width: 66, padding: 0, fontFamily: font.monoMedium, fontSize: 13, color: e.fg },
    saveRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    input: { flex: 1, height: 40, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: e.track, fontFamily: font.sans, fontSize: 14, color: e.fg },
    saveBtn: { height: 40, paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: accent, justifyContent: 'center' },
    saveText: { fontFamily: font.sansSemiBold, fontSize: 14, color: onAccent },
    tile: { height: 108, borderRadius: 12, backgroundColor: '#2A3B55', overflow: 'hidden', padding: 7, justifyContent: 'space-between' },
    tileHook: { alignSelf: 'center', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
    tileCard: { padding: 5, gap: 4 },
    tileRow: { height: 16, borderWidth: 1, borderRadius: 3, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 3 },
    tileBar: { height: 5, borderRadius: 2 },
    tileName: { fontFamily: font.sansMedium, fontSize: 12, textAlign: 'center' },
    kitTile: { height: 84, borderRadius: 14, backgroundColor: '#2A3B55', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    kitBuiltIn: { fontFamily: font.display, fontSize: 13, color: '#FFFFFF' },
    busyHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    count: { fontFamily: font.monoMedium, fontSize: 11, color: e.muted },
    ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -8, paddingRight: 60 },
    pieceTile: { height: 64, borderRadius: 12, backgroundColor: '#2A3B55', alignItems: 'center', justifyContent: 'center' },
    pieceAdd: { position: 'absolute', right: 4, bottom: 4, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
    pieceName: { fontFamily: font.sansMedium, fontSize: 11, color: e.muted, textAlign: 'center' },
    stampPreview: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 10, transform: [{ rotate: '-6deg' }], marginVertical: 4 },
    stampPreviewText: { fontFamily: font.display, fontSize: 18, letterSpacing: 0.5 },
});
