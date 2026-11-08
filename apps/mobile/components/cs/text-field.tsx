// components/cs/text-field.tsx
//
// Text input with the mono overline label used across the redesign. The border
// turns lime on focus and red when there is an error.

import React, { forwardRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';

type Props = TextInputProps & { label: string; error?: string | null; mono?: boolean };

export const TextField = forwardRef<TextInput, Props>(function TextField({ label, error, mono, style, onFocus, onBlur, ...input }, ref) {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const [focused, setFocused] = useState(false);
    const border = error ? c.negative : focused ? c.accent : c.borderStrong;
    return (
        <View style={styles.wrap}>
            <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
            <TextInput
                ref={ref}
                placeholderTextColor={c.textTertiary}
                selectionColor={c.accentInk}
                onFocus={(e) => { setFocused(true); onFocus?.(e); }}
                onBlur={(e) => { setFocused(false); onBlur?.(e); }}
                style={[
                    styles.input,
                    { borderColor: border, borderWidth: focused || error ? 1.5 : 1, fontFamily: mono ? font.monoMedium : font.sans },
                    style,
                ]}
                {...input}
            />
            {error ? <Text style={[t.bodyS, { color: c.negative }]}>{error}</Text> : null}
        </View>
    );
});

const makeStyles = (c: Palette) => StyleSheet.create({
    wrap: { gap: 8 },
    input: {
        height: 54, borderRadius: radius.md, paddingHorizontal: 16,
        backgroundColor: c.sunken, color: c.text, fontSize: 17,
    },
});
