// components/cs/controls.tsx
//
// Interactive building blocks of the redesign: the capsule button, the round
// icon button, the selectable option card and the mono-caps badge. They match
// the Button / Icon button / Badge components on the Figma Foundations page.

import React, { useRef } from 'react';
import {
    ActivityIndicator, Animated, Pressable, StyleSheet, Text, View,
    type StyleProp, type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'light' | 'destructive';

const buttonTones = (c: Palette): Record<ButtonVariant, { bg: string; fg: string; border?: string }> => ({
    primary: { bg: c.accent, fg: c.onAccent },
    secondary: { bg: c.raised, fg: c.text, border: c.borderStrong },
    ghost: { bg: 'transparent', fg: c.text },
    light: { bg: c.text, fg: c.canvas },
    destructive: { bg: c.negativeSoft, fg: c.negative },
});

function usePressScale() {
    const scale = useRef(new Animated.Value(1)).current;
    const to = (value: number) => Animated.spring(scale, { toValue: value, useNativeDriver: true, speed: 40, bounciness: 4 }).start();
    return { scale, onPressIn: () => to(0.97), onPressOut: () => to(1) };
}

/** Capsule button. `size="lg"` is full width (block); `size="sm"` hugs its label. */
export function Button({ label, onPress, variant = 'primary', size = 'lg', icon, iconNode, loading = false, disabled = false, style }: {
    label: string;
    onPress: () => void;
    variant?: ButtonVariant;
    size?: 'lg' | 'sm';
    icon?: IconName;
    /** For marks that bring their own colours, such as the Google "G". */
    iconNode?: React.ReactNode;
    loading?: boolean;
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color, t: type } = useTheme();
    const tone = buttonTones(color)[variant];
    const press = usePressScale();
    const lg = size === 'lg';
    const inactive = disabled || loading;

    return (
        <Animated.View style={[{ transform: [{ scale: press.scale }] }, lg && { alignSelf: 'stretch' }, style]}>
            <Pressable
                onPress={onPress}
                onPressIn={() => {
                    // Same feel as the old PrimaryButton: a medium tap as the finger lands.
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    press.onPressIn();
                }}
                onPressOut={press.onPressOut}
                disabled={inactive}
                accessibilityRole="button"
                accessibilityState={{ disabled: inactive, busy: loading }}
                style={[
                    styles.button,
                    lg ? styles.buttonLg : styles.buttonSm,
                    { backgroundColor: tone.bg, opacity: disabled ? 0.35 : 1 },
                    tone.border && { borderWidth: 1, borderColor: tone.border },
                    variant === 'primary' && [styles.primaryGlow, { shadowColor: color.accent }],
                ]}
            >
                {loading ? (
                    <ActivityIndicator color={tone.fg} />
                ) : (
                    <>
                        {iconNode ?? (icon && <Icon name={icon} size={lg ? 20 : 18} color={tone.fg} />)}
                        <Text style={[lg ? type.labelL : type.labelM, { color: tone.fg }]}>{label}</Text>
                    </>
                )}
            </Pressable>
        </Animated.View>
    );
}

/** Round icon button. `glass` sits over photos, `raised` in toolbars, `accent` is the floating action. */
export function IconButton({ icon, onPress, variant = 'raised', size = 44, iconColor, accessibilityLabel, style }: {
    icon: IconName;
    onPress: () => void;
    variant?: 'glass' | 'raised' | 'accent' | 'plain';
    size?: number;
    iconColor?: string;
    accessibilityLabel: string;
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color } = useTheme();
    const bg = { glass: color.glass, raised: color.raised, accent: color.accent, plain: 'transparent' }[variant];
    const border = variant === 'glass' ? color.borderStrong : variant === 'raised' ? color.borderSubtle : undefined;
    const fg = iconColor ?? (variant === 'accent' ? color.onAccent : color.text);
    return (
        <Pressable
            onPress={onPress}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            style={({ pressed }) => [
                { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 },
                border && { borderWidth: 1, borderColor: border },
                style,
            ]}
        >
            <Icon name={icon} size={size >= 56 ? 24 : 20} color={fg} />
        </Pressable>
    );
}

/** Mono-caps status / tag pill. */
export function Badge({ label, tone = 'accent', dot = false, style }: {
    label: string;
    tone?: 'accent' | 'positive' | 'amber' | 'negative' | 'neutral' | 'solid';
    dot?: boolean;
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color, t: type } = useTheme();
    const [bg, fg] = {
        accent: [color.accentSoft, color.accentInk],
        positive: [color.positiveSoft, color.positive],
        amber: [color.amberSoft, color.amber],
        negative: [color.negativeSoft, color.negative],
        neutral: [color.raised, color.textSecondary],
        solid: [color.accent, color.onAccent],
    }[tone];
    return (
        <View style={[styles.badge, { backgroundColor: bg }, style]}>
            {dot && <View style={[styles.badgeDot, { backgroundColor: fg }]} />}
            <Text style={[type.overline, { color: fg }]}>{label}</Text>
        </View>
    );
}

/** A selectable answer card: icon tile, title, optional subtitle, and a checkbox or radio. */
export function OptionCard({ title, subtitle, icon, selected, onPress, kind = 'check' }: {
    title: string;
    subtitle?: string;
    icon: IconName;
    selected: boolean;
    onPress: () => void;
    kind?: 'check' | 'radio';
}) {
    const { c: color, t: type } = useTheme();
    return (
        <Pressable
            onPress={() => {
                void Haptics.selectionAsync();
                onPress();
            }}
            accessibilityRole={kind === 'check' ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [
                styles.option, { backgroundColor: color.surface, borderColor: color.borderSubtle },
                selected && { backgroundColor: color.raised, borderColor: color.accentInk, borderWidth: 1.5 },
                pressed && { opacity: 0.85 },
            ]}
        >
            <View style={[styles.optionTile, { backgroundColor: selected ? color.accentSoft : color.raised }]}>
                <Icon name={icon} size={22} color={selected ? color.accentInk : color.textSecondary} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
                <Text style={type.labelL}>{title}</Text>
                {subtitle ? <Text style={[type.bodyS, { color: color.textSecondary }]}>{subtitle}</Text> : null}
            </View>
            <View style={[kind === 'check' ? styles.checkbox : styles.radio, selected ? { backgroundColor: color.accent } : { borderWidth: 1.5, borderColor: color.borderStrong }]}>
                {selected && <Icon name="check" size={16} color={color.onAccent} />}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    button: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        borderRadius: radius.full,
    },
    buttonLg: { height: 56, paddingHorizontal: 24 },
    buttonSm: { height: 40, paddingHorizontal: 16, alignSelf: 'flex-start' },
    primaryGlow: {
        shadowOpacity: 0.28, shadowRadius: 18, shadowOffset: { width: 0, height: 8 },
        borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.45)',
    },
    badge: {
        flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
        paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.full,
    },
    badgeDot: { width: 6, height: 6, borderRadius: 3 },
    option: {
        flexDirection: 'row', alignItems: 'center', gap: 14,
        paddingLeft: 14, paddingRight: 16, paddingVertical: 14,
        borderRadius: radius.lg, borderWidth: 1,
    },
    optionTile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    checkbox: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
    radio: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
