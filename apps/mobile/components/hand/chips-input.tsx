// components/hand/chips-input.tsx
//
// A chip amount field for the hand reel: accepts "95.3M", "450k" or
// "7,000,000" and tidies itself to "95.3M" when it loses focus.

import React, { useState } from 'react';
import { Platform, TextInput, type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { formatChips } from '@/lib/hand/hand';
import { parseChips } from '@/lib/hand/timeline';

/** Chip amount field that accepts "95.3M" / "450k" / "7,000,000". */
export function ChipsInput({ value, onChange, placeholder, style, autoFocus }: {
    value: number | null;
    onChange: (n: number | null) => void;
    placeholder?: string;
    style?: StyleProp<TextStyle>;
    autoFocus?: boolean;
}) {
    const { c, t } = useTheme();
    const [text, setText] = useState(value ? formatChips(value) : '');
    return (
        <TextInput
            value={text}
            onChangeText={(v) => { setText(v); onChange(parseChips(v)); }}
            onBlur={() => { const n = parseChips(text); setText(n ? formatChips(n) : ''); }}
            placeholder={placeholder ?? '—'}
            placeholderTextColor={c.textTertiary}
            keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus={autoFocus}
            style={[t.numM, { minWidth: 110, textAlign: 'right', padding: 0 }, style]}
        />
    );
}
