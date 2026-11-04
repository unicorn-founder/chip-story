// components/onboarding/step-shell.tsx
//
// The frame every onboarding step shares: back / progress / skip on top, the
// step's content in the middle, and the call to action pinned to the bottom.

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font, type } from '@/constants/design';
import { Icon } from '@/components/cs/icon';
import { Button } from '@/components/cs/controls';

export function StepShell({ progress, onBack, onSkip, cta, ctaDisabled, onNext, children }: {
    /** 0–1, or null to hide the progress row entirely. */
    progress: number | null;
    onBack?: () => void;
    onSkip?: () => void;
    cta: string;
    ctaDisabled?: boolean;
    onNext: () => void;
    children: React.ReactNode;
}) {
    const insets = useSafeAreaInsets();
    return (
        <View style={[styles.root, { paddingTop: insets.top + 4, paddingBottom: Math.max(insets.bottom, 16) }]}>
            {progress !== null && (
                <View style={styles.progressRow}>
                    <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
                        <Icon name="chevron-left" size={24} color={color.textSecondary} />
                    </Pressable>
                    <View style={styles.track}>
                        <View style={[styles.fill, { width: `${Math.max(3, progress * 100)}%` }]} />
                    </View>
                    <Pressable onPress={onSkip} disabled={!onSkip} hitSlop={10} accessibilityRole="button">
                        <Text style={[type.labelM, { color: color.textTertiary, opacity: onSkip ? 1 : 0 }]}>Skip</Text>
                    </Pressable>
                </View>
            )}
            <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ flexGrow: 1, paddingBottom: 16 }}
                showsVerticalScrollIndicator={false}
                bounces={false}
            >
                {children}
            </ScrollView>
            <View style={styles.footer}>
                <Button label={cta} onPress={onNext} disabled={ctaDisabled} />
            </View>
        </View>
    );
}

/** A headline with one phrase set in the italic serif, coloured. */
export function Headline({ text, italic, accent = color.accentInk, style }: {
    text: string;
    italic: string;
    accent?: string;
    style?: TextStyle;
}) {
    const i = text.lastIndexOf(italic);
    return (
        <Text style={[type.displayL, style]} accessibilityRole="header">
            {i < 0 ? text : (
                <>
                    {text.slice(0, i)}
                    <Text style={{ fontFamily: font.serifItalic, color: accent }}>{italic}</Text>
                    {text.slice(i + italic.length)}
                </>
            )}
        </Text>
    );
}

/** Overline + headline + body, as on every content step. */
export function StepCopy({ overline, overlineColor = color.accentInk, title, italic, accent, body }: {
    overline: string;
    overlineColor?: string;
    title: string;
    italic: string;
    accent?: string;
    body?: string;
}) {
    return (
        <View style={styles.copy}>
            <Text style={[type.overline, { color: overlineColor }]}>{overline}</Text>
            <Headline text={title} italic={italic} accent={accent} />
            {body ? <Text style={[type.bodyM, { color: color.textSecondary }]}>{body}</Text> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: color.canvas },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 12, paddingRight: 24, paddingBottom: 10 },
    back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
    track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: color.borderStrong, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3, backgroundColor: color.accent },
    copy: { gap: 12, paddingHorizontal: 24, paddingTop: 28 },
    footer: { paddingHorizontal: 24, paddingTop: 8 },
});
