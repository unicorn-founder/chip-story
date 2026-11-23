// components/replay/sheets.tsx
//
// The small sheets Check the hand changes an assumption with: numbers (the
// blinds, stacks, the open size), a line of text (the villain's cards) and a
// choice (your seat, how many were dealt in). Each applies once, on its
// button, and closes.

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { SheetGrabber } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { t as tr } from '@/lib/i18n';

export type FieldsSheet =
    | { kind: 'numbers'; title: string; fields: { label: string; value: number }[]; onApply: (values: number[]) => void }
    | { kind: 'text'; title: string; label: string; placeholder: string; value: string; onApply: (value: string) => void }
    | { kind: 'choice'; title: string; options: { label: string; value: string }[]; value: string; onApply: (value: string) => void };

export function AssumptionSheet({ sheet, onClose }: { sheet: FieldsSheet | null; onClose: () => void }) {
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [values, setValues] = useState<string[]>([]);
    const [text, setText] = useState('');

    useEffect(() => {
        if (sheet?.kind === 'numbers') setValues(sheet.fields.map((f) => String(f.value)));
        if (sheet?.kind === 'text') setText(sheet.value);
    }, [sheet]);

    const apply = () => {
        if (!sheet) return;
        if (sheet.kind === 'numbers') sheet.onApply(values.map((v, i) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : sheet.fields[i].value; }));
        if (sheet.kind === 'text') sheet.onApply(text.trim());
        onClose();
    };

    return (
        <SheetModal visible={!!sheet} onClose={onClose} avoidKeyboard>
            <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
                <SheetGrabber />
                <Text style={t.titleM}>{sheet?.title}</Text>
                {sheet?.kind === 'numbers' ? sheet.fields.map((f, i) => (
                    <View key={f.label} style={s.field}>
                        <Text style={[t.labelS, { color: c.textTertiary }]}>{f.label}</Text>
                        <TextInput
                            value={values[i] ?? ''} onChangeText={(v) => setValues((xs) => xs.map((x, k) => (k === i ? v : x)))}
                            keyboardType="decimal-pad" style={[t.bodyL, s.input]} selectTextOnFocus accessibilityLabel={f.label}
                        />
                    </View>
                )) : null}
                {sheet?.kind === 'text' ? (
                    <View style={s.field}>
                        <Text style={[t.labelS, { color: c.textTertiary }]}>{sheet.label}</Text>
                        <TextInput value={text} onChangeText={setText} placeholder={sheet.placeholder} placeholderTextColor={c.textTertiary} autoCapitalize="none" autoCorrect={false} style={[t.bodyL, s.input]} autoFocus accessibilityLabel={sheet.label} />
                    </View>
                ) : null}
                {sheet?.kind === 'choice' ? (
                    <View style={s.choices}>
                        {sheet.options.map((o) => {
                            const on = o.value === sheet.value;
                            return (
                                <Pressable key={o.value} onPress={() => { sheet.onApply(o.value); onClose(); }} accessibilityRole="button" accessibilityState={{ selected: on }} style={[s.choice, on && s.choiceOn]}>
                                    <Text style={[t.labelM, { color: on ? c.onAccent : c.text }]}>{o.label}</Text>
                                </Pressable>
                            );
                        })}
                    </View>
                ) : null}
                {sheet && sheet.kind !== 'choice' ? <Button label={tr.replay.check.apply} onPress={apply} /> : null}
            </View>
        </SheetModal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 8, gap: 14 },
    field: { gap: 6 },
    input: { color: c.text, backgroundColor: c.raised, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12 },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    choice: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: c.raised },
    choiceOn: { backgroundColor: c.accent },
});
