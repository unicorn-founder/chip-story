// components/hand/style-panel.tsx
//
// The reel editor's Style drawer: Presets (built-in templates, your saved
// styles, and "save this look"), then one tab per element — Hook, Overlay,
// Stamp — with every colour, font, size, opacity, corner radius and visible
// part. Colours take a swatch or any hex code. Changes apply live; each is
// one undo step in the editor.

import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Panel, Slider } from '@/components/editor/chrome';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { TEXT_FONTS } from '@/components/editor/model';
import {
    PRESETS, SWATCHES, deleteMyStyle, isHex, normalizeHex, saveMyStyle, setPreferredStyle, useMyStyles, withAlpha,
    type HookFont, type ReelStyle,
} from '@/lib/hand/style';
import type { OverlayStyle } from '@/lib/hand/store';

export type StyleTab = 'presets' | 'hook' | 'overlay' | 'stamp';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const MUTED = 'rgba(255,255,255,0.55)';

export function StylePanel({ tab, onTab, onDone, style, onStyle, overlay, onOverlay, hookSize, overlaySize, onSize, onSlide }: {
    tab: StyleTab; onTab: (t: StyleTab) => void; onDone: () => void;
    style: ReelStyle;
    /** One edit: recorded for undo, unless `live` (a slider mid-drag; onSlide brackets those). */
    onStyle: (fn: (s: ReelStyle) => ReelStyle, live?: boolean) => void;
    overlay: OverlayStyle; onOverlay: (o: OverlayStyle) => void;
    hookSize: number; overlaySize: number;
    onSize: (part: 'hook' | 'overlay', scale: number, live?: boolean) => void;
    /** A slider drag starting and ending: the editor turns the drag into one undo step. */
    onSlide: (sliding: boolean) => void;
}) {
    const mine = useMyStyles();
    const [name, setName] = useState('');
    const set = <K extends 'hook' | 'overlay' | 'stamp'>(k: K, patch: Partial<ReelStyle[K]>, live = false) =>
        onStyle((s) => ({ ...s, [k]: { ...s[k], ...patch } }), live);
    const opacity = (label: string, value: number, apply: (a: number) => void) => (
        <SliderRow label={label}>
            <Slider value={value} min={0.1} max={1} format={pct} onChange={apply} onSlide={onSlide} />
        </SliderRow>
    );
    const size = (part: 'hook' | 'overlay', value: number) => (
        <SliderRow label="Size">
            <Slider value={value} min={0.5} max={1.8} mark={1} format={pct} onChange={(z) => onSize(part, z, true)} onSlide={onSlide} />
        </SliderRow>
    );

    function apply(p: ReelStyle) {
        void Haptics.selectionAsync();
        onStyle(() => p);
        setPreferredStyle(p);
    }

    function save() {
        const n = name.trim() || `My style ${mine.length + 1}`;
        const saved = saveMyStyle(style, n);
        onStyle(() => saved);
        setName('');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }

    return (
        <Panel
            tabs={[{ key: 'presets', label: 'Presets' }, { key: 'hook', label: 'Hook' }, { key: 'overlay', label: 'Overlay' }, { key: 'stamp', label: 'Stamp' }]}
            tab={tab} onTab={onTab} onDone={onDone}
        >
            <ScrollView contentContainerStyle={{ paddingTop: 12, paddingBottom: 16, gap: 14 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {tab === 'presets' ? (
                    <>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                            {[...PRESETS, ...mine].map((p) => (
                                <PresetTile key={p.id} preset={p} on={style.id === p.id}
                                    onPress={() => apply(p)}
                                    onLongPress={p.id.startsWith('mine:') ? () => Alert.alert(`Delete “${p.name}”?`, undefined, [
                                        { text: 'Cancel', style: 'cancel' },
                                        { text: 'Delete', style: 'destructive', onPress: () => deleteMyStyle(p.id) },
                                    ]) : undefined} />
                            ))}
                        </ScrollView>
                        <View style={s.saveRow}>
                            <TextInput value={name} onChangeText={setName} placeholder="Name this look" placeholderTextColor="rgba(255,255,255,0.4)"
                                maxLength={24} style={s.input} returnKeyType="done" onSubmitEditing={save} />
                            <Pressable onPress={save} style={s.saveBtn} accessibilityRole="button">
                                <Text style={s.saveText}>Save style</Text>
                            </Pressable>
                        </View>
                        <Text style={s.hint}>Saved styles are reused for every new reel. Long-press one of yours to delete it.</Text>
                    </>
                ) : null}

                {tab === 'hook' ? (
                    <>
                        <Row label="Font">
                            {TEXT_FONTS.map((f) => (
                                <Chip key={f.key} on={style.hook.font === f.key} onPress={() => set('hook', { font: f.key as HookFont })}>
                                    <Text style={[s.chipText, TEXT_FAMILY[f.key]]}>{f.label}</Text>
                                </Chip>
                            ))}
                            <Chip on={style.hook.caps} onPress={() => set('hook', { caps: !style.hook.caps })}><Text style={s.chipText}>AA</Text></Chip>
                        </Row>
                        {size('hook', hookSize)}
                        <ColorRow label="Text" value={style.hook.color} onChange={(v) => set('hook', { color: v ?? '#FFFFFF' })} />
                        <ColorRow label="Box" value={style.hook.bg} onChange={(v) => set('hook', { bg: v })} allowNone />
                        {style.hook.bg ? opacity('Box opacity', style.hook.bgOpacity, (a) => set('hook', { bgOpacity: a }, true)) : null}
                        {opacity('Hook opacity', style.hook.alpha, (a) => set('hook', { alpha: a }, true))}
                    </>
                ) : null}

                {tab === 'overlay' ? (
                    <>
                        <Row label="Layout">
                            {(['card', 'strip', 'none'] as const).map((o) => (
                                <Chip key={o} on={overlay === o} onPress={() => onOverlay(o)}><Text style={s.chipText}>{o === 'none' ? 'Hidden' : o[0].toUpperCase() + o.slice(1)}</Text></Chip>
                            ))}
                        </Row>
                        {overlay !== 'none' ? size('overlay', overlaySize) : null}
                        <ColorRow label="Background" value={style.overlay.bg} onChange={(v) => set('overlay', { bg: v ?? '#000000' })} />
                        {opacity('Background opacity', style.overlay.opacity, (a) => set('overlay', { opacity: a }, true))}
                        {opacity('Overlay opacity · cards and text too', style.overlay.alpha, (a) => set('overlay', { alpha: a }, true))}
                        <ColorRow label="Text" value={style.overlay.text} onChange={(v) => set('overlay', { text: v ?? '#FFFFFF' })} />
                        <ColorRow label="Secondary" value={style.overlay.muted} onChange={(v) => set('overlay', { muted: v ?? '#8B8EA8' })} />
                        <ColorRow label="Accent" value={style.overlay.accent} onChange={(v) => set('overlay', { accent: v ?? '#7C5CFF' })} />
                        <ColorRow label="Winning" value={style.overlay.win} onChange={(v) => set('overlay', { win: v ?? '#34D27B' })} />
                        <SliderRow label="Corners">
                            <Slider value={style.overlay.radius} min={0} max={32} step={1} format={(r) => `${r}`}
                                onChange={(r) => set('overlay', { radius: r }, true)} onSlide={onSlide} />
                        </SliderRow>
                        <Row label="Show">
                            {([['event', 'Event'], ['location', 'Location'], ['stacks', 'Stacks'], ['pot', 'Pot']] as const).map(([k, l]) => (
                                <Chip key={k} on={style.overlay[k]} onPress={() => set('overlay', { [k]: !style.overlay[k] })}>
                                    {style.overlay[k] ? <Icon name="check" size={13} color="#FFFFFF" /> : null}
                                    <Text style={s.chipText}>{l}</Text>
                                </Chip>
                            ))}
                        </Row>
                    </>
                ) : null}

                {tab === 'stamp' ? (
                    <>
                        <View style={[s.stampPreview, { backgroundColor: style.stamp.bg, opacity: style.stamp.alpha }]}><Text style={[s.stampPreviewText, { color: style.stamp.color }]}>WIN</Text></View>
                        <ColorRow label="Background" value={style.stamp.bg} onChange={(v) => set('stamp', { bg: v ?? '#7C5CFF' })} />
                        <ColorRow label="Text" value={style.stamp.color} onChange={(v) => set('stamp', { color: v ?? '#FFFFFF' })} />
                        {opacity('Stamp opacity', style.stamp.alpha, (a) => set('stamp', { alpha: a }, true))}
                        <Text style={s.hint}>Pick which stamp shows with the Stamp tool.</Text>
                    </>
                ) : null}
            </ScrollView>
        </Panel>
    );
}

/** A mini overlay in the preset's colours, so presets read at a glance. */
function PresetTile({ preset, on, onPress, onLongPress }: { preset: ReelStyle; on: boolean; onPress: () => void; onLongPress?: () => void }) {
    const { c } = useTheme();
    const o = preset.overlay;
    return (
        <Pressable onPress={onPress} onLongPress={onLongPress} style={{ width: 92, gap: 6 }} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${preset.name} style`}>
            <View style={[s.tile, { borderColor: on ? c.accentInk : 'rgba(255,255,255,0.12)', borderWidth: on ? 2 : 1 }]}>
                <View style={[s.tileHook, { backgroundColor: preset.hook.bg ?? 'transparent' }]}>
                    <Text style={[{ fontSize: 9, color: preset.hook.color }, TEXT_FAMILY[preset.hook.font]]} numberOfLines={1}>{preset.hook.caps ? 'HOOK' : 'Hook'}</Text>
                </View>
                <View style={[s.tileCard, { backgroundColor: withAlpha(o.bg, o.opacity), borderRadius: o.radius / 4 }]}>
                    <View style={[s.tileRow, { borderColor: o.accent }]}><Text style={{ fontSize: 8, color: o.win, fontFamily: font.monoMedium }}>68%</Text></View>
                    <View style={[s.tileBar, { backgroundColor: o.accent }]} />
                </View>
            </View>
            <Text style={[s.tileName, { color: on ? '#FFFFFF' : MUTED }]} numberOfLines={1}>{preset.name}</Text>
        </Pressable>
    );
}

function SliderRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <View style={{ gap: 2 }}>
            <Text style={s.label}>{label}</Text>
            {children}
        </View>
    );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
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
    return (
        <Pressable onPress={() => { void Haptics.selectionAsync(); onPress(); }}
            style={[s.chip, { backgroundColor: on ? c.accent : '#24242E' }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
            {children}
        </Pressable>
    );
}

/** Swatches, plus a hex field for any colour; `allowNone` adds "None" (the hook box). */
function ColorRow({ label, value, onChange, allowNone = false }: { label: string; value: string | null; onChange: (v: string | null) => void; allowNone?: boolean }) {
    const { c } = useTheme();
    const [hex, setHex] = useState('');
    const commit = () => { if (isHex(hex)) { onChange(normalizeHex(hex)); setHex(''); } };
    const current = value?.toUpperCase() ?? null;
    return (
        <Row label={label}>
            {allowNone ? (
                <Pressable onPress={() => onChange(null)} accessibilityLabel={`${label}: none`}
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
                    placeholderTextColor="rgba(255,255,255,0.4)" autoCapitalize="characters" autoCorrect={false} maxLength={7}
                    style={s.hexInput} returnKeyType="done" onSubmitEditing={commit} onBlur={commit} />
            </View>
        </Row>
    );
}

const s = StyleSheet.create({
    label: { fontFamily: font.sansMedium, fontSize: 11, color: MUTED, letterSpacing: 0.3 },
    hint: { fontFamily: font.sans, fontSize: 11, color: 'rgba(255,255,255,0.45)' },
    chip: { height: 32, minWidth: 40, paddingHorizontal: 12, borderRadius: radius.full, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
    chipText: { fontFamily: font.sansMedium, fontSize: 13, color: '#FFFFFF' },
    swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
    none: { backgroundColor: '#1C1C24', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    noneLine: { width: 34, height: 2, backgroundColor: '#FF6B6B', transform: [{ rotate: '-45deg' }] },
    hexBox: { height: 32, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: radius.full, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: '#1C1C24' },
    hexDot: { width: 16, height: 16, borderRadius: 8 },
    hexHash: { fontFamily: font.monoMedium, fontSize: 13, color: MUTED },
    hexInput: { width: 66, padding: 0, fontFamily: font.monoMedium, fontSize: 13, color: '#FFFFFF' },
    saveRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    input: { flex: 1, height: 40, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: '#1C1C24', fontFamily: font.sans, fontSize: 14, color: '#FFFFFF' },
    saveBtn: { height: 40, paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: '#7C5CFF', justifyContent: 'center' },
    saveText: { fontFamily: font.sansSemiBold, fontSize: 14, color: '#FFFFFF' },
    tile: { height: 108, borderRadius: 12, backgroundColor: '#2A3B55', overflow: 'hidden', padding: 7, justifyContent: 'space-between' },
    tileHook: { alignSelf: 'center', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
    tileCard: { padding: 5, gap: 4 },
    tileRow: { height: 16, borderWidth: 1, borderRadius: 3, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 3 },
    tileBar: { height: 5, borderRadius: 2 },
    tileName: { fontFamily: font.sansMedium, fontSize: 12, textAlign: 'center' },
    stampPreview: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 10, transform: [{ rotate: '-6deg' }], marginVertical: 4 },
    stampPreviewText: { fontFamily: font.display, fontSize: 18, letterSpacing: 0.5 },
});
