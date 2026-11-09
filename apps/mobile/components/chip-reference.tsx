// components/chip-reference.tsx
//
// The chip-reference UI shared by Add event (step 2), Chip types and the Set up
// chips modal: the chip-face camera, the per-chip card in its states (analysing,
// read, unread / failed, saved), the empty state and the pinned footer. Matches
// the Figma frames "Add event — 2 Chip setup", "Chip camera — photograph chip
// face", "Chip types — manage" and "Set up chips — modal". The screens own their
// state, camera and API calls; everything here only renders.

import React, { useState } from 'react';
import {
    ActivityIndicator, Animated, Image, Pressable, StyleSheet, Text, TextInput, View,
    type StyleProp, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView } from 'expo-camera';
import { chipColor, color, radius, type } from '@/constants/design';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { FrameBrackets, Glow, PokerChip } from '@/components/cs/art';
import { Icon } from '@/components/cs/icon';
import { colorLabel } from '@/components/event/chip-capture';
import { formatNumber, t } from '@/lib/i18n';

const copy = t.chips.chipSetup;

/** A chip being set up: a photo, what the analysis read from it, and whether it is already saved. */
export interface ChipDraft {
    id: string;
    uri: string;
    value: number | null;
    color: string | null;
    colorName: string | null;
    analyzing: boolean;
    error: 'error' | 'inconclusive' | null;
    existing?: boolean; // already saved in DB
}

/** What the chip value fields always did: parseInt of the typed text. */
export function parseChipValue(text: string): number | null {
    const n = parseInt(text, 10);
    return isNaN(n) ? null : n;
}

/** Grouped for display ("25,000"), without rounding fractional values from the analysis. */
export function formatChipValue(value: number): string {
    return Number.isInteger(value) ? formatNumber(value) : String(value);
}

// ── Camera ────────────────────────────────────────────────────

const VIEWFINDER = 270;

export function ChipFaceCamera({ cameraRef, tiltAngle, angleOk = true, capturing, flashAnim, shutterScale, onClose, onCapture }: {
    cameraRef: React.Ref<CameraView>;
    tiltAngle: number;
    angleOk?: boolean;
    capturing: boolean;
    flashAnim: Animated.Value;
    shutterScale: Animated.Value;
    onClose: () => void;
    onCapture: () => void;
}) {
    const insets = useSafeAreaInsets();
    const tint = angleOk ? color.accentInk : color.negative;

    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color.sunken }]}>
            <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" />
            <Animated.View pointerEvents="none" style={[styles.flash, { opacity: flashAnim }]} />

            <View style={[styles.camTop, { top: insets.top }]}>
                <IconButton icon="close" variant="glass" onPress={onClose} accessibilityLabel={copy.closeCamera} />
                <Text style={type.titleM}>{copy.cameraTitle}</Text>
                <View style={{ width: 44 }} />
            </View>

            <View style={[styles.camCenter, { paddingTop: insets.top + 44, paddingBottom: insets.bottom + 150 }]} pointerEvents="none">
                <FrameBrackets width={VIEWFINDER} height={VIEWFINDER} tint={tint} arm={44} stroke={4} />
                <View style={styles.guidance}>
                    <Badge
                        dot
                        tone={angleOk ? 'accent' : 'negative'}
                        label={angleOk ? copy.goodAngle(tiltAngle) : copy.pointDown(tiltAngle)}
                    />
                    <Text style={[type.bodyM, { color: color.textSecondary, textAlign: 'center' }]}>{copy.cameraHint}</Text>
                </View>
            </View>

            <View style={[styles.camBottom, { paddingBottom: insets.bottom + 38 }]}>
                <Animated.View style={{ transform: [{ scale: shutterScale }] }}>
                    <Pressable
                        onPress={onCapture}
                        disabled={capturing}
                        accessibilityRole="button"
                        accessibilityLabel={t.chips.takePhoto}
                        style={[styles.shutter, (!angleOk || capturing) && { opacity: 0.4 }]}
                    >
                        <View style={[styles.shutterInner, { backgroundColor: angleOk ? color.accent : color.textTertiary }]} />
                    </Pressable>
                </Animated.View>
            </View>
        </View>
    );
}

// ── Chip card ─────────────────────────────────────────────────

/** The chip's photo in a sunken circle, or a drawn chip in its colour when there is no photo. */
export function ChipPhoto({ uri, hex, size = 64, dim = false }: { uri?: string | null; hex?: string | null; size?: number; dim?: boolean }) {
    return (
        <View style={[styles.photo, { width: size, height: size, borderRadius: size / 2, opacity: dim ? 0.6 : 1 }]}>
            {uri ? (
                <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} />
            ) : (
                <PokerChip base={hex || color.textTertiary} size={size * 0.875} />
            )}
        </View>
    );
}

function ValueInput({ value, onChange, editable = true }: { value: number | null; onChange: (v: number | null) => void; editable?: boolean }) {
    const [focused, setFocused] = useState(false);
    return (
        <View style={[styles.valueInput, { borderColor: focused ? color.accentInk : color.borderStrong }]}>
            <Text style={[type.overline, { color: color.textTertiary }]}>{copy.value}</Text>
            <TextInput
                style={[type.numM, styles.valueText]}
                // Grouped at rest; the plain number while editing, so parseInt reads it back whole.
                value={value === null ? '' : focused ? String(value) : formatChipValue(value)}
                onChangeText={(v) => onChange(parseChipValue(v))}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={color.textTertiary}
                selectionColor={color.accentInk}
                editable={editable}
            />
        </View>
    );
}

function ManualField({ label, value, onChangeText, placeholder, missing, numeric = false }: {
    label: string;
    value: string;
    onChangeText: (v: string) => void;
    placeholder: string;
    missing: boolean;
    numeric?: boolean;
}) {
    return (
        <View style={[styles.manualField, { borderColor: missing ? color.negative : color.borderStrong }]}>
            <Text style={[type.overline, { color: color.textTertiary }]}>{label}</Text>
            <TextInput
                style={[type.bodyM, styles.manualText]}
                value={value}
                onChangeText={onChangeText}
                placeholder={placeholder}
                placeholderTextColor={color.textTertiary}
                selectionColor={color.accentInk}
                keyboardType={numeric ? 'numeric' : 'default'}
                autoCapitalize={numeric ? 'none' : 'words'}
            />
        </View>
    );
}

/**
 * One chip denomination. `manage` is the Chip types screen: saved chips show
 * their value large and read-only, unsaved ones carry a NEW badge.
 */
export function ChipCard({ chip, onRemove, onChange, variant = 'draft' }: {
    chip: ChipDraft;
    onRemove: () => void;
    onChange: (patch: Partial<ChipDraft>) => void;
    variant?: 'draft' | 'manage';
}) {
    const unread = !chip.analyzing && chip.error !== null;
    const saved = variant === 'manage' && chip.existing && !chip.analyzing && !chip.error;
    const errorTone = chip.error === 'inconclusive' ? color.amber : color.negative;

    return (
        <View
            style={[
                styles.card,
                saved && { alignItems: 'center' },
                unread && { borderColor: errorTone },
            ]}
        >
            <ChipPhoto uri={chip.uri} hex={chip.color} size={saved ? 56 : 64} dim={chip.analyzing} />

            <View style={styles.cardBody}>
                {chip.analyzing && (
                    <View style={styles.analyzing}>
                        <ActivityIndicator size="small" color={color.accent} />
                        <Text style={[type.bodyM, { color: color.textSecondary }]}>{copy.analyzing}</Text>
                    </View>
                )}

                {unread && (
                    <>
                        <View style={styles.banner}>
                            <Icon name={chip.error === 'inconclusive' ? 'help' : 'alert'} size={16} color={errorTone} />
                            <Text style={[type.bodyS, { color: errorTone, flex: 1 }]}>
                                {chip.error === 'inconclusive' ? copy.unreadable : copy.failed}
                            </Text>
                        </View>
                        <View style={styles.manualRow}>
                            <ManualField
                                label={copy.value}
                                value={chip.value !== null ? String(chip.value) : ''}
                                onChangeText={(v) => onChange({ value: parseChipValue(v) })}
                                placeholder={copy.valuePlaceholder}
                                missing={!chip.value}
                                numeric
                            />
                            <ManualField
                                label={copy.color}
                                value={colorLabel(chip.colorName) ?? ''}
                                onChangeText={(v) => onChange({ colorName: v })}
                                placeholder={copy.colorPlaceholder}
                                missing={!chip.colorName}
                            />
                        </View>
                    </>
                )}

                {!chip.analyzing && !chip.error && (
                    <>
                        <View style={styles.colorRow}>
                            <View style={[styles.colorDot, saved ? styles.colorDotSm : null, { backgroundColor: chip.color ?? color.textTertiary }]} />
                            <Text style={saved ? [type.labelM, { color: color.textSecondary }] : type.labelL} numberOfLines={1}>
                                {colorLabel(chip.colorName)}
                            </Text>
                        </View>
                        {saved ? (
                            <Text style={type.numL}>{chip.value !== null ? formatChipValue(chip.value) : '—'}</Text>
                        ) : (
                            <ValueInput value={chip.value} onChange={(value) => onChange({ value })} editable={!chip.existing} />
                        )}
                    </>
                )}
            </View>

            {variant === 'manage' && !chip.existing && !chip.analyzing && !chip.error && (
                <Badge label={copy.new} dot style={{ alignSelf: 'center' }} />
            )}
            <IconButton icon="trash" variant="plain" iconColor={color.negative} onPress={onRemove} accessibilityLabel={copy.removeChip} />
        </View>
    );
}

// ── Empty state, add button, footer ──────────────────────────

/** Dashed panel shown before the first chip is photographed. */
export function ChipsEmptyState({ body, onPhotograph }: { body: string; onPhotograph: () => void }) {
    return (
        <View style={styles.empty}>
            <Glow width={200} height={140} opacity={0.28} style={{ top: 29, alignSelf: 'center' }} />
            <View style={styles.emptyChips}>
                <PokerChip base={chipColor.white} size={48} style={{ position: 'absolute', left: 4, top: 18, opacity: 0.5 }} />
                <PokerChip base={chipColor.black} size={48} style={{ position: 'absolute', left: 88, top: 18, opacity: 0.5 }} />
                <PokerChip base={chipColor.red} size={64} style={{ position: 'absolute', left: 38, top: 4 }} />
            </View>
            <Text style={type.titleL}>{copy.emptyTitle}</Text>
            <Text style={[type.bodyM, { color: color.textSecondary, textAlign: 'center' }]}>{body}</Text>
            <Button label={copy.photographFirst} icon="camera" size="sm" onPress={onPhotograph} style={{ alignSelf: 'center', marginTop: 6 }} />
        </View>
    );
}

export function AddChipButton({ onPress }: { onPress: () => void }) {
    return <Button label={copy.addAnother} icon="camera" variant="secondary" onPress={onPress} />;
}

/** Pinned bottom bar with an optional hint above the action. */
export function FooterBar({ hint, children, style }: { hint?: string | null; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    const insets = useSafeAreaInsets();
    return (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom + 4, 16) }, style]}>
            {hint ? <Text style={[type.bodyS, { color: color.textTertiary, textAlign: 'center' }]}>{hint}</Text> : null}
            {children}
        </View>
    );
}

const styles = StyleSheet.create({
    flash: { ...StyleSheet.absoluteFillObject, backgroundColor: '#fff', zIndex: 20 },
    camTop: {
        position: 'absolute', left: 0, right: 0, height: 44, zIndex: 10,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16,
    },
    camCenter: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
    guidance: { alignItems: 'center', gap: 12, marginTop: 29 },
    camBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
    shutter: {
        width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: color.text,
        alignItems: 'center', justifyContent: 'center',
    },
    shutterInner: { width: 64, height: 64, borderRadius: 32 },

    card: {
        flexDirection: 'row', alignItems: 'flex-start', gap: 14,
        paddingLeft: 14, paddingRight: 6, paddingVertical: 14,
        backgroundColor: color.surface, borderRadius: radius.lg,
        borderWidth: 1, borderColor: color.borderSubtle,
    },
    photo: { backgroundColor: color.sunken, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    cardBody: { flex: 1, gap: 8, minWidth: 0 },
    analyzing: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 20 },
    banner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    manualRow: { flexDirection: 'row', gap: 8 },
    manualField: {
        flex: 1, gap: 4, paddingHorizontal: 10, paddingVertical: 6,
        backgroundColor: color.sunken, borderRadius: radius.sm, borderWidth: 1,
    },
    manualText: { padding: 0, color: color.text },
    colorRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    colorDot: { width: 12, height: 12, borderRadius: 6 },
    colorDotSm: { width: 10, height: 10, borderRadius: 5 },
    valueInput: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        height: 36, width: 160, paddingHorizontal: 12,
        backgroundColor: color.sunken, borderRadius: radius.sm, borderWidth: 1,
    },
    valueText: { flex: 1, padding: 0 },

    empty: {
        alignItems: 'center', gap: 12, paddingVertical: 48, paddingHorizontal: 24,
        backgroundColor: color.surface, borderRadius: 24, overflow: 'hidden',
        borderWidth: 1, borderColor: color.borderStrong, borderStyle: 'dashed',
    },
    emptyChips: { width: 140, height: 72 },

    footer: {
        gap: 10, paddingTop: 12, paddingHorizontal: 24,
        backgroundColor: color.canvas, borderTopWidth: 1, borderTopColor: color.borderSubtle,
    },
});
