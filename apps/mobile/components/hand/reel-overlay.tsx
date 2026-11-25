// components/hand/reel-overlay.tsx
//
// What the exported reel shows over the video (Figma "Hand reel — as posted on
// Instagram", 67:3038): the layers showing at one moment, bottom first — text,
// photos and GIFs, and runout overlays, each either the full card (one row per
// player with hole cards, stack, the action chip and equity, then the board,
// the street and the pot), a one-row strip (board · both hands with equity)
// like the reels players already post, or separate: the players' plates (a
// players layer) and the board alone, drawn as the web studio draws them so a
// reel looks the same in both apps.
//
// Every colour, font and visible part comes from the reel's style
// (lib/hand/style.ts), so presets and a user's saved styles render the same
// way; a text layer can carry its own look. Where each layer sits, and how big,
// is its placement. Equity percentages animate as they appear and change, the
// way the creator picked (lib/hand/motion.ts), when given the moment to draw.
//
// Its words — streets, Pot, the action chips, the stamp, "You" — are in the
// app's language (lib/i18n/poker.ts), so the exported video is too. The seat
// labels arrive in English from lib/hand/hand.ts and are put into the language
// here, as they are drawn.
//
// A voice-over that carries its words shows subtitles over everything else
// (lib/hand/captions.ts), as the web draws them: the line being said, white,
// heavy and outlined, the word being said in the creator's second colour.
//
// It is laid out on a fixed 360×640 canvas (9:16). The editor scales that
// canvas down into its preview; the export captures it at 3× to 1080×1920, one
// PNG per stretch of time in which nothing changes.

import React from 'react';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { font } from '@/constants/design';
import { DarkTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { CARD_SIZES, PlayingCard, type CardSize } from '@/components/hand/playing-card';
import { Equity, shown } from '@/components/hand/equity-text';
import { KitBoard, KitBubble, KitPlates } from '@/components/hand/kit-overlay';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { formatChips } from '@/lib/hand/hand';
import { animatedState, type OverlayRow, type OverlayState } from '@/lib/hand/timeline';
import type { EquityAnim } from '@/lib/hand/motion';
import { BOX, MEDIA_W, fadeAlpha, type Placement, type TextLook, type VisualLayer } from '@/lib/hand/store';
import { DEFAULT_STYLE, onColor, withAlpha, type ReelStyle } from '@/lib/hand/style';
import { KIT_W, type Kit } from '@/lib/hand/kits';
import { SAFE } from '@/lib/hand/platforms';
import { DEFAULT_SECONDARY } from '@/lib/hand/creator';
import { CAPTION_Y, type CaptionShot } from '@/lib/hand/captions';
import { actionLabel, poker } from '@/lib/i18n/poker';

export const CANVAS_W = 360;
export const CANVAS_H = 640;
/** The watermark's box when placed (watermarkAt): wide enough for it, centred on the point. */
const WATERMARK_W = 120;
/** Box widths before scaling; the editor's handles use the same numbers. */
export const PART_W = {
    hook: 312, card: 332, strip: 340, badge: 240, board: KIT_W.board, players: KIT_W.plate, bubble: KIT_W.bubble,
    /** The separate style's plates and board, without a kit. */
    plates: BOX.plates, runout: BOX.board,
} as const;
/** onMeasure reports a runout layer's stamp as the layer's id with this after it. */
export const STAMP_PART = '#stamp';

/** A part's visible box inside its placed wrapper, before scaling. */
export interface PartRect { x: number; y: number; w: number; h: number }

/** Where a placed box starts on the canvas, and its scale from the top-left corner. */
const placed = (p: Placement, width: number): ViewStyle => ({
    position: 'absolute', left: p.x * CANVAS_W, top: p.y * CANVAS_H, width,
    transform: [{ scale: p.scale }], transformOrigin: 'top left',
});

/** The rotation, about the box's own centre (inside the scaled wrapper, so the wrapper still measures upright). */
const turned = (p: Placement): ViewStyle | null => (p.rotation ? { transform: [{ rotate: `${p.rotation}deg` }] } : null);

const STREET_LABEL = {
    get preflop() { return poker.preflop; }, get flop() { return poker.flop; }, get turn() { return poker.turn; }, get river() { return poker.river; },
};

/** A seat's label from hand.ts ("Bet 7M", "7M to call", "+32M") as the chip shows it, in the app's language. */
const chipLabel = (label: string) => actionLabel(label);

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

export function ReelOverlay({ state, layers, stamp, eventName, location, watermark, watermarkAt, reelStyle = DEFAULT_STYLE, kit = null, onMeasure, fadeAt, counting, captions, captionColor = DEFAULT_SECONDARY, style }: {
    state: OverlayState | null;
    /** The layers showing right now, bottom first. */
    layers: VisualLayer[];
    /** The stamp's text while it shows; it sits on the runout overlay. */
    stamp: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    /** Where the watermark goes instead of the lower right, its middle and top: on a replay, under the table (lib/replay/draft watermarkUnder). */
    watermarkAt?: { x: number; y: number } | null;
    reelStyle?: ReelStyle;
    /** The style kit the reel is drawn in: its board, plates, bubbles and stickers are art. */
    kit?: Kit | null;
    /** The editor's handles size themselves from this; the export leaves it out. */
    onMeasure?: (id: string, rect: PartRect) => void;
    /** The preview's moment: layers fade in and out around it. The export leaves it out; ffmpeg fades there. */
    fadeAt?: { t: number; end: number };
    /** The moment to draw, for animating equities: each runout layer works out its own from the states. */
    counting?: { states: OverlayState[]; t: number; mode: EquityAnim };
    /** The subtitles showing now (lib/hand/captions captionsAt), drawn over every layer. */
    captions?: CaptionShot[];
    /** The word being said: the creator's second colour (lib/hand/creator brandOf). */
    captionColor?: string;
    style?: StyleProp<ViewStyle>;
}) {
    const fade = (l: VisualLayer) => (fadeAt ? fadeAlpha(l, fadeAt.t, fadeAt.end) : 1);
    // Text is measured inside its wrapper (it centres in a fixed width); everything
    // else is the wrapper itself, whose box starts at the placement.
    const measure = (id: string, inner: boolean) => onMeasure
        ? (e: LayoutChangeEvent) => {
            const { x, y, width, height } = e.nativeEvent.layout;
            onMeasure(id, inner ? { x, y, w: width, h: height } : { x: 0, y: 0, w: width, h: height });
        }
        : undefined;
    const tk = tokens(reelStyle);
    const ev = tk.o.event ? eventName : null;
    const loc = tk.o.location ? location : null;
    return (
        <DarkTheme>
            <View style={[styles.canvas, style]} pointerEvents="none" collapsable={false}>
                {layers.map((l) => {
                    if (l.kind === 'text') {
                        const look = l.look ?? reelStyle.hook;
                        if (l.bubble && kit) {
                            return (
                                <View key={l.id} style={[placed(l.place, PART_W.bubble), { opacity: fade(l) }]} onLayout={measure(l.id, false)}>
                                    <View style={turned(l.place)}><KitBubble kit={kit} kind={l.bubble} text={l.text} look={look} /></View>
                                </View>
                            );
                        }
                        return (
                            <View key={l.id} style={[placed(l.place, PART_W.hook), { opacity: look.alpha * fade(l) }]}>
                                <View style={[{ alignItems: 'center' }, turned(l.place)]}>
                                    <Text style={hookStyle(look)} numberOfLines={3} onLayout={measure(l.id, true)}>
                                        {look.caps ? l.text.toUpperCase() : l.text}
                                    </Text>
                                </View>
                            </View>
                        );
                    }
                    if (l.kind === 'image' || l.kind === 'gif') {
                        const source = (l.kind === 'image' && l.sticker && kit?.stickerSource(l.sticker)) || { uri: l.uri };
                        return (
                            <View key={l.id} style={[placed(l.place, MEDIA_W), { opacity: fade(l) }]} onLayout={measure(l.id, false)}>
                                <View style={turned(l.place)}>
                                    <Image source={source} style={{ width: MEDIA_W, height: MEDIA_W / l.aspect }} contentFit="contain" transition={0} />
                                </View>
                            </View>
                        );
                    }
                    if (l.kind === 'badge') {
                        return (
                            <View key={l.id} style={[placed(l.place, PART_W.badge), { opacity: fade(l) }]}>
                                <View style={[{ alignItems: 'flex-start' }, turned(l.place)]}>
                                    <View style={styles.badge} onLayout={measure(l.id, true)}>
                                        <Avatar uri={l.avatar} handle={l.handle} size={44} />
                                        <View style={{ gap: 1, flexShrink: 1 }}>
                                            <Text style={[styles.badgeHandle, TEXT_FAMILY[reelStyle.hook.font]]} numberOfLines={1}>@{l.handle}</Text>
                                            {l.platforms ? <Text style={[styles.badgeLine, l.accent ? { color: l.accent } : null]} numberOfLines={1}>{l.platforms.toUpperCase()}</Text> : null}
                                        </View>
                                    </View>
                                </View>
                            </View>
                        );
                    }
                    // Its equities animate from when it appears, or from each change after.
                    const st = counting && counting.mode !== 'none' ? animatedState(counting.states, counting.t, l.from) ?? state : state;
                    if (!st) return null;
                    const mode = counting?.mode ?? 'none';
                    if (l.kind === 'players') {
                        if (!kit) {
                            return (
                                <View key={l.id} style={[placed(l.place, PART_W.plates), { opacity: tk.o.alpha * fade(l) }]} onLayout={measure(l.id, false)}>
                                    <View style={turned(l.place)}><Plates state={st} mode={mode} tk={tk} /></View>
                                </View>
                            );
                        }
                        return (
                            <View key={l.id} style={[placed(l.place, PART_W.players), { opacity: fade(l) }]} onLayout={measure(l.id, false)}>
                                <View style={turned(l.place)}><KitPlates kit={kit} state={st} mode={mode} /></View>
                            </View>
                        );
                    }
                    if (l.variant === 'board' && !kit && !l.kitPart) {
                        return (
                            <View key={l.id} style={[placed(l.place, PART_W.runout), { opacity: tk.o.alpha * fade(l) }]} onLayout={measure(l.id, false)}>
                                <View style={turned(l.place)}>
                                    <Board state={st} stampText={stamp} tk={tk} stamp={reelStyle.stamp} onStamp={measure(`${l.id}${STAMP_PART}`, true)} />
                                </View>
                            </View>
                        );
                    }
                    if (l.variant === 'board' && kit) {
                        return (
                            <View key={l.id} style={[placed(l.place, PART_W.board), { opacity: fade(l) }]} onLayout={measure(l.id, false)}>
                                <View style={turned(l.place)}>
                                    {stamp ? <Stamp text={stamp} stamp={reelStyle.stamp} style={{ top: -28, right: 10 }} onLayout={measure(`${l.id}${STAMP_PART}`, true)} /> : null}
                                    <KitBoard kit={kit} state={st} watermark={watermark} />
                                </View>
                            </View>
                        );
                    }
                    // A kit's board without its kit: the strip, where the board was.
                    const variant = l.variant === 'board' ? 'strip' : l.variant;
                    return (
                        <View key={l.id} style={[placed(l.place, PART_W[variant]), { opacity: tk.o.alpha * fade(l) }]} onLayout={measure(l.id, false)}>
                            <View style={turned(l.place)}>
                                {variant === 'strip'
                                    ? <Strip state={st} mode={mode} stampText={stamp} eventName={ev} watermark={watermark} tk={tk} stamp={reelStyle.stamp} onStamp={measure(`${l.id}${STAMP_PART}`, true)} />
                                    : <Card state={st} mode={mode} stampText={stamp} eventName={ev} location={loc} watermark={watermark} tk={tk} stamp={reelStyle.stamp} onStamp={measure(`${l.id}${STAMP_PART}`, true)} />}
                            </View>
                        </View>
                    );
                })}
                {captions?.length ? <Captions shots={captions} color={captionColor} /> : null}
                {/* The card, the strip and a kit's board carry the brand; without one showing it goes where the web puts it. */}
                {watermark && !layers.some((l) => l.kind === 'runout' && !(l.variant === 'board' && !kit && !l.kitPart))
                    ? <Text style={[styles.watermark, watermarkAt && { right: undefined, left: watermarkAt.x - WATERMARK_W / 2, top: watermarkAt.y, width: WATERMARK_W, textAlign: 'center' }]}>PokerCreator.ai</Text> : null}
            </View>
        </DarkTheme>
    );
}

// ── Subtitles ─────────────────────────────────────────────────────────

/** The web's 74 px type on its 1080-wide frame, and the least it shrinks to for a long word. */
const CAPTION_SIZE = 74 / 3;
const CAPTION_MIN = 44 / 3;
/** The bold face's average advance per character, in ems: a line is sized without measuring it, the same in the preview and the export. */
const CAPTION_EM = 0.58;
/** The outline, as the web's stroke (0.16 of the size, half of it outside the letters): the line drawn black at these offsets under it. */
const OUTLINE: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.71, 0.71], [-0.71, 0.71], [0.71, -0.71], [-0.71, -0.71]];

/**
 * A line of subtitles on the canvas: its centre, its box (the line's estimated
 * width), its type size, and the widest it may run (the safe area's width).
 * Unmoved, it is centred and kept inside the safe area (lib/hand/platforms
 * SAFE), so a platform's buttons never sit on it; moved, it centres where it
 * was put. The editor's handle uses the same box.
 */
export function captionBox(s: CaptionShot): { cx: number; cy: number; w: number; h: number; size: number; room: number } {
    const chars = s.words.reduce((n, w, i) => n + w.text.length + (i ? 1 : 0), 0);
    const room = (SAFE.right - SAFE.left) * CANVAS_W;
    const size = Math.max(CAPTION_MIN, Math.min(CAPTION_SIZE, room / Math.max(1, chars * CAPTION_EM)));
    const w = Math.min(room, chars * CAPTION_EM * size) + 16;
    const h = Math.round(size * 1.3);
    const cx = s.at ? s.at.x * CANVAS_W : Math.max(SAFE.left * CANVAS_W + w / 2, Math.min(CANVAS_W / 2, SAFE.right * CANVAS_W - w / 2));
    const cy = (s.at?.y ?? s.y ?? CAPTION_Y) * CANVAS_H;
    return { cx, cy, w, h, size, room };
}

/** Each voice-over's line: white, heavy, outlined in black with a soft shadow, the word being said in `color`. */
function Captions({ shots, color }: { shots: CaptionShot[]; color: string }) {
    return (
        <>
            {shots.map((s) => {
                const b = captionBox(s);
                const r = b.size * 0.08;
                const line = s.words.map((w) => w.text).join(' ');
                const type: TextStyle = { ...styles.caption, fontSize: b.size, lineHeight: b.h, width: b.room, height: b.h };
                // One size for every copy: the outline must sit exactly under the letters.
                const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: CAPTION_MIN / CAPTION_SIZE } as const;
                return (
                    <View key={s.id} style={{ position: 'absolute', left: b.cx - b.room / 2, top: b.cy - b.h / 2, width: b.room, height: b.h }}>
                        {OUTLINE.map(([dx, dy], i) => (
                            <Text key={i} {...fit} style={[type, styles.captionCopy, { left: dx * r, top: dy * r, color: '#000000' }, i === 0 && styles.captionShadow]}>{line}</Text>
                        ))}
                        <Text {...fit} style={[type, styles.captionCopy, { color: '#FFFFFF' }]}>
                            {s.words.map((w, i) => <Text key={i} style={w.on ? { color } : null}>{i ? ` ${w.text}` : w.text}</Text>)}
                        </Text>
                    </View>
                );
            })}
        </>
    );
}

/**
 * The separate style's plates (apps/web lib/reel/render.ts drawPlayers, at a
 * third of its size): one per seat, stacked — the cards, the name, the equity
 * on the right in the win colour for the leader. On the river the winner's
 * plate is ringed in that colour; until then the filmer's in the accent.
 */
function Plates({ state, mode, tk }: { state: OverlayState; mode: EquityAnim; tk: Tokens }) {
    const best = Math.max(...state.rows.map((r) => shown(r, mode)));
    const radius = Math.min(tk.o.radius, 14);
    return (
        <View style={{ gap: BOX.plateGap }}>
            {state.rows.map((r) => {
                const lead = r.equity !== null && shown(r, mode) === best && best > 0;
                const won = state.street === 'river' && lead;
                const ring = won ? { borderColor: tk.o.win, borderWidth: 1.7 } : r.me ? { borderColor: tk.o.accent, borderWidth: 1.5 } : null;
                return (
                    <View key={r.seat} style={[styles.plate, { backgroundColor: tk.bg, borderRadius: radius }, ring, r.folded && { opacity: 0.45 }]}>
                        <View style={{ flexDirection: 'row', gap: 10 / 3 }}>
                            {r.cards.map((code, i) => <Slot key={i} code={r.hidden ? null : code} back={r.hidden} tk={tk} size="sm" />)}
                        </View>
                        <Text style={[styles.plateName, { color: tk.o.text }]} numberOfLines={1}>{r.name}</Text>
                        {r.equity !== null ? (
                            <View style={state.street === 'river' && !lead ? { opacity: 0.45 } : null}>
                                <Equity value={r.equity} change={r.change} mode={mode} style={styles.plateEquity} color={lead ? tk.o.win : tk.o.text} lineH={22} />
                            </View>
                        ) : null}
                    </View>
                );
            })}
        </View>
    );
}

/** The separate style's board (apps/web lib/reel/render.ts drawRunout, at a third of its size): five cards in a row, the stamp on its corner. */
function Board({ state, stampText, tk, stamp, onStamp }: {
    state: OverlayState; stampText: string | null; tk: Tokens; stamp: ReelStyle['stamp']; onStamp?: (e: LayoutChangeEvent) => void;
}) {
    return (
        <View>
            {stampText ? <Stamp text={stampText} stamp={stamp} style={{ top: -26, right: 8 }} onLayout={onStamp} /> : null}
            <View style={[styles.boardBox, { backgroundColor: tk.bg, borderRadius: Math.min(tk.o.radius, 14) }]}>
                {state.board.map((code, i) => <Slot key={i} code={i < state.boardShown ? code : null} tk={tk} size="m" />)}
            </View>
        </View>
    );
}

function Card({ state, mode, stampText, eventName, location, watermark, tk, stamp, onStamp }: {
    state: OverlayState; mode: EquityAnim; stampText: string | null; eventName: string | null; location: string | null; watermark: boolean; tk: Tokens; stamp: ReelStyle['stamp'];
    onStamp?: (e: LayoutChangeEvent) => void;
}) {
    return (
        <>
            {stampText ? <Stamp text={stampText} stamp={stamp} style={{ top: -26, right: 10 }} onLayout={onStamp} /> : null}
            <View style={[styles.card, { backgroundColor: tk.bg, borderColor: tk.border, borderRadius: tk.o.radius }]}>
                {watermark || eventName ? (
                    <View style={styles.head}>
                        {watermark ? <Brand tk={tk} size={12} /> : <View />}
                        {eventName ? <Text style={[styles.event, { color: tk.o.muted }]} numberOfLines={1}>{eventName}</Text> : null}
                    </View>
                ) : null}

                {state.rows.map((r) => (
                    <PlayerRow key={r.seat} row={r} tk={tk} mode={mode}
                        leader={r.equity !== null && shown(r, mode) === Math.max(...state.rows.map((x) => shown(x, mode))) && shown(r, mode) > 0} />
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
                            <Text style={[styles.potLabel, { color: tk.o.muted }]}>{poker.pot}</Text>
                            <Text style={[styles.pot, { color: tk.o.text }]}>{formatChips(state.pot)}</Text>
                        </View>
                    ) : null}
                </View>

                {location ? (
                    <View style={[styles.foot, { backgroundColor: withAlpha(tk.o.accent, tk.o.opacity) }]}>
                        <Text style={[styles.footText, { color: tk.onAccent }]} numberOfLines={1}>{location}</Text>
                    </View>
                ) : null}
            </View>
        </>
    );
}

/** Instagram's story ring around the avatar: what viewers read as "a creator". */
const RING = ['#F9CE34', '#EE2A7B', '#6228D7'] as const;

/** The creator's photo in a ring — the story ring, or `ring` in one colour — or their initial without one. */
export function Avatar({ uri, handle, size, ring }: { uri: string | null; handle: string; size: number; ring?: string }) {
    const width = Math.max(2.5, size * 0.055);
    const gap = Math.max(2, size * 0.045);
    const inner = size - 2 * (width + gap);
    const face = (
        <View style={{ flex: 1, borderRadius: size / 2, backgroundColor: '#0A0A0A', padding: gap }}>
            {uri
                ? <Image source={{ uri }} style={{ width: inner, height: inner, borderRadius: inner / 2 }} contentFit="cover" transition={0} />
                : (
                    <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: '#2A2C3A', alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ fontFamily: font.display, fontSize: inner * 0.42, color: '#FFFFFF' }}>{(handle[0] ?? '?').toUpperCase()}</Text>
                    </View>
                )}
        </View>
    );
    const box = { width: size, height: size, borderRadius: size / 2, padding: width };
    return ring
        ? <View style={[box, { backgroundColor: ring }]}>{face}</View>
        : <LinearGradient colors={RING} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={box}>{face}</LinearGradient>;
}

function hookStyle(h: TextLook): StyleProp<TextStyle> {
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
            <Text style={[styles.brandText, { fontSize: size, color: tk.o.text }]}>PokerCreator.ai</Text>
        </View>
    );
}

function Stamp({ text, stamp, style, small = false, onLayout }: { text: string; stamp: ReelStyle['stamp']; style: ViewStyle; small?: boolean; onLayout?: (e: LayoutChangeEvent) => void }) {
    return (
        // The stamp sits on the overlay, so its opacity combines with the overlay's.
        <View style={[styles.stamp, { backgroundColor: stamp.bg, opacity: stamp.alpha }, style]} onLayout={onLayout}>
            <Text style={[styles.stampText, { color: stamp.color }, small && { fontSize: 15 }]}>{text}</Text>
        </View>
    );
}

/**
 * The strip: brand and event on top, then the board and each hand with its
 * equity on one row. A hand that is drawing dead fades out; the leader's
 * number takes the win colour.
 */
function Strip({ state, mode, stampText, eventName, watermark, tk, stamp, onStamp }: {
    state: OverlayState; mode: EquityAnim; stampText: string | null; eventName: string | null; watermark: boolean; tk: Tokens; stamp: ReelStyle['stamp'];
    onStamp?: (e: LayoutChangeEvent) => void;
}) {
    const best = Math.max(...state.rows.map((r) => shown(r, mode)));
    return (
        <View>
            {stampText ? <Stamp text={stampText} stamp={stamp} style={{ top: -24, right: 8 }} small onLayout={onStamp} /> : null}
            <View style={[styles.strip, { backgroundColor: tk.bg, borderColor: tk.border, borderRadius: Math.min(tk.o.radius, 16) }]}>
                {watermark || eventName ? (
                    <View style={styles.stripHead}>
                        {watermark ? <Brand tk={tk} size={10.5} /> : <View />}
                        {eventName ? <Text style={[styles.event, { fontSize: 8, maxWidth: 160, color: tk.o.muted }]} numberOfLines={1}>{eventName}</Text> : null}
                    </View>
                ) : null}
                {/* Board and two hands share one row; a multiway pot gives the hands a row of their own under the board. */}
                {state.rows.length > 2 ? (
                    <View style={{ flexDirection: 'row', gap: 2 }}>
                        {state.board.map((code, i) => <Slot key={i} code={i < state.boardShown ? code : null} tk={tk} small />)}
                    </View>
                ) : null}
                <View style={styles.stripRow}>
                    {state.rows.length > 2 ? null : (
                        <View style={{ flexDirection: 'row', gap: 2 }}>
                            {state.board.map((code, i) => <Slot key={i} code={i < state.boardShown ? code : null} tk={tk} small />)}
                        </View>
                    )}
                    {state.rows.map((r) => {
                        const out = r.folded || r.equity === 0;
                        const lead = r.equity !== null && shown(r, mode) === best && best > 0;
                        return (
                            <View key={r.seat} style={[styles.stripHand, out && { opacity: 0.4 }]}>
                                <View style={{ flexDirection: 'row', gap: 2 }}>
                                    {r.cards.map((code, i) => <Slot key={i} code={r.hidden ? null : code} back={r.hidden} tk={tk} small />)}
                                </View>
                                <View style={{ gap: 1, minWidth: 30 }}>
                                    {r.equity !== null
                                        ? <Equity value={r.equity} change={r.change} mode={mode} style={styles.stripEquity} color={lead ? tk.o.win : tk.o.text} lineH={16} />
                                        : <Text style={[styles.stripEquity, { color: tk.o.text }]}>—</Text>}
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

function PlayerRow({ row, leader, tk, mode }: { row: OverlayRow; leader: boolean; tk: Tokens; mode: EquityAnim }) {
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
                    {/* "AUMENTA PARA 1,5M" runs longer than "RAISE TO 1.5M": it shrinks a little rather than cut off. */}
                    <Text style={[styles.chipText, { color: tone.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{chipLabel(row.chip).toUpperCase()}</Text>
                </View>
            ) : null}
            {row.equity !== null ? (
                <Equity value={row.equity} change={row.change} mode={mode} style={styles.equity} color={leader ? o.win : o.text} lineH={23} />
            ) : null}
        </View>
    );
}

/** A card, or its empty slot: dashed until dealt, filled for a hidden hand. `size` beats `small` (xs) and the default (s). */
function Slot({ code, back = false, small = false, size, tk }: { code: string | null; back?: boolean; small?: boolean; size?: CardSize; tk: Tokens }) {
    const s = size ?? (small ? 'xs' : 's');
    if (code) return <PlayingCard code={code} size={s} />;
    const box = size ? { width: CARD_SIZES[s].w, height: CARD_SIZES[s].h, borderRadius: CARD_SIZES[s].r, borderWidth: 1, borderStyle: 'dashed' as const } : null;
    return (
        <View style={[small && !size ? styles.stripSlot : styles.slot, box, { borderColor: tk.slot },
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
    plate: { flexDirection: 'row', alignItems: 'center', height: BOX.plateH, paddingLeft: 6, paddingRight: 10, borderWidth: 0 },
    plateName: { flex: 1, marginLeft: 28 / 3, fontFamily: font.sansSemiBold, fontSize: 44 / 3 },
    plateEquity: { fontFamily: font.monoMedium, fontSize: 18, letterSpacing: -0.5, textAlign: 'right' },
    boardBox: { flexDirection: 'row', alignSelf: 'flex-start', gap: 5.5, padding: 8 },
    caption: { fontFamily: font.display, textAlign: 'center', letterSpacing: -0.2 },
    captionCopy: { position: 'absolute', left: 0, top: 0 },
    captionShadow: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 4 / 3 }, textShadowRadius: 6 },
    watermark: {
        position: 'absolute', right: 16, top: 0.845 * CANVAS_H - 10, fontFamily: font.sansSemiBold, fontSize: 10, color: 'rgba(255,255,255,0.88)',
        textShadowColor: 'rgba(0,0,0,0.55)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 3.5,
    },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 9, maxWidth: PART_W.badge },
    badgeHandle: { fontFamily: font.display, fontSize: 19, color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
    badgeLine: { fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 0.6, color: '#F5C542', textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
});
