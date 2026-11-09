// components/hand/kit-overlay.tsx
//
// A hand reel drawn in a style kit (lib/hand/kits.ts): the kit's art with the
// hand drawn in code on top, in the boxes the backend measured on each piece —
// the board plate with the five board cards (the kit's card back until a street
// is out), one player plate per player stacked together (hole cards, name, and
// an equity bar that fills as the percentage counts), and the callout bubbles
// with their words. Laid out on reel-overlay's 360×640 canvas like every layer,
// so the preview and the export draw it the same way.
//
// A bubble's words are a text layer's (the hook, the all-in, the key moment),
// written in the app's language when auto edit laid the reel out and editable
// after, so they are drawn as they are; seat names come from the timeline in
// the app's language too.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { font } from '@/constants/design';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { Equity, shown } from '@/components/hand/equity-text';
import { isRed, rankLabel, suitSymbol, type CardCode } from '@/lib/hand/cards';
import type { EquityAnim } from '@/lib/hand/motion';
import type { OverlayState } from '@/lib/hand/timeline';
import type { TextLook } from '@/lib/hand/store';
import { KIT_W, PLATE_GAP, boardHeight, bubbleHeight, plateHeight, type BubbleKind, type Box, type Kit } from '@/lib/hand/kits';

const RED = '#D63B2E';
const BLACK = '#0A0A0A';
const BAR = { lead: '#3FCF5A', mid: '#F2C230', low: '#E8483B' } as const;

/** The darkest colour of the kit, for words drawn on its light parts. */
export function inkOf(kit: Kit): string {
    const lum = (hex: string) => {
        const n = parseInt(hex.replace('#', ''), 16);
        return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
    };
    return [...kit.palette].sort((a, b) => lum(a) - lum(b))[0] ?? '#1B1F4B';
}

/** A box inside a piece drawn `w` × `h`, as absolute position. */
const at = (b: Box, w: number, h: number) => ({ position: 'absolute' as const, left: b.x * w, top: b.y * h, width: b.w * w, height: b.h * h });

/** A card face filling its slot: white, rank over suit. */
function Face({ code, w, h }: { code: CardCode; w: number; h: number }) {
    const fg = isRed(code) ? RED : BLACK;
    const size = Math.min(h * 0.36, w * 0.55);
    return (
        <View style={[styles.face, { width: w * 0.92, height: h * 0.94, borderRadius: Math.min(w, h) * 0.12 }]}>
            <Text style={[styles.rank, { fontSize: size, lineHeight: size * 1.05, color: fg }]} allowFontScaling={false}>{rankLabel(code)}</Text>
            <Text style={{ fontSize: size, lineHeight: size * 1.1, color: fg }} allowFontScaling={false}>{suitSymbol(code)}</Text>
        </View>
    );
}

/** A playing card's width ÷ height. */
const CARD_ASPECT = 5 / 7;

/**
 * One card slot of a piece: the card, or the kit's card back while it isn't
 * out — card-shaped inside the slot whatever its shape, so a near-square slot
 * doesn't squash it.
 */
function Slot({ kit, box, w, h, code }: { kit: Kit; box: Box; w: number; h: number; code: CardCode | null }) {
    const sw = box.w * w, sh = box.h * h;
    const ch = Math.min(sh * 1.02, (sw * 0.98) / CARD_ASPECT), cw = ch * CARD_ASPECT;
    return (
        <View style={[at(box, w, h), styles.center]}>
            {code
                ? <Face code={code} w={cw} h={ch} />
                : <Image source={kit.source('cardBack')} style={{ width: cw * 0.92, height: ch * 0.94, borderRadius: cw * 0.12 }} contentFit="cover" transition={0} />}
        </View>
    );
}

export function KitBoard({ kit, state, watermark }: { kit: Kit; state: OverlayState; watermark: boolean }) {
    const w = KIT_W.board, h = boardHeight(kit);
    return (
        <View style={{ width: w }}>
            <View style={{ width: w, height: h }}>
                <Image source={kit.source('board')} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} />
                {kit.pieces.board.slots.slice(0, 5).map((box, i) => (
                    <Slot key={i} kit={kit} box={box} w={w} h={h} code={i < state.boardShown ? (state.board[i] as CardCode | null) : null} />
                ))}
            </View>
            {watermark ? <Text style={styles.brand}>✦ PokerCreator.ai</Text> : null}
        </View>
    );
}

export function KitPlates({ kit, state, mode }: { kit: Kit; state: OverlayState; mode: EquityAnim }) {
    const w = KIT_W.plate, h = plateHeight(kit);
    const p = kit.pieces.nameplate;
    const ink = inkOf(kit);
    const best = Math.max(...state.rows.map((r) => shown(r, mode)));
    return (
        <View style={{ width: w, gap: PLATE_GAP }}>
            {state.rows.map((r) => {
                const now = shown(r, mode);
                const out = r.folded || (state.final && r.equity === 0);
                const fill = now < 0 ? 0 : now;
                const tone = now === best && best > 0 ? BAR.lead : fill >= 25 ? BAR.mid : BAR.low;
                const bar = at(p.bar, w, h);
                const name = at(p.name, w, h);
                return (
                    <View key={r.seat} style={[{ width: w, height: h }, out && { opacity: 0.55 }]}>
                        <Image source={kit.source('nameplate')} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} />
                        {p.slots.slice(0, 2).map((box, i) => (
                            <Slot key={i} kit={kit} box={box} w={w} h={h} code={r.hidden ? null : (r.cards[i] as CardCode | null)} />
                        ))}
                        <View style={[name, styles.nameBox]}>
                            <Text style={[styles.name, { color: ink, fontSize: name.height * 0.8 }]} numberOfLines={1}>{r.name}</Text>
                        </View>
                        <View style={[bar, { borderRadius: bar.height / 2, overflow: 'hidden' }]}>
                            <View style={{ position: 'absolute', left: bar.width * 0.02, top: bar.height * 0.14, height: bar.height * 0.72, width: bar.width * 0.96 * (fill / 100), borderRadius: bar.height, backgroundColor: tone }} />
                            <View style={styles.barLabel}>
                                {r.equity !== null
                                    ? <Equity value={r.equity} change={r.change} mode={mode} style={[styles.pct, { fontSize: bar.height * 0.95 }]} color="#FFFFFF" lineH={bar.height} />
                                    : <Text style={[styles.pct, { fontSize: bar.height * 0.95, color: '#FFFFFF' }]}>—</Text>}
                            </View>
                        </View>
                    </View>
                );
            })}
        </View>
    );
}

export function KitBubble({ kit, kind, text, look }: { kit: Kit; kind: BubbleKind; text: string; look: TextLook }) {
    const w = KIT_W.bubble, h = bubbleHeight(kit, kind);
    const box = at(kit.pieces[kind].text, w, h);
    const words = look.caps ? text.toUpperCase() : text;
    // As big as fits: the longest line across the box, at most three lines down it.
    // A word longer than a line (a German compound someone typed; "SIEBENER-ZWEIER"
    // breaks at its hyphen) sets the size instead, so it never breaks mid-word.
    const lines = Math.min(3, Math.max(1, Math.ceil(words.length / 11)));
    const longest = Math.max(...words.split(/[\s-]+/).map((x) => x.length));
    const size = Math.min(box.height / (lines * 1.08), box.width / (Math.max(Math.min(words.length, 11), longest) * 0.56));
    const light = kind === 'check';
    return (
        <View style={{ width: w, height: h }}>
            <Image source={kit.source(kind)} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} />
            <View style={[box, styles.center]}>
                <Text
                    style={[styles.bubble, TEXT_FAMILY[look.font], { fontSize: size, lineHeight: size * 1.02, color: light ? inkOf(kit) : kind === 'allin' ? '#FFE14A' : '#FFFFFF' }, !light && styles.outlined]}
                    numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.6}
                >
                    {words}
                </Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    center: { alignItems: 'center', justifyContent: 'center' },
    face: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(10,10,10,0.25)', alignItems: 'center', justifyContent: 'center' },
    rank: { fontFamily: font.sansSemiBold, letterSpacing: -0.5 },
    nameBox: { justifyContent: 'center', paddingHorizontal: 6 },
    name: { fontFamily: font.display, letterSpacing: -0.2 },
    barLabel: { ...StyleSheet.absoluteFillObject, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 6 },
    pct: { fontFamily: font.display, textShadowColor: 'rgba(10,12,40,0.9)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 3 },
    bubble: { textAlign: 'center' },
    outlined: { textShadowColor: 'rgba(10,12,40,0.95)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
    brand: { alignSelf: 'flex-end', marginTop: 3, fontFamily: font.sansSemiBold, fontSize: 8, color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
});
