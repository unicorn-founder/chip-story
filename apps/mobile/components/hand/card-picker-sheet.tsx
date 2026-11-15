// components/hand/card-picker-sheet.tsx
//
// The 52-card picker (Figma "Hand — card picker", 62:1451): one row per suit,
// ace to deuce, cards already placed elsewhere greyed out. Tapping a card picks
// it; the button commits and moves to the next slot the caller queued, so
// "Fill in 3 cards" is three picks and three taps. CardPickerPanel is the same
// picker without the sheet, for a screen that docks it under what the user is
// checking the card against (app/hand/review.tsx) and mustn't dim it.

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { SheetGrabber } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { PlayingCard } from '@/components/hand/playing-card';
import { PICKER_RANKS, PICKER_SUITS, cardName, isRed, rankLabel, suitSymbol, type CardCode } from '@/lib/hand/cards';
import { t as tr } from '@/lib/i18n';

export function CardPickerSheet({ visible, title, subtitle = tr.hand.cardPicker.subtitle, initial, used, nextLabel, onPick, onClose, extra }: {
    visible: boolean;
    title: string;
    subtitle?: string;
    /** The card in the slot now, preselected. */
    initial: CardCode | null;
    /** Cards placed in other slots. */
    used: Set<CardCode>;
    /** "Next: card 2" / "Done". */
    nextLabel: string;
    onPick: (card: CardCode) => void;
    onClose: () => void;
    /** Optional row under the grid, e.g. "Mark the opponent unknown". */
    extra?: React.ReactNode;
}) {
    return (
        <SheetModal visible={visible} onClose={onClose}>
            {/* Keyed by slot so the selection resets for each card. */}
            <CardPickerPanel key={title} title={title} subtitle={subtitle} initial={initial} used={used} nextLabel={nextLabel} onPick={onPick} onClose={onClose} extra={extra} />
        </SheetModal>
    );
}

/**
 * The picker itself. Key it by slot so the selection resets for each card.
 * `docked`: on the screen rather than in a sheet (no grabber). `slots`: what's
 * being filled, shown above the grid in place of the "Picked" row.
 */
export function CardPickerPanel({ title, subtitle = tr.hand.cardPicker.subtitle, initial, used, nextLabel, onPick, onClose, extra, docked = false, slots }: {
    title: string; subtitle?: string; initial: CardCode | null; used: Set<CardCode>; nextLabel: string;
    onPick: (card: CardCode) => void; onClose: () => void; extra?: React.ReactNode; docked?: boolean; slots?: React.ReactNode;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const [picked, setPicked] = useState<CardCode | null>(initial);
    const gap = 4;
    const cell = Math.floor((width - 32 - gap * 12) / 13);

    return (
        <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }, docked && s.docked]}>
            {docked ? null : <SheetGrabber />}
            <View style={s.head}>
                <View style={{ flex: 1, gap: 2 }}>
                    <Text style={t.titleL}>{title}</Text>
                    <Text style={[t.bodyS, { color: c.textSecondary }]}>{subtitle}</Text>
                </View>
                <IconButton icon="close" variant="plain" onPress={onClose} accessibilityLabel={tr.common.close} />
            </View>
            {slots}
            <View style={{ gap: 8 }}>
                {PICKER_SUITS.map((suit) => (
                    <View key={suit} style={{ flexDirection: 'row', gap }}>
                        {PICKER_RANKS.map((rank) => {
                            const code = rank + suit;
                            const taken = used.has(code) && code !== initial;
                            const on = picked === code;
                            return (
                                <Pressable
                                    key={code}
                                    disabled={taken}
                                    onPress={() => { void Haptics.selectionAsync(); setPicked(code); }}
                                    accessibilityRole="button"
                                    accessibilityLabel={cardName(code)}
                                    accessibilityState={{ disabled: taken, selected: on }}
                                    style={[
                                        s.cell,
                                        { width: cell, height: Math.round(cell * 1.38) },
                                        taken ? { backgroundColor: c.raised, opacity: 0.45 } : { backgroundColor: '#FFFFFF' },
                                        on && { borderColor: c.accent, borderWidth: 2 },
                                    ]}
                                >
                                    <Text allowFontScaling={false} style={[s.rank, { color: taken ? c.textTertiary : isRed(code) ? '#D63B2E' : '#0A0A0A' }]}>{rankLabel(code)}</Text>
                                    <Text allowFontScaling={false} style={[s.suit, { color: taken ? c.textTertiary : isRed(code) ? '#D63B2E' : '#0A0A0A' }]}>{suitSymbol(code)}</Text>
                                </Pressable>
                            );
                        })}
                    </View>
                ))}
            </View>
            {slots ? null : (
                <View style={s.pickedRow}>
                    <Text style={[t.bodyS, { color: c.textSecondary }]}>{tr.hand.cardPicker.picked}</Text>
                    <PlayingCard code={picked} size="s" />
                </View>
            )}
            {extra}
            <Button label={nextLabel} onPress={() => picked && onPick(picked)} disabled={!picked} />
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    fill: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
        backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 16, gap: 14,
    },
    docked: { paddingTop: 6, borderWidth: 1, borderBottomWidth: 0, borderColor: c.borderSubtle },
    head: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
    cell: { borderRadius: 4, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: c.borderStrong },
    rank: { fontSize: 11, lineHeight: 12, fontWeight: '600' },
    suit: { fontSize: 11, lineHeight: 12 },
    pickedRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
