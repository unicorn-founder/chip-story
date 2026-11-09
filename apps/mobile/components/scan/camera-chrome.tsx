// components/scan/camera-chrome.tsx
//
// The pieces laid over the live viewfinder (Figma "v2 · Camera — stack mode",
// "Camera — first-time tip", "Camera — angle + retake reason"): the event
// pill, the angle badge, the hint pill, the retake banner, the capture-mode
// row, the shutter and the first-time tip card. The camera always renders
// dark, so these read the dark palette (no AppThemeProvider above them).

import React from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { radius } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import type { Palette } from '@/constants/design';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { lang, t as i18n } from '@/lib/i18n';

const copy = i18n.chips.camera;

/** Event name with a chevron, centred in the top bar. Tapping it changes the event. */
export function EventPill({ name, onPress }: { name: string | null; onPress?: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <Pressable onPress={onPress} disabled={!onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={i18n.chips.changeEvent} style={({ pressed }) => [s.eventPill, pressed && { opacity: 0.7 }]}>
            <View style={[s.dot, { backgroundColor: c.accent }]} />
            <Text style={[t.labelM, { flexShrink: 1 }]} numberOfLines={1}>{name ?? copy.event}</Text>
            {onPress ? <Icon name="chevron-down" size={14} color={c.textSecondary} /> : null}
        </Pressable>
    );
}

/** "✓ 30° · good angle" in lime, or "⚠ 12° · tilt the phone down" in amber. */
export function AngleBadge({ angle, ok, opacity }: { angle: number; ok: boolean; opacity?: Animated.AnimatedInterpolation<number> | number }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const tint = ok ? c.accentInk : c.amber;
    const label = ok ? copy.goodAngle : angle < 15 ? copy.tiltDown : copy.tiltUp;
    return (
        <Animated.View style={[s.angle, { opacity: opacity ?? 1 }]}>
            <Icon name={ok ? 'check' : 'alert'} size={14} color={tint} />
            <Text style={[t.numS, { color: tint }]}>{`${angle}° · ${label}`}</Text>
        </Animated.View>
    );
}

/** Dark glass pill with one line of guidance, under the brackets. */
export function HintPill({ text }: { text: string }) {
    const { t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <View style={s.hint}>
            <Text style={t.bodyS}>{text}</Text>
        </View>
    );
}

/**
 * Why the last shot was bounced. The pipeline's reasons are one or two
 * sentences: with two, the first is what went wrong and the rest is the fix,
 * which is how the Figma banner splits its title and body. They are English,
 * so only English splits them; other languages keep their own title and show
 * the reason whole.
 */
export function RetakeBanner({ reason, onDismiss }: { reason: string; onDismiss: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const sentences = reason.match(/[^.!?]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [reason];
    const twoPart = lang === 'en' && sentences.length >= 2;
    const first = sentences[0].replace(/[.!?]+$/, '');
    const title = twoPart ? copy.lastPhoto(`${first.charAt(0).toLowerCase()}${first.slice(1)}`) : copy.needsRetake;
    const body = twoPart ? sentences.slice(1).join(' ') : reason;
    return (
        <Pressable onPress={onDismiss} accessibilityRole="alert" accessibilityHint={copy.dismissHint} style={[s.banner, { borderColor: c.amber }]}>
            <Icon name="alert" size={20} color={c.amber} />
            <View style={{ flex: 1, gap: 4 }}>
                <Text style={t.labelM}>{title}</Text>
                <Text style={[t.bodyS, { color: c.textSecondary }]}>{body}</Text>
            </View>
        </Pressable>
    );
}

export type CaptureMode = 'chipFace' | 'stack' | 'hand' | 'type';

const MODES: { key: CaptureMode; label: string }[] = [
    { key: 'chipFace', get label() { return copy.modes.chipFace; } },
    { key: 'stack', get label() { return copy.modes.stack; } },
    { key: 'hand', get label() { return copy.modes.hand; } },
    { key: 'type', get label() { return copy.modes.type; } },
];

/** CHIP FACE · STACK · HAND · TYPE. Modes without a handler are shown but not tappable yet. */
export function ModeSwitcher({ active, onSelect }: { active: CaptureMode; onSelect: Partial<Record<CaptureMode, () => void>> }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <View style={s.modes}>
            {MODES.map((m) => {
                const handler = onSelect[m.key];
                const isActive = m.key === active;
                return (
                    <Pressable
                        key={m.key}
                        onPress={handler ? () => { void Haptics.selectionAsync(); handler(); } : undefined}
                        disabled={isActive || !handler}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isActive, disabled: !isActive && !handler }}
                    >
                        <Text style={[t.overline, { color: isActive ? c.accentInk : handler ? c.textSecondary : c.textTertiary, opacity: isActive || handler ? 1 : 0.6 }]}>
                            {m.label}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

export const SHUTTER = 80;

/** White ring, lime core. Dimmed while the angle is off or a shot is in flight. */
export function Shutter({ ready, busy, onPress, scale }: { ready: boolean; busy: boolean; onPress: () => void; scale: Animated.Value }) {
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <Animated.View style={{ transform: [{ scale }] }}>
            <Pressable
                onPress={onPress}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={i18n.chips.takePhoto}
                accessibilityState={{ disabled: busy || !ready }}
                style={[s.shutter, { borderColor: ready && !busy ? '#FFFFFF' : 'rgba(255,255,255,0.55)' }]}
            >
                <View style={[s.shutterCore, { backgroundColor: c.accent, opacity: ready && !busy ? 1 : 0.4 }]} />
            </Pressable>
        </Animated.View>
    );
}

/** "Three things for a good count", shown over the viewfinder the first time. */
export function FirstTimeTip({ onDismiss }: { onDismiss: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <Pressable style={s.tipScrim} onPress={onDismiss} accessibilityLabel={copy.dismissTip}>
            <Pressable style={[s.tipCard, { borderColor: c.accentInk }]} onPress={() => {}}>
                <View style={[s.tipTile, { backgroundColor: c.accent }]}>
                    <Icon name="zap" size={24} color={c.onAccent} />
                </View>
                <Text style={t.titleL}>{copy.tipTitle}</Text>
                <View style={{ gap: 12 }}>
                    {copy.tips.map((tip, i) => (
                        <View key={tip} style={s.tipRow}>
                            <View style={s.tipNum}>
                                <Text style={[t.numS, { color: c.accentInk }]}>{i + 1}</Text>
                            </View>
                            <Text style={[t.bodyM, { color: c.textSecondary, flex: 1 }]}>{tip}</Text>
                        </View>
                    ))}
                </View>
                <Button label={copy.gotIt} onPress={onDismiss} style={{ marginTop: 6 }} />
            </Pressable>
        </Pressable>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    eventPill: {
        flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 220,
        height: 36, paddingHorizontal: 14, borderRadius: radius.full,
        backgroundColor: c.glass, borderWidth: 1, borderColor: c.borderSubtle,
    },
    dot: { width: 7, height: 7, borderRadius: 4 },
    angle: {
        flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center',
        paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.full, backgroundColor: c.glass,
    },
    hint: {
        alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 8,
        borderRadius: radius.full, backgroundColor: c.glass,
    },
    banner: {
        flexDirection: 'row', alignItems: 'flex-start', gap: 12,
        paddingHorizontal: 16, paddingVertical: 14, borderRadius: radius.lg,
        borderWidth: 1, backgroundColor: c.glass,
    },
    modes: { flexDirection: 'row', justifyContent: 'center', gap: 22 },
    shutter: {
        width: SHUTTER, height: SHUTTER, borderRadius: SHUTTER / 2, borderWidth: 4,
        alignItems: 'center', justifyContent: 'center',
    },
    shutterCore: { width: 62, height: 62, borderRadius: 31 },
    tipScrim: {
        ...StyleSheet.absoluteFillObject, zIndex: 30,
        backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', paddingHorizontal: 24,
    },
    tipCard: {
        gap: 16, padding: 22, borderRadius: radius.xl, borderWidth: 1,
        backgroundColor: c.surface,
    },
    tipTile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    tipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    tipNum: {
        width: 22, height: 22, borderRadius: 11, backgroundColor: c.accentSoft,
        alignItems: 'center', justifyContent: 'center', marginTop: -1,
    },
});
