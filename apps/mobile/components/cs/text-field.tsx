// components/cs/text-field.tsx
//
// Text input with the mono overline label used across the redesign. The border
// turns lime on focus and red when there is an error.

import React, { forwardRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { color, font, radius, type } from '@/constants/design';

type Props = TextInputProps & { label: string; error?: string | null; mono?: boolean };

export const TextField = forwardRef<TextInput, Props>(function TextField({ label, error, mono, style, onFocus, onBlur, ...input }, ref) {
    const [focused, setFocused] = useState(false);
    const border = error ? color.negative : focused ? color.accent : color.borderStrong;
    return (
        <View style={styles.wrap}>
            <Text style={[type.overline, { color: color.textTertiary }]}>{label}</Text>
            <TextInput
                ref={ref}
                placeholderTextColor={color.textTertiary}
                selectionColor={color.accentInk}
                onFocus={(e) => { setFocused(true); onFocus?.(e); }}
                onBlur={(e) => { setFocused(false); onBlur?.(e); }}
                style={[
                    styles.input,
                    { borderColor: border, borderWidth: focused || error ? 1.5 : 1, fontFamily: mono ? font.monoMedium : font.sans },
                    style,
                ]}
                {...input}
            />
            {error ? <Text style={[type.bodyS, { color: color.negative }]}>{error}</Text> : null}
        </View>
    );
});

const styles = StyleSheet.create({
    wrap: { gap: 8 },
    input: {
        height: 54, borderRadius: radius.md, paddingHorizontal: 16,
        backgroundColor: color.sunken, color: color.text, fontSize: 17,
    },
});
