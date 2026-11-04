// components/event/form-field.tsx
//
// Themed form fields of New event — 2 details (Figma 58:771): mono overline
// label over a 54pt box that outlines in lime while focused, with an optional
// action on the right (GPS lookup) and a resting display value (grouped
// numbers, a readable date) that switches to the raw text while editing.

import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import { font, radius, type Palette, type TypeScale } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';

export function FormField({
    label, value, onChangeText, placeholder, display, mono = false, keyboardType, autoFocus, hint,
    action, autoCapitalize,
}: {
    label: string;
    value: string;
    onChangeText: (v: string) => void;
    placeholder?: string;
    /** Shown instead of `value` while the field is not focused. */
    display?: string;
    mono?: boolean;
    keyboardType?: KeyboardTypeOptions;
    autoFocus?: boolean;
    hint?: string;
    action?: { icon: IconName; label: string; onPress: () => void; busy?: boolean; active?: boolean };
    autoCapitalize?: 'none' | 'sentences' | 'words';
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [focused, setFocused] = useState(false);
    return (
        <View style={s.group}>
            <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
            <View style={[s.box, focused && s.focused]}>
                <TextInput
                    value={focused || display === undefined ? value : display}
                    onChangeText={onChangeText}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    placeholder={placeholder}
                    placeholderTextColor={c.textTertiary}
                    selectionColor={c.accentInk}
                    keyboardType={keyboardType}
                    autoFocus={autoFocus}
                    autoCapitalize={autoCapitalize}
                    style={[s.input, { fontFamily: mono ? font.monoMedium : font.sans }]}
                />
                {action ? (
                    <Pressable
                        onPress={action.onPress}
                        disabled={action.busy}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={action.label}
                        style={({ pressed }) => [s.action, { backgroundColor: action.active || action.busy ? c.accentSoft : c.raised }, pressed && { opacity: 0.7 }]}
                    >
                        {action.busy
                            ? <ActivityIndicator size="small" color={c.accentInk} />
                            : <Icon name={action.icon} size={18} color={action.active ? c.accentInk : c.textSecondary} />}
                    </Pressable>
                ) : null}
            </View>
            {hint ? <Text style={[t.bodyS, { color: c.textTertiary }]}>{hint}</Text> : null}
        </View>
    );
}

/** Same box as FormField, but a button: the currency picker. */
export function FieldButton({ label, value, onPress, open = false }: { label: string; value: string; onPress: () => void; open?: boolean }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <View style={s.group}>
            <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
            <Pressable onPress={onPress} accessibilityRole="button" style={[s.box, open && s.focused]}>
                <Text style={[t.bodyL, { flex: 1 }]}>{value}</Text>
                <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.textTertiary} />
            </Pressable>
        </View>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    group: { gap: 8 },
    box: {
        flexDirection: 'row', alignItems: 'center', gap: 10, height: 54, paddingLeft: 16, paddingRight: 8,
        backgroundColor: c.surface, borderRadius: radius.md, borderWidth: 1, borderColor: c.borderSubtle,
    },
    focused: { borderColor: c.accentInk, borderWidth: 1.5 },
    input: { flex: 1, height: '100%', color: c.text, fontSize: 17 },
    action: { width: 38, height: 38, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
});
