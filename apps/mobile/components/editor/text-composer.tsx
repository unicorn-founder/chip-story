// components/editor/text-composer.tsx
//
// Writing and styling text, the same in every editor (story, chart, recap and
// the hand reel), as in CapCut: a bar docked above the keyboard with the input
// and ✓, the fonts, the colours and the Label (a box behind the text). The
// text itself changes live on the canvas, where it sits, at its own size and
// rotation; nothing is drawn over the canvas while you type. The hand reel
// adds its hook ideas as chips above the input.

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { t } from '@/lib/i18n';
import { useEditorColors } from './chrome';
import { TEXT_COLORS, TEXT_FONTS, type TextFont } from './model';
import { TEXT_FAMILY } from './stickers';

export function TextComposer({ value, onChange, onDone, font: current, onFont, color, onColor, label, onLabel, ideas, bottom, inset, onHeight }: {
    value: string;
    onChange: (text: string) => void;
    /** ✓, Done or the keyboard's return: keep the text (an empty one is dropped). */
    onDone: () => void;
    font: TextFont; onFont: (f: TextFont) => void;
    color: string; onColor: (c: string) => void;
    label: boolean; onLabel: () => void;
    /** Ready-made lines (the hand reel's hook ideas); tapping one replaces the text. */
    ideas?: string[];
    /** Distance from the bottom of the screen: the keyboard's height, 0 without one. */
    bottom: number;
    /** The safe area below the bar when it sits on the screen's edge; the bar's colour fills it. */
    inset: number;
    /** The bar's height, so the editor can fit the canvas above it. */
    onHeight: (h: number) => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const tap = (fn: () => void) => () => { void Haptics.selectionAsync(); fn(); };
    return (
        <View style={[s.bar, { bottom, paddingBottom: 10 + inset, backgroundColor: e.deck, borderTopColor: e.line }]} onLayout={(ev: LayoutChangeEvent) => onHeight(ev.nativeEvent.layout.height)}>
            {ideas?.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={s.row}>
                    {ideas.map((h) => (
                        <Pressable key={h} onPress={tap(() => onChange(h))} style={[s.pill, { backgroundColor: h === value ? c.accent : e.chip }]}>
                            <Text style={[s.pillText, { color: h === value ? c.onAccent : c.text }]} numberOfLines={1}>{h}</Text>
                        </Pressable>
                    ))}
                </ScrollView>
            ) : null}

            <View style={[s.inputRow, { paddingHorizontal: 16 }]}>
                <TextInput
                    value={value}
                    onChangeText={onChange}
                    autoFocus
                    multiline
                    blurOnSubmit
                    returnKeyType="done"
                    onSubmitEditing={onDone}
                    placeholder={t.editor.composer.placeholder}
                    placeholderTextColor={c.textTertiary}
                    selectionColor={c.accentInk}
                    maxLength={120}
                    style={[s.input, { backgroundColor: e.track, color: c.text }]}
                />
                <Pressable onPress={onDone} accessibilityRole="button" accessibilityLabel={t.common.done} style={[s.done, { backgroundColor: c.accent }]}>
                    <Icon name="check" size={18} color={c.onAccent} />
                </Pressable>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={s.row}>
                {TEXT_FONTS.map((f) => (
                    <Pressable key={f.key} onPress={tap(() => onFont(f.key))} style={[s.pill, { backgroundColor: current === f.key ? c.accent : e.chip }]}>
                        <Text style={[{ fontSize: 14, color: current === f.key ? c.onAccent : c.text }, TEXT_FAMILY[f.key]]}>{f.label}</Text>
                    </Pressable>
                ))}
            </ScrollView>

            <View style={[s.row, { paddingHorizontal: 16 }]}>
                {TEXT_COLORS.map((col) => (
                    <Pressable key={col} onPress={tap(() => onColor(col))} accessibilityLabel={t.editor.composer.colour(col)}
                        style={[s.dot, { backgroundColor: col, borderColor: color.toUpperCase() === col.toUpperCase() ? c.accentInk : e.ring, borderWidth: color.toUpperCase() === col.toUpperCase() ? 3 : 1 }]} />
                ))}
                <View style={{ flex: 1 }} />
                <Pressable onPress={tap(onLabel)} style={[s.pill, { backgroundColor: label ? c.accent : e.chip }]} accessibilityState={{ selected: label }}>
                    <Text style={[s.pillText, { color: label ? c.onAccent : c.text }]}>{t.editor.composer.label}</Text>
                </Pressable>
            </View>
        </View>
    );
}

const s = StyleSheet.create({
    bar: { position: 'absolute', left: 0, right: 0, paddingTop: 10, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
    inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
    input: { flex: 1, minHeight: 42, maxHeight: 96, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, borderRadius: radius.md, fontFamily: font.sans, fontSize: 16 },
    done: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    pill: { height: 34, paddingHorizontal: 14, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', maxWidth: 280 },
    pillText: { fontFamily: font.sansMedium, fontSize: 13 },
    dot: { width: 30, height: 30, borderRadius: 15 },
});
