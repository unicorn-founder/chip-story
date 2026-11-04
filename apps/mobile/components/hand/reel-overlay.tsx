// components/hand/reel-overlay.tsx
//
// What the exported reel shows over the video (Figma "Hand reel — as posted on
// Instagram", 67:3038): the hook, and the runout — either the full card (one
// row per player with hole cards, stack, the action chip and equity, then the
// board, the street and the pot) or a one-row strip (board · both hands with
// equity) like the reels players already post.
//
// Every colour, font and visible part comes from the reel's style
// (lib/hand/style.ts), so presets and a user's saved styles render the same
// way; where the hook and overlay sit, and how big, comes from the layout.
//
// It is laid out on a fixed 360×640 canvas (9:16). The editor scales that
// canvas down into its preview; the export captures it at 3× to 1080×1920 and
// composites one PNG per overlay state.

import React from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { font } from '@/constants/design';
import { DarkTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { PlayingCard } from '@/components/hand/playing-card';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { formatChips } from '@/lib/hand/hand';
import type { OverlayRow, OverlayState } from '@/lib/hand/timeline';
import { DEFAULT_LAYOUT, type Placement, type ReelLayout } from '@/lib/hand/store';
import { DEFAULT_STYLE, onColor, withAlpha, type ReelStyle } from '@/lib/hand/style';

export const CANVAS_W = 360;
export const CANVAS_H = 640;
/** Box widths before scaling; the editor's handles use the same numbers. */
export const PART_W = { hook: 312, card: 332, strip: 340 } as const;

export type OverlayPart = 'hook' | 'overlay';
/** A part's visible box inside its placed wrapper, before scaling. */
export interface PartRect { x: number; y: number; w: number; h: number }

/** Where a placed box starts on the canvas, and its scale from the top-left corner. */
const placed = (p: Placement, width: number): ViewStyle => ({
    position: 'absolute', left: p.x * CANVAS_W, top: p.y * CANVAS_H, width,
    transform: [{ scale: p.scale }], transformOrigin: 'top left',
});

const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' } as const;
const NEGATIVE = '#FF6B6B';

/** The overlay's colours, worked out once from the style. */
function tokens(st: ReelStyle) {
    const o = st.overlay;
    return {
        o,
        bg: withAlpha(o.bg, o.opacity),
        border: withAlpha(o.text, 0.12),
        rowBg: withAlpha(o.text, 0.06),
        rowBorder: withAlpha(o.text, 0.08),
        slot: withAlpha(o.text, 0.25),
        slotFill: withAlpha(o.text, 0.1),
        onAccent: onColor(o.accent),
    };
}
type Tokens = ReturnType<typeof tokens>;

export function ReelOverlay({ state, hook, eventName, location, watermark, layout = DEFAULT_LAYOUT, reelStyle = DEFAULT_STYLE, onMeasure, style }: {
    state: OverlayState | null;
    hook: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    layout?: ReelLayout;
    reelStyle?: ReelStyle;
    /** The editor's handles size themselves from this; the export leaves it out. */
    onMeasure?: (part: OverlayPart, rect: PartRect) => void;
    style?: StyleProp<ViewStyle>;
}) {
    // The hook is measured inside its wrapper; the overlay is the wrapper itself, whose
    // own position is the placement, so its box starts at the wrapper's corner.
    const measure = (part: OverlayPart) => onMeasure
        ? (e: LayoutChangeEvent) => {
            const { x, y, width, height } = e.nativeEvent.layout;
            onMeasure(part, part === 'hook' ? { x, y, w: width, h: height } : { x: 0, y: 0, w: width, h: height });
        }
        : undefined;
    const tk = tokens(reelStyle);
    const ev = tk.o.event ? eventName : null;
    const loc = tk.o.location ? location : null;
    return (
        <DarkTheme>
            <View style={[styles.canvas, style]} pointerEvents="none" collapsable={false}>
                {hook ? (
                    <View style={[placed(layout.hook, PART_W.hook), { alignItems: 'center', opacity: reelStyle.hook.alpha }]}>
                        <Text style={hookStyle(reelStyle)} numberOfLines={2} onLayout={measure('hook')}>
                            {reelStyle.hook.caps ? hook.toUpperCase() : hook}
                        </Text>
                    </View>
                ) : null}

                {state && layout.overlay === 'strip' ? (
                    <View style={[placed(layout.strip, PART_W.strip), { opacity: tk.o.alpha }]} onLayout={measure('overlay')}>
                        <Strip state={state} eventName={ev} watermark={watermark} tk={tk} stamp={reelStyle.stamp} />
                    </View>
                ) : null}

                {state && layout.overlay === 'card' ? (
                    <View style={[placed(layout.card, PART_W.card), { opacity: tk.o.alpha }]} onLayout={measure('overlay')}>
                        {state.stamp ? <Stamp text={state.stamp} stamp={reelStyle.stamp} style={{ top: -26, right: 10 }} /> : null}
                        <View style={[styles.card, { backgroundColor: tk.bg, borderColor: tk.border, borderRadius: tk.o.radius }]}>
                            {watermark || ev ? (
                                <View style={styles.head}>
                                    {watermark ? <Brand tk={tk} size={12} /> : <View />}
                                    {ev ? <Text style={[styles.event, { color: tk.o.muted }]} numberOfLines={1}>{ev}</Text> : null}
                                </View>
                            ) : null}

                            {state.rows.map((r) => (
                                <PlayerRow key={r.seat} row={r} tk={tk}
                                    leader={r.equity !== null && r.equity === Math.max(...state.rows.map((x) => x.equity ?? -1)) && r.equity > 0} />
                            ))}

                            <View style={styles.boardRow}>
                                <View style={{ gap: 5 }}>
                                    <Text style={[styles.street, { color: tk.o.accent }]}>{STREET_LABEL[state.street]}</Text>
                                    <View style={{ flexDirection: 'row', gap: 4 }}>
                                        {state.board.map((code, i) => <Slot key={i} code={i < state.boardShown ? code : null} tk={tk} />)}
                                    </View>
                                </View>
                                {state.pot && tk.o.pot ? (
                                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                                        <Text style={[styles.potLabel, { color: tk.o.muted }]}>Pot</Text>
                                        <Text style={[styles.pot, { color: tk.o.text }]}>{formatChips(state.pot)}</Text>
                                    </View>
                                ) : null}
                            </View>

                            {loc ? (
                                <View style={[styles.foot, { backgroundColor: tk.o.accent }]}>
                                    <Text style={[styles.footText, { color: tk.onAccent }]} numberOfLines={1}>{loc}</Text>
                                </View>
                            ) : null}
                        </View>
                    </View>
                ) : null}
            </View>
        </DarkTheme>
    );
}

function hookStyle(st: ReelStyle): StyleProp<TextStyle> {
    const h = st.hook;
    return [
        styles.hook,
        TEXT_FAMILY[h.font],
        { color: h.color },
        h.bg
            ? { backgroundColor: withAlpha(h.bg, h.bgOpacity), paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, overflow: 'hidden' }
            : { textShadowColor: 'rgba(0,0,0,0.75)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 8 },
    ];
}

function Brand({ tk, size }: { tk: Tokens; size: number }) {
    return (
        <View style={styles.brand}>
            <Icon name="sparkles" size={size + 1} color={tk.o.accent} />
            <Text style={[styles.brandText, { fontSize: size, color: tk.o.text }]}>Poker Creator</Text>
        </View>
    );
}

function Stamp({ text, stamp, style, small = false }: { text: string; stamp: ReelStyle['stamp']; style: ViewStyle; small?: boolean }) {
    return (
        // The stamp sits on the overlay, so its opacity combines with the overlay's.
        <View style={[styles.stamp, { backgroundColor: stamp.bg, opacity: stamp.alpha }, style]}>
            <Text style={[styles.stampText, { color: stamp.color }, small && { fontSize: 15 }]}>{text}</Text>
        </View>
    );
}

/**
 * The strip: brand and event on top, then the board and each hand with its
 * equity on one row. A hand that is drawing dead fades out; the leader's
 * number takes the win colour.
 */
function Strip({ state, eventName, watermark, tk, stamp }: { state: OverlayState; eventName: string | null; watermark: boolean; tk: Tokens; stamp: ReelStyle['stamp'] }) {
    const best = Math.max(...state.rows.map((r) => r.equity ?? -1));
    return (
        <View>
            {state.stamp ? <Stamp text={state.stamp} stamp={stamp} style={{ top: -24, right: 8 }} small /> : null}
            <View style={[styles.strip, { backgroundColor: tk.bg, borderColor: tk.border, borderRadius: Math.min(tk.o.radius, 16) }]}>
                {watermark || eventName ? (
                    <View style={styles.stripHead}>
                        {watermark ? <Brand tk={tk} size={10.5} /> : <View />}
                        {eventName ? <Text style={[styles.event, { fontSize: 8, maxWidth: 160, color: tk.o.muted }]} numberOfLines={1}>{eventName}</Text> : null}
                    </View>
                ) : null}
                <View style={styles.stripRow}>
                    <View style={{ flexDirection: 'row', gap: 2 }}>
                        {state.board.map((code, i) => <Slot key={i} code={i < state.boardShown ? code : null} tk={tk} small />)}
                    </View>
                    {state.rows.map((r) => {
                        const out = r.folded || r.equity === 0;
                        const lead = r.equity !== null && r.equity === best && r.equity > 0;
                        return (
                            <View key={r.seat} style={[styles.stripHand, out && { opacity: 0.4 }]}>
                                <View style={{ flexDirection: 'row', gap: 2 }}>
                                    {r.cards.map((code, i) => <Slot key={i} code={r.hidden ? null : code} back={r.hidden} tk={tk} small />)}
                                </View>
                                <View style={{ gap: 1, minWidth: 30 }}>
                                    <Text style={[styles.stripEquity, { color: lead ? tk.o.win : tk.o.text }]}>{r.equity !== null ? `${r.equity}%` : '—'}</Text>
                                    <Text style={[styles.stripName, { color: tk.o.muted }]} numberOfLines={1}>{r.name}</Text>
                                </View>
                            </View>
                        );
                    })}
                </View>
            </View>
        </View>
    );
}

function PlayerRow({ row, leader, tk }: { row: OverlayRow; leader: boolean; tk: Tokens }) {
    const o = tk.o;
    const tone = {
        neutral: { bg: 'transparent', fg: o.text, border: tk.slot },
        accent: { bg: o.accent, fg: tk.onAccent, border: o.accent },
        win: { bg: withAlpha(o.win, 0.18), fg: o.win, border: withAlpha(o.win, 0.18) },
        warn: { bg: withAlpha(NEGATIVE, 0.16), fg: NEGATIVE, border: withAlpha(NEGATIVE, 0.16) },
        muted: { bg: tk.rowBg, fg: o.muted, border: tk.rowBg },
    }[row.chipTone];
    const r = Math.max(4, o.radius - 6);
    return (
        <View style={[styles.row, { backgroundColor: tk.rowBg, borderColor: tk.rowBorder, borderRadius: r },
            row.me && { borderColor: o.accent, borderWidth: 1.5 }, row.folded && { opacity: 0.45 }]}>
            <View style={{ flexDirection: 'row', gap: 3 }}>
                {row.cards.map((code, i) => <Slot key={i} code={row.hidden ? null : code} back={row.hidden} tk={tk} />)}
            </View>
            <View style={{ flex: 1, gap: 1 }}>
                <Text style={[styles.name, { color: o.text }]} numberOfLines={1}>{row.name}</Text>
                {row.stack && o.stacks ? <Text style={[styles.stack, { color: o.muted }]} numberOfLines={1}>{row.stack}</Text> : null}
            </View>
            {row.chip ? (
                <View style={[styles.chip, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                    <Text style={[styles.chipText, { color: tone.fg }]} numberOfLines={1}>{row.chip.toUpperCase()}</Text>
                </View>
            ) : null}
            {row.equity !== null ? (
                <Text style={[styles.equity, { color: leader ? o.win : o.text }]}>{row.equity}%</Text>
            ) : null}
        </View>
    );
}

function Slot({ code, back = false, small = false, tk }: { code: string | null; back?: boolean; small?: boolean; tk: Tokens }) {
    if (code) return <PlayingCard code={code} size={small ? 'xs' : 's'} />;
    return (
        <View style={[small ? styles.stripSlot : styles.slot, { borderColor: tk.slot },
            back ? { backgroundColor: tk.slotFill, borderStyle: 'solid' } : null]} />
    );
}

const styles = StyleSheet.create({
    canvas: { width: CANVAS_W, height: CANVAS_H, backgroundColor: 'transparent' },
    hook: { fontFamily: font.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.8, textAlign: 'center' },
    card: { borderWidth: 1, padding: 10, gap: 6, overflow: 'hidden' },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2, paddingBottom: 2 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    brandText: { fontFamily: font.sansSemiBold },
    event: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.7, textTransform: 'uppercase', maxWidth: 170 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 7, borderWidth: 1 },
    name: { fontFamily: font.sansSemiBold, fontSize: 13 },
    stack: { fontFamily: font.mono, fontSize: 10 },
    chip: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, borderWidth: 1, maxWidth: 104 },
    chipText: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.4 },
    equity: { fontFamily: font.monoMedium, fontSize: 19, letterSpacing: -0.6, minWidth: 44, textAlign: 'right' },
    boardRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 2, paddingTop: 2 },
    street: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.8, textTransform: 'uppercase' },
    slot: { width: 24, height: 33, borderRadius: 4, borderWidth: 1, borderStyle: 'dashed' },
    potLabel: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.8, textTransform: 'uppercase' },
    pot: { fontFamily: font.monoMedium, fontSize: 24, letterSpacing: -0.8 },
    foot: { marginHorizontal: -10, marginBottom: -10, marginTop: 2, paddingHorizontal: 12, paddingVertical: 6 },
    footText: { fontFamily: font.sansSemiBold, fontSize: 11 },
    stamp: { position: 'absolute', zIndex: 2, transform: [{ rotate: '-6deg' }], paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
    stampText: { fontFamily: font.display, fontSize: 18, letterSpacing: 0.5 },
    strip: { borderWidth: 1, paddingHorizontal: 9, paddingTop: 7, paddingBottom: 8, gap: 6 },
    stripHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    stripRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    stripHand: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    stripEquity: { fontFamily: font.monoMedium, fontSize: 13, letterSpacing: -0.3 },
    stripName: { fontFamily: font.sans, fontSize: 8.5, maxWidth: 52 },
    stripSlot: { width: 16, height: 22, borderRadius: 3, borderWidth: 1 },
});
