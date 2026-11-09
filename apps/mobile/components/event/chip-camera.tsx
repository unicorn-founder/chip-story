// components/event/chip-camera.tsx
//
// New event — chip face camera (Figma 59:781): one chip face inside a lime
// ring, the chip number and the chips already done in the header, the torch,
// what the last shot read ("Green · 1,000 read from the chip") and Done. The
// camera stays up between shots. Always dark, over the live picture.

import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView } from 'expo-camera';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { DarkTheme, useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import type { CameraStatus } from '@/components/event/chip-capture';
import { t as i18n } from '@/lib/i18n';

const RING = 216;

type Props = {
    cameraRef: React.Ref<CameraView>;
    capturing: boolean;
    onCapture: () => void;
    onDone: () => void;
    /** "Chip 3". */
    title: string;
    /** "White 100 · Red 500 done". */
    subtitle?: string;
    status: CameraStatus | null;
};

export function ChipFaceCamera(props: Props) {
    return (
        <DarkTheme screen>
            <Camera {...props} />
        </DarkTheme>
    );
}

function Camera({ cameraRef, capturing, onCapture, onDone, title, subtitle, status }: Props) {
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [torch, setTorch] = useState(false);

    return (
        <View style={s.root}>
            <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} />
            <View pointerEvents="none" style={s.scrim} />

            <View style={[s.top, { paddingTop: insets.top + 8 }]}>
                <IconButton icon="chevron-left" variant="glass" onPress={onDone} accessibilityLabel={i18n.common.back} />
                <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                    <Text style={t.titleM}>{title}</Text>
                    {subtitle ? <Text style={[t.bodyS, { color: c.textSecondary }]} numberOfLines={1}>{subtitle}</Text> : null}
                </View>
                <IconButton
                    icon="zap"
                    variant="glass"
                    iconColor={torch ? c.accentInk : c.text}
                    onPress={() => setTorch((v) => !v)}
                    accessibilityLabel={torch ? i18n.events.chipCamera.torchOff : i18n.events.chipCamera.torchOn}
                />
            </View>

            <View style={s.center} pointerEvents="none">
                <Text style={[t.bodyS, { color: c.textSecondary }]}>{i18n.events.chipCamera.fillCircle}</Text>
                <View style={s.ring}><View style={s.inner} /></View>
                <View style={{ minHeight: 44, justifyContent: 'center' }}>{status ? <StatusPill status={status} /> : null}</View>
            </View>

            <View style={[s.bottom, { paddingBottom: insets.bottom + 24 }]}>
                <Text style={[t.overline, { color: c.accentInk, textAlign: 'center' }]}>{i18n.events.chipCamera.chipFace}</Text>
                <View style={s.controls}>
                    <View style={s.side}>
                        <Pressable onPress={onDone} accessibilityRole="button" style={({ pressed }) => [s.done, pressed && { opacity: 0.7 }]}>
                            <Text style={t.labelM}>{i18n.common.done}</Text>
                        </Pressable>
                    </View>
                    <Pressable
                        onPress={onCapture}
                        disabled={capturing}
                        accessibilityRole="button"
                        accessibilityLabel={i18n.events.chipCamera.photograph}
                        style={({ pressed }) => [s.shutter, (pressed || capturing) && { transform: [{ scale: 0.94 }] }]}
                    >
                        <View style={[s.shutterInner, capturing && { opacity: 0.5 }]} />
                    </Pressable>
                    <View style={s.side} />
                </View>
            </View>
        </View>
    );
}

function StatusPill({ status }: { status: CameraStatus }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const copy = i18n.events.chipCamera;
    const text = {
        reading: copy.reading,
        read: status.kind === 'read' ? copy.read(status.label) : '',
        unread: copy.unread,
        multiple: copy.multiple,
        none: copy.none,
        failed: copy.failed,
    }[status.kind];
    const ok = status.kind === 'read';
    return (
        <View style={s.pill}>
            {status.kind === 'reading' ? (
                <ActivityIndicator size="small" color={c.accentInk} />
            ) : (
                <View style={[s.pillIcon, { backgroundColor: ok ? c.accent : c.amberSoft }]}>
                    <Icon name={ok ? 'check' : 'alert'} size={14} color={ok ? c.onAccent : c.amber} />
                </View>
            )}
            <Text style={t.labelM} numberOfLines={1}>{text}</Text>
        </View>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    root: { ...StyleSheet.absoluteFillObject, backgroundColor: c.sunken },
    scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.3)' },
    top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
    center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 22 },
    ring: {
        width: RING, height: RING, borderRadius: RING / 2, borderWidth: 3, borderColor: c.accentInk,
        alignItems: 'center', justifyContent: 'center',
    },
    inner: { width: RING - 36, height: RING - 36, borderRadius: (RING - 36) / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
    pill: {
        flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 320,
        paddingLeft: 10, paddingRight: 16, paddingVertical: 9, borderRadius: radius.full,
        backgroundColor: c.glass, borderWidth: 1, borderColor: c.borderStrong,
    },
    pillIcon: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
    bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 18 },
    controls: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24 },
    side: { flex: 1 },
    done: {
        alignSelf: 'flex-start', height: 40, paddingHorizontal: 18, borderRadius: radius.full, justifyContent: 'center',
        backgroundColor: c.glass, borderWidth: 1, borderColor: c.borderStrong,
    },
    shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: c.text, alignItems: 'center', justifyContent: 'center' },
    shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: c.accent },
});
