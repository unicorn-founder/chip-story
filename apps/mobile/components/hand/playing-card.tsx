// components/hand/playing-card.tsx
//
// The playing card used across the hand reel: white face, rank over suit, red
// or black, as on Figma's "Hand — reading cards" and the reel overlay. A slot
// without a card is a dashed outline (still being read), an amber outline
// (needs the user), or a face-down back (opponent mucked).

import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { font } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { cardName, isRed, rankLabel, suitSymbol, type CardCode } from '@/lib/hand/cards';
import { t } from '@/lib/i18n';

export const CARD_SIZES = {
    xs: { w: 16, h: 22, rank: 10, suit: 9, r: 3 },
    s: { w: 24, h: 33, rank: 13, suit: 12, r: 4 },
    /** A player plate's cards in the separate style (the web's 84 × 116 at a third). */
    sm: { w: 28, h: 39, rank: 15, suit: 13, r: 5 },
    m: { w: 34, h: 46, rank: 17, suit: 15, r: 6 },
    l: { w: 42, h: 58, rank: 21, suit: 19, r: 7 },
    xl: { w: 56, h: 78, rank: 28, suit: 25, r: 9 },
} as const;
export type CardSize = keyof typeof CARD_SIZES;

const RED = '#D63B2E';
const BLACK = '#0A0A0A';

export type SlotTone = 'pending' | 'needed' | 'back';

export function PlayingCard({ code, size = 'm', tone = 'pending', flagged = false, selected = false, dimmed = false, onPress, style }: {
    code: CardCode | null;
    size?: CardSize;
    /** How an empty slot looks. */
    tone?: SlotTone;
    /** A card the reader was unsure of: amber ring. */
    flagged?: boolean;
    selected?: boolean;
    dimmed?: boolean;
    onPress?: () => void;
    style?: StyleProp<ViewStyle>;
}) {
    const { c } = useTheme();
    const s = CARD_SIZES[size];
    const box: ViewStyle = { width: s.w, height: s.h, borderRadius: s.r };

    let face: React.ReactNode;
    if (code) {
        const fg = isRed(code) ? RED : BLACK;
        face = (
            <View style={[box, styles.face, { borderColor: c.borderStrong }, dimmed && { opacity: 0.3 }]}>
                <Text style={[styles.rank, { fontSize: s.rank, lineHeight: s.rank + 1, color: fg }]} allowFontScaling={false}>{rankLabel(code)}</Text>
                <Text style={{ fontSize: s.suit, lineHeight: s.suit + 2, color: fg }} allowFontScaling={false}>{suitSymbol(code)}</Text>
            </View>
        );
    } else if (tone === 'back') {
        face = <View style={[box, { backgroundColor: c.raised, borderWidth: 1, borderColor: c.borderStrong }]} />;
    } else {
        face = (
            <View
                style={[
                    box,
                    tone === 'needed'
                        ? { borderWidth: 1.5, borderColor: c.amber, backgroundColor: c.amberSoft }
                        : { borderWidth: 1, borderStyle: 'dashed', borderColor: c.borderStrong },
                ]}
            />
        );
    }

    const ring = selected ? c.accent : flagged ? c.amber : null;
    const content = ring ? (
        <View style={{ padding: 2, borderRadius: s.r + 3, borderWidth: 2, borderColor: ring, margin: -4 }}>{face}</View>
    ) : face;

    if (!onPress) return <View style={style}>{content}</View>;
    return (
        <Pressable
            onPress={onPress}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={code ? cardName(code) : t.hand.emptySlot}
            style={({ pressed }) => [style, pressed && { opacity: 0.7 }]}
        >
            {content}
        </Pressable>
    );
}

/** A row of cards with the standard gap. */
export function CardRow({ children, gap = 6 }: { children: React.ReactNode; gap?: number }) {
    return <View style={{ flexDirection: 'row', alignItems: 'center', gap }}>{children}</View>;
}

const styles = StyleSheet.create({
    face: { backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', gap: 0 },
    rank: { fontFamily: font.sansSemiBold, letterSpacing: -0.5 },
});
