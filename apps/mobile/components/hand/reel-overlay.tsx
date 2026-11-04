// components/hand/reel-overlay.tsx
//
// What the exported reel shows over the video (Figma "Hand reel — as posted on
// Instagram", 67:3038, in the Poker Creator look): the hook at the top, and a
// card with one row per player — hole cards, stack, the action chip and
// equity — then the board, the street and the pot. Always dark: it sits on
// video, whatever the phone's theme.
//
// It is laid out on a fixed 360×640 canvas (9:16). The editor scales that
// canvas down into its preview; the export captures it at 3× to 1080×1920 and
// composites one PNG per overlay state.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { font, palettes, radius } from '@/constants/design';
import { DarkTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { PlayingCard } from '@/components/hand/playing-card';
import { formatChips } from '@/lib/hand/hand';
import type { OverlayRow, OverlayState } from '@/lib/hand/timeline';

export const CANVAS_W = 360;
export const CANVAS_H = 640;

const c = palettes.dark;
/** The accent as a fill on video: a brighter violet than the app's, so it holds on dark footage. */
const VIOLET = '#7C5CFF';
const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' } as const;

export function ReelOverlay({ state, hook, eventName, location, watermark, style }: {
    state: OverlayState | null;
    hook: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    style?: StyleProp<ViewStyle>;
}) {
    return (
        <DarkTheme>
            <View style={[styles.canvas, style]} pointerEvents="none" collapsable={false}>
                {hook ? (
                    <View style={styles.hookWrap}>
                        <Text style={styles.hook} numberOfLines={2}>{hook}</Text>
                    </View>
                ) : null}

                {state ? (
                    <View style={styles.cardWrap}>
                        {state.stamp ? (
                            <View style={styles.stamp}><Text style={styles.stampText}>{state.stamp}</Text></View>
                        ) : null}
                        <View style={styles.card}>
                            {watermark || eventName ? (
                                <View style={styles.head}>
                                    {watermark ? (
                                        <View style={styles.brand}>
                                            <Icon name="sparkles" size={13} color={c.accentInk} />
                                            <Text style={styles.brandText}>Poker Creator</Text>
                                        </View>
                                    ) : <View />}
                                    {eventName ? <Text style={styles.event} numberOfLines={1}>{eventName}</Text> : null}
                                </View>
                            ) : null}

                            {state.rows.map((r) => <PlayerRow key={r.seat} row={r} leader={r.equity !== null && r.equity === Math.max(...state.rows.map((x) => x.equity ?? -1)) && r.equity > 0} />)}

                            <View style={styles.boardRow}>
                                <View style={{ gap: 5 }}>
                                    <Text style={styles.street}>{STREET_LABEL[state.street]}</Text>
                                    <View style={{ flexDirection: 'row', gap: 4 }}>
                                        {state.board.map((code, i) => (
                                            <DarkCard key={i} code={i < state.boardShown ? code : null} />
                                        ))}
                                    </View>
                                </View>
                                {state.pot ? (
                                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                                        <Text style={styles.potLabel}>Pot</Text>
                                        <Text style={styles.pot}>{formatChips(state.pot)}</Text>
                                    </View>
                                ) : null}
                            </View>

                            {location ? (
                                <View style={styles.foot}><Text style={styles.footText} numberOfLines={1}>{location}</Text></View>
                            ) : null}
                        </View>
                    </View>
                ) : null}
            </View>
        </DarkTheme>
    );
}

function PlayerRow({ row, leader }: { row: OverlayRow; leader: boolean }) {
    const tone = {
        neutral: { bg: 'transparent', fg: c.text, border: c.borderStrong },
        accent: { bg: VIOLET, fg: c.onAccent, border: VIOLET },
        win: { bg: c.positiveSoft, fg: c.positive, border: c.positiveSoft },
        warn: { bg: c.negativeSoft, fg: c.negative, border: c.negativeSoft },
        muted: { bg: c.raised, fg: c.textSecondary, border: c.raised },
    }[row.chipTone];
    return (
        <View style={[styles.row, row.me && styles.rowMe, row.folded && { opacity: 0.45 }]}>
            <View style={{ flexDirection: 'row', gap: 3 }}>
                {row.cards.map((code, i) => <DarkCard key={i} code={row.hidden ? null : code} back={row.hidden} />)}
            </View>
            <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.name} numberOfLines={1}>{row.name}</Text>
                {row.stack ? <Text style={styles.stack} numberOfLines={1}>{row.stack}</Text> : null}
            </View>
            {row.chip ? (
                <View style={[styles.chip, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                    <Text style={[styles.chipText, { color: tone.fg }]} numberOfLines={1}>{row.chip.toUpperCase()}</Text>
                </View>
            ) : null}
            {row.equity !== null ? (
                <Text style={[styles.equity, { color: leader ? c.positive : c.text }]}>{row.equity}%</Text>
            ) : null}
        </View>
    );
}

function DarkCard({ code, back = false }: { code: string | null; back?: boolean }) {
    if (code) return <PlayingCard code={code} size="s" />;
    return <View style={[styles.slot, back ? { backgroundColor: c.raised, borderStyle: 'solid' } : null]} />;
}

const styles = StyleSheet.create({
    canvas: { width: CANVAS_W, height: CANVAS_H, backgroundColor: 'transparent' },
    hookWrap: { position: 'absolute', top: 64, left: 24, right: 24, alignItems: 'center' },
    hook: {
        fontFamily: font.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.8, color: c.onAccent,
        backgroundColor: VIOLET, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, overflow: 'hidden', textAlign: 'center',
    },
    cardWrap: { position: 'absolute', left: 14, right: 14, bottom: 104 },
    card: {
        backgroundColor: 'rgba(10,10,10,0.86)', borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderStrong,
        padding: 10, gap: 6, overflow: 'hidden',
    },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2, paddingBottom: 2 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    brandText: { fontFamily: font.sansSemiBold, fontSize: 12, color: c.text },
    event: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.7, color: c.textTertiary, textTransform: 'uppercase', maxWidth: 170 },
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 7,
        borderRadius: radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    rowMe: { borderColor: VIOLET, borderWidth: 1.5 },
    name: { fontFamily: font.sansSemiBold, fontSize: 13, color: c.text },
    stack: { fontFamily: font.mono, fontSize: 10, color: c.textTertiary },
    chip: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: radius.xs, borderWidth: 1, maxWidth: 104 },
    chipText: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.4 },
    equity: { fontFamily: font.monoMedium, fontSize: 19, letterSpacing: -0.6, minWidth: 44, textAlign: 'right' },
    boardRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 2, paddingTop: 2 },
    street: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.8, color: c.accentInk, textTransform: 'uppercase' },
    slot: { width: 24, height: 33, borderRadius: 4, borderWidth: 1, borderStyle: 'dashed', borderColor: c.borderStrong },
    potLabel: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.8, color: c.textTertiary, textTransform: 'uppercase' },
    pot: { fontFamily: font.monoMedium, fontSize: 24, letterSpacing: -0.8, color: c.text },
    foot: { marginHorizontal: -10, marginBottom: -10, marginTop: 2, backgroundColor: VIOLET, paddingHorizontal: 12, paddingVertical: 6 },
    footText: { fontFamily: font.sansSemiBold, fontSize: 11, color: c.onAccent },
    stamp: {
        position: 'absolute', top: -26, right: 10, zIndex: 2, transform: [{ rotate: '-6deg' }],
        backgroundColor: VIOLET, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.sm,
    },
    stampText: { fontFamily: font.display, fontSize: 18, letterSpacing: 0.5, color: c.onAccent },
});
