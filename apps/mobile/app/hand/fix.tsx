// app/hand/fix.tsx
//
// Hand reel — couldn't read everything (Figma 62:1367) with the card picker
// sheet (62:1451). Amber slots are cards the reader could not read; an amber
// ring is a card it read but was unsure of. "Fill in N cards" walks through
// them one pick at a time. A mucked opponent can be marked unknown — the reel
// then shows only your cards and no equity. "Watch the clip" opens the clip
// with the frames the read went by (app/hand/review.tsx).

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, NavBar, StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { CardPickerSheet } from '@/components/hand/card-picker-sheet';
import { HAND_ROUTES, afterCardsFixed } from '@/lib/hand/routes';
import {
    problemSlots, setSlot, slotCard, slotSure, slotTitle, updateHandDraft, useHandDraft, usedCards,
    type HandDraft, type Slot,
} from '@/lib/hand/store';
import { t as tr } from '@/lib/i18n';
import { playerName } from '@/lib/i18n/hand/names';

export default function HandFixRoute() {
    return (
        <AppThemeProvider>
            <HandFix />
        </AppThemeProvider>
    );
}

function why(d: HandDraft): string {
    const f = tr.hand.fix;
    const parts: string[] = [];
    const opp = d.players[1];
    if (!opp.unknown && opp.cards.every((x) => !x)) parts.push(f.oppNeverShown);
    const missingBoard = d.board.filter((x) => !x).length;
    if (missingBoard) parts.push(f.boardMissing(missingBoard));
    const unsure = problemSlots(d).filter((s) => slotCard(d, s) && !slotSure(d, s)).length;
    if (unsure) parts.push(f.hardToRead(unsure));
    const lead = parts.length ? parts.join(', ') : f.aFew;
    return `${lead[0].toUpperCase()}${lead.slice(1)}. ${f.tail}`;
}

function HandFix() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const d = useHandDraft();
    const [queue, setQueue] = useState<Slot[] | null>(null);

    if (!d) {
        return (
            <View style={[s.container, { justifyContent: 'center' }]}>
                <StatePanel title={tr.hand.noHand} actionLabel={tr.hand.pickClip} onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const problems = problemSlots(d);
    const current = queue?.[0] ?? null;
    const used = usedCards(d);
    const opp = d.players[1];

    function pick(card: string) {
        if (!current) return;
        updateHandDraft((x) => setSlot(x, current, card));
        setQueue((q) => (q && q.length > 1 ? q.slice(1) : null));
    }

    const slotView = (slot: Slot) => {
        const code = slotCard(d, slot);
        const sure = slotSure(d, slot);
        return (
            <PlayingCard
                key={slot.kind === 'board' ? `b${slot.index}` : `p${slot.seat}-${slot.index}`}
                code={code}
                tone="needed"
                flagged={!!code && !sure}
                selected={!!current && JSON.stringify(current) === JSON.stringify(slot)}
                onPress={() => setQueue([slot])}
            />
        );
    };

    return (
        <View style={[s.container, { paddingTop: insets.top + 4 }]}>
            <NavBar
                title={tr.hand.title} onBack={() => router.back()} backIcon="close"
                // The clip with the frames the read went by, to see which card it got wrong and why.
                right={<Button label={tr.hand.review.watch} icon="play" variant="secondary" size="sm" onPress={() => router.push(HAND_ROUTES.review)} />}
            />
            <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 150 }]}>
                <View style={s.warn}><Icon name="alert" size={24} color={c.amber} /></View>
                <View style={{ gap: 8 }}>
                    <Text style={t.displayM}>{problems.length ? tr.hand.fix.needYou(problems.length) : tr.hand.fix.allIn}</Text>
                    <Text style={[t.bodyM, { color: c.textSecondary }]}>{problems.length ? why(d) : tr.hand.fix.allPlaced}</Text>
                </View>

                <Card style={s.cards}>
                    {d.players.map((p, seat) => (
                        <View key={seat} style={s.line}>
                            <Text style={[t.bodyM, s.lineLabel]} numberOfLines={1}>{p.me ? tr.hand.me : playerName(p.name)}</Text>
                            <CardRow>
                                {p.unknown ? (
                                    <Pressable onPress={() => updateHandDraft((x) => ({ ...x, players: x.players.map((q, i) => (i === seat ? { ...q, unknown: false } : q)) }))} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }} accessibilityRole="button" accessibilityLabel={tr.hand.fix.unknownA11y}>
                                        <PlayingCard code={null} tone="back" />
                                        <PlayingCard code={null} tone="back" />
                                        <Text style={[t.labelS, { color: c.textTertiary }]}>{tr.hand.unknown}</Text>
                                    </Pressable>
                                ) : [0, 1].map((index) => slotView({ kind: 'player', seat, index }))}
                            </CardRow>
                        </View>
                    ))}
                    <View style={s.line}>
                        <Text style={[t.bodyM, s.lineLabel]}>{tr.hand.board}</Text>
                        <CardRow>{[0, 1, 2, 3, 4].map((index) => slotView({ kind: 'board', index }))}</CardRow>
                    </View>
                </Card>

                {!opp.unknown ? (
                    <Pressable
                        onPress={() => updateHandDraft((x) => ({
                            ...x,
                            players: x.players.map((q, i) => (i === 1 ? { ...q, unknown: true, cards: [null, null], sure: [false, false] } : q)),
                        }))}
                        style={({ pressed }) => [s.note, pressed && { opacity: 0.8 }]}
                        accessibilityRole="button"
                    >
                        <Icon name="pencil" size={18} color={c.textSecondary} />
                        <Text style={[t.bodyS, { flex: 1, color: c.textSecondary }]}>
                            {tr.hand.fix.muckedBefore}<Text style={{ color: c.accentInk }}>{tr.hand.fix.muckedLink}</Text>{tr.hand.fix.muckedAfter}
                        </Text>
                    </Pressable>
                ) : null}
            </ScrollView>

            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                {problems.length ? (
                    <>
                        <Button label={tr.hand.fix.fillIn(problems.length)} onPress={() => setQueue(problems)} />
                        <Button label={tr.hand.fix.continueWithout} variant="ghost" onPress={() => router.replace(afterCardsFixed())} />
                    </>
                ) : (
                    <Button label={tr.common.continue} icon="check" onPress={() => router.replace(afterCardsFixed())} />
                )}
            </View>

            <CardPickerSheet
                visible={!!current}
                title={current ? slotTitle(d, current) : ''}
                initial={current ? slotCard(d, current) : null}
                used={used}
                nextLabel={queue && queue.length > 1 ? tr.hand.next(slotTitle(d, queue[1]).split(' · ')[1]) : tr.common.done}
                onPick={pick}
                onClose={() => setQueue(null)}
            />
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    content: { paddingHorizontal: 20, paddingTop: 8, gap: 20 },
    warn: { width: 52, height: 52, borderRadius: 14, backgroundColor: c.amberSoft, alignItems: 'center', justifyContent: 'center' },
    cards: { padding: 16, gap: 14, borderRadius: radius.lg },
    line: { flexDirection: 'row', alignItems: 'center' },
    lineLabel: { width: 96, color: c.textSecondary },
    note: {
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14,
        borderRadius: radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, gap: 4, backgroundColor: c.canvas },
});
