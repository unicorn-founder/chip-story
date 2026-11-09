// components/event/chip-row.tsx
//
// Chip list pieces of New event — 3 chips (Figma 58:843) and Event — manage
// chips (59:911): one denomination per row (photo, colour, mono value, pencil),
// the reusable-set card with its Use button, and the dashed "Photograph next
// chip" button. A row the analysis could not read opens straight into its
// value and colour fields.

import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { ChipStackRow } from '@/components/cs/layout';
import { PokerChip } from '@/components/cs/art';
import { colorLabel, formatChipValue, parseChipValue, type ChipDraft } from '@/components/event/chip-capture';
import type { ChipSet } from '@/components/event/chip-sets';
import { t as i18n } from '@/lib/i18n';

/** The chip's photo in a circle, or a drawn chip in its colour when there is none. */
export function ChipThumb({ uri, hex, size = 44, dim = false }: { uri?: string | null; hex?: string | null; size?: number; dim?: boolean }) {
    const { c } = useTheme();
    return (
        <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', opacity: dim ? 0.5 : 1 }}>
            {uri ? (
                <Image source={{ uri }} style={{ width: size, height: size }} />
            ) : (
                <PokerChip base={hex || c.textTertiary} size={size} />
            )}
        </View>
    );
}

function RowAction({ icon, label, onPress, color, disabled = false }: { icon: IconName; label: string; onPress: () => void; color?: string; disabled?: boolean }) {
    const { c } = useTheme();
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => ({ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.6 : 1 })}
        >
            <Icon name={icon} size={19} color={color ?? c.textSecondary} />
        </Pressable>
    );
}

/**
 * One denomination. `grouped` drops the row's own card so a parent Card can
 * stack rows with hairlines, as on the manage screen. `onCommit` gets the
 * chip as it stands when the check is tapped.
 */
export function ChipRow({ chip, onChange, onRemove, onCommit, grouped = false, last = false }: {
    chip: ChipDraft;
    onChange: (patch: Partial<ChipDraft>) => void;
    onRemove?: () => void;
    onCommit?: (chip: ChipDraft) => void;
    grouped?: boolean;
    last?: boolean;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [editing, setEditing] = useState(false);
    const unread = !chip.analyzing && chip.error !== null;
    // A typed-in chip starts with no value and opens straight into its fields.
    const open = editing || unread || chip.value === null;
    const valid = chip.value !== null && chip.value > 0 && !!chip.colorName?.trim();
    const frame = [s.row, grouped ? [s.grouped, !last && s.divider] : s.card, unread && !grouped && { borderColor: chip.error === 'error' ? c.negative : c.amber }];

    if (chip.analyzing) {
        return (
            <View style={frame}>
                <ChipThumb uri={chip.uri} hex={chip.color} dim />
                <ActivityIndicator color={c.accentInk} />
                <Text style={[t.bodyM, { color: c.textSecondary, flex: 1 }]}>{i18n.events.chipRow.reading}</Text>
            </View>
        );
    }

    if (open) {
        const commit = () => {
            const done = { ...chip, error: null };
            onChange({ error: null });
            setEditing(false);
            onCommit?.(done);
        };
        return (
            <View style={[frame, { alignItems: 'flex-start' }]}>
                <ChipThumb uri={chip.uri} hex={chip.color} />
                <View style={{ flex: 1, gap: 8 }}>
                    {unread ? (
                        <Text style={[t.bodyS, { color: chip.error === 'error' ? c.negative : c.amber }]}>
                            {chip.error === 'error' ? i18n.events.chipRow.analysisFailed : i18n.events.chipRow.unread}
                        </Text>
                    ) : null}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                        <InlineField
                            label={i18n.events.chipRow.value}
                            value={chip.value != null ? String(chip.value) : ''}
                            onChangeText={(v) => onChange({ value: parseChipValue(v) })}
                            placeholder="5000"
                            mono
                            missing={unread && !chip.value}
                        />
                        {/* Shown in the app's language; saved back in English where it is a colour we know (colorData). */}
                        <InlineField
                            label={i18n.events.chipRow.colour}
                            value={colorLabel(chip.colorName) ?? ''}
                            onChangeText={(v) => onChange({ colorName: v })}
                            placeholder={i18n.events.chipColors.yellow}
                            missing={unread && !chip.colorName?.trim()}
                        />
                    </View>
                </View>
                <View style={{ gap: 4 }}>
                    <RowAction icon="check" label={i18n.common.done} color={c.accentInk} onPress={commit} disabled={!valid} />
                    {onRemove ? <RowAction icon="trash" label={i18n.events.chipRow.remove} onPress={onRemove} /> : null}
                </View>
            </View>
        );
    }

    return (
        <View style={frame}>
            <ChipThumb uri={chip.uri} hex={chip.color} />
            <View style={{ flex: 1, gap: 2 }}>
                {grouped ? (
                    <>
                        <Text style={t.numM}>{chip.value != null ? formatChipValue(chip.value) : '—'}</Text>
                        <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{colorLabel(chip.colorName) ?? i18n.events.chipRow.chip}</Text>
                    </>
                ) : (
                    <>
                        <Text style={[t.overline, { color: c.textTertiary }]} numberOfLines={1}>{colorLabel(chip.colorName) ?? i18n.events.chipRow.chip}</Text>
                        <Text style={t.numM}>{chip.value != null ? formatChipValue(chip.value) : '—'}</Text>
                    </>
                )}
            </View>
            <RowAction icon="pencil" label={i18n.events.chipRow.edit} onPress={() => setEditing(true)} />
            {onRemove ? <RowAction icon="trash" label={i18n.events.chipRow.remove} onPress={onRemove} /> : null}
        </View>
    );
}

function InlineField({ label, value, onChangeText, placeholder, mono = false, missing = false }: {
    label: string; value: string; onChangeText: (v: string) => void; placeholder: string; mono?: boolean; missing?: boolean;
}) {
    const { c, t } = useTheme();
    const [focused, setFocused] = useState(false);
    return (
        <View style={{ flex: 1, gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.sm, borderWidth: 1, backgroundColor: c.canvas, borderColor: missing ? c.amber : focused ? c.accentInk : c.borderStrong }}>
            <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
            <TextInput
                value={value}
                onChangeText={onChangeText}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder={placeholder}
                placeholderTextColor={c.textTertiary}
                selectionColor={c.accentInk}
                keyboardType={mono ? 'number-pad' : 'default'}
                autoCapitalize={mono ? 'none' : 'words'}
                style={[mono ? t.numM : t.bodyM, { padding: 0 }]}
            />
        </View>
    );
}

/** Dashed full-width button: "Photograph next chip". */
export function PhotographButton({ label, onPress }: { label: string; onPress: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.dashed, pressed && { opacity: 0.7 }]}>
            <Icon name="camera" size={18} color={c.accentInk} />
            <Text style={[t.labelM, { color: c.accentInk }]}>{label}</Text>
        </Pressable>
    );
}

/** A chip set photographed for an earlier event. `featured` is the lime-outlined suggestion. */
export function ChipSetCard({ set, applied, featured, onUse }: { set: ChipSet; applied: boolean; featured: boolean; onUse: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const used = set.eventIds.length;
    return (
        <View style={[s.set, featured || applied ? { borderColor: c.accentInk, borderWidth: 1.5 } : null]}>
            <ChipStackRow colors={set.chips.map((x) => x.color)} size={22} max={4} />
            <View style={{ flex: 1, gap: 2 }}>
                <Text style={t.labelL} numberOfLines={1}>{set.name}</Text>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{i18n.events.chipRow.setMeta(set.chips.length, used)}</Text>
            </View>
            {applied ? <Badge label={i18n.events.chipRow.added} tone="accent" /> : <Button label={i18n.events.chipRow.use} size="sm" onPress={onUse} style={{ alignSelf: 'center' }} />}
        </View>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 12, paddingRight: 8, paddingVertical: 10 },
    card: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderSubtle },
    grouped: { paddingVertical: 12, paddingLeft: 14 },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borderStrong },
    dashed: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52,
        borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.borderStrong,
    },
    set: {
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14,
        backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderSubtle,
    },
});
