// components/onboarding/step-shell.tsx
//
// The frame every onboarding step shares: back / progress / skip on top, the
// step's content in the middle, and the call to action (plus an optional
// second, quieter one) pinned to the bottom, above the keyboard.
//
// Moving between steps only the content changes: the header and the buttons
// stay put, and each step's content fades and slides in from its first frame
// (it mounts at opacity 0, so nothing flashes before the animation starts).
//
// Everything here reads the palette through useTheme(): onboarding follows the
// phone's light/dark setting, and the screens that render outside a theme
// provider (login, paywall, "You're in") get the dark palette as before.

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Button } from '@/components/cs/controls';
import { t as i18n } from '@/lib/i18n';

export function StepShell({ progress, onBack, onSkip, cta, ctaDisabled, ctaLoading, onNext, secondary, stepKey, direction = 1, children }: {
    /** 0–1, or null to hide the progress row entirely. */
    progress: number | null;
    onBack?: () => void;
    onSkip?: () => void;
    cta: string;
    ctaDisabled?: boolean;
    ctaLoading?: boolean;
    onNext: () => void;
    /** A ghost button under the call to action, e.g. "Not now". */
    secondary?: { label: string; onPress: () => void; disabled?: boolean };
    /** Changes with the step; the content animates in whenever it does. */
    stepKey?: string;
    /** 1 slides the new content in from the right (forward), -1 from the left. */
    direction?: 1 | -1;
    children: React.ReactNode;
}) {
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    return (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
            <View style={{ flex: 1, paddingTop: insets.top + 4, paddingBottom: Math.max(insets.bottom, 16) }}>
            {progress !== null && (
                <View style={styles.progressRow}>
                    <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel={i18n.common.back} style={styles.back}>
                        <Icon name="chevron-left" size={22} color={c.text} />
                    </Pressable>
                    <View style={styles.track}>
                        <View style={[styles.fill, { width: `${Math.max(3, progress * 100)}%` }]} />
                    </View>
                    <Pressable onPress={onSkip} disabled={!onSkip} hitSlop={10} accessibilityRole="button">
                        <Text style={[t.labelM, { color: c.textTertiary, opacity: onSkip ? 1 : 0 }]}>{i18n.common.skip}</Text>
                    </Pressable>
                </View>
            )}
            <ScrollView
                key={stepKey}
                style={{ flex: 1 }}
                contentContainerStyle={{ flexGrow: 1, paddingBottom: 16 }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                bounces={false}
            >
                {stepKey ? <StepEnter from={direction}>{children}</StepEnter> : children}
            </ScrollView>
            <View style={styles.footer}>
                <Button label={cta} onPress={onNext} disabled={ctaDisabled} loading={ctaLoading} />
                {secondary ? <Button label={secondary.label} variant="ghost" onPress={secondary.onPress} disabled={secondary.disabled} /> : null}
            </View>
            </View>
        </KeyboardAvoidingView>
    );
}

function StepEnter({ from, children }: { from: 1 | -1; children: React.ReactNode }) {
    const enter = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        Animated.timing(enter, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }, [enter]);
    const translateX = enter.interpolate({ inputRange: [0, 1], outputRange: [16 * from, 0] });
    return <Animated.View style={{ flexGrow: 1, opacity: enter, transform: [{ translateX }] }}>{children}</Animated.View>;
}

/** A headline with one phrase set apart in the accent colour. */
export function Headline({ text, italic, accent, style }: {
    text: string;
    italic?: string;
    accent?: string;
    style?: TextStyle;
}) {
    const { c, t } = useTheme();
    const i = italic ? text.lastIndexOf(italic) : -1;
    return (
        <Text style={[t.displayL, style]} accessibilityRole="header">
            {i < 0 || !italic ? text : (
                <>
                    {text.slice(0, i)}
                    <Text style={{ fontFamily: font.serifItalic, color: accent ?? c.accentInk }}>{italic}</Text>
                    {text.slice(i + italic.length)}
                </>
            )}
        </Text>
    );
}

/** Overline + headline + body, as on every content step. */
export function StepCopy({ overline, overlineColor, title, body }: {
    overline: string;
    overlineColor?: string;
    title: string;
    body?: string;
}) {
    const { c, t } = useTheme();
    return (
        <View style={copyStyles.copy}>
            <Text style={[t.overline, { color: overlineColor ?? c.accentInk }]}>{overline}</Text>
            <Headline text={title} style={t.displayM} />
            {body ? <Text style={[t.bodyM, { color: c.textSecondary }]}>{body}</Text> : null}
        </View>
    );
}

const copyStyles = StyleSheet.create({
    copy: { gap: 12, paddingHorizontal: 24, paddingTop: 18, paddingBottom: 20 },
});

const makeStyles = (c: ReturnType<typeof useTheme>['c']) => StyleSheet.create({
    root: { flex: 1, backgroundColor: c.canvas },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 16, paddingRight: 24, paddingBottom: 6 },
    back: {
        width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: c.sunken, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3, backgroundColor: c.accent },
    footer: { paddingHorizontal: 24, paddingTop: 8, gap: 6 },
});
