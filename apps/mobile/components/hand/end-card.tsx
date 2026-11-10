// components/hand/end-card.tsx
//
// What a reel ends on: three seconds after the clip, over its last frame held
// still (blurred by the export where the template wants it), the creator's end
// card. Every template shows the same things — avatar, @handle, call to action,
// the line under the handle — in the creator's brand colours (lib/hand/creator),
// over the creator's drawn background when there is one,
// laid out inside Instagram's safe area: nothing important above 13% (its
// header) or below 87% (its caption), nothing in the right 11% (its buttons).
// Drawn on the same 360×640 canvas as the rest of the reel, so the export
// captures it at 3× like any other overlay and the editor previews it scaled.
//
// At a moment `t` into the end card each element (avatar, handle, button, line)
// and each extra layer is drawn as its animation has it then (lib/hand/
// end-card-design); without `t` everything is simply there. The export captures
// it frame by frame where something moves.
//
// With a style kit on the design, the kit's end card art is the background (it
// leaves its middle calm for the avatar and handle), the kit's colours stand in
// for brand colours the creator hasn't set, and its mascot and stickers can be
// layers on top.

import React, { createContext, useContext, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { font } from '@/constants/design';
import { DarkTheme } from '@/hooks/use-theme';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { Avatar, CANVAS_H, CANVAS_W } from '@/components/hand/reel-overlay';
import { brandOf, type CreatorProfile, type OutroTemplate } from '@/lib/hand/creator';
import { DEFAULT_STYLE, onColor, withAlpha, type ReelStyle } from '@/lib/hand/style';
import { t } from '@/lib/i18n';
import { animState, normalizeDesign, type Anim, type CardElement, type CardExtra, type EndCardDesign } from '@/lib/hand/end-card-design';
import { useKit, type Kit, type PieceSource } from '@/lib/hand/kits';
import { Ambient, Backdrop } from '@/components/hand/end-card-bg';

export interface EndCardTemplate {
    id: OutroTemplate;
    /** The template's name in the editor, in the app's language. */
    name: string;
    /** The held frame under the card is blurred; templates that cover it or frame it leave it sharp. */
    blur: boolean;
}

const NAME = t.reel.endCards;

export const END_CARDS: EndCardTemplate[] = [
    { id: 'spotlight', get name() { return NAME.spotlight; }, blur: true },
    { id: 'black', get name() { return NAME.black; }, blur: false },
    { id: 'brand', get name() { return NAME.brand; }, blur: false },
    { id: 'gradient', get name() { return NAME.gradient; }, blur: false },
    { id: 'card', get name() { return NAME.card; }, blur: true },
    { id: 'lower', get name() { return NAME.lower; }, blur: false },
    { id: 'poster', get name() { return NAME.poster; }, blur: true },
    { id: 'split', get name() { return NAME.split; }, blur: false },
    { id: 'neon', get name() { return NAME.neon; }, blur: false },
];

export function endCardOf(id: OutroTemplate | undefined): EndCardTemplate {
    return END_CARDS.find((t) => t.id === id) ?? END_CARDS[0];
}

interface Props {
    c: CreatorProfile;
    primary: string;
    secondary: string;
    /** The reel's hook font, so the card reads as the same reel. */
    family: StyleProp<TextStyle>;
    /** A drawn background is under the card: the templates that fill the frame let it show through. */
    art: boolean;
    /** How dark the layer over what's behind is (overlayOf). */
    dim: number;
}

/**
 * Each layout's own layer over what's behind it: the dimming over the reel's last
 * frame, or how much of a filled layout's colour stays over a drawn background.
 * Lower and Split cover nothing, so the design's overlay doesn't touch them.
 */
export const OVERLAY: Partial<Record<OutroTemplate, number>> = { spotlight: 0.5, black: 0.55, brand: 0.55, gradient: 0.55, card: 0.35, poster: 0.62, neon: 0.55 };

/** The layer the card draws: the design's when set, else the layout's own; null for a layout without one. */
export function overlayOf(template: OutroTemplate, design: EndCardDesign): number | null {
    const own = OVERLAY[template];
    return own === undefined ? null : design.overlay ?? own;
}

/** The moment being drawn, for the pieces: undefined draws everything in place. */
const Moment = createContext<{ t: number | undefined; design: EndCardDesign }>({ t: undefined, design: normalizeDesign(null) });

/** A box on the card, in canvas pixels. */
export interface CardRect { x: number; y: number; w: number; h: number }

/** In the end card editor: tapping an element picks it, and each reports where it sits so the editor can outline it. */
export interface CardPicking {
    onPick: (el: CardElement) => void;
    onRect: (el: CardElement, r: CardRect) => void;
}
const Picking = createContext<{ pick: CardPicking | null; canvas: React.RefObject<View | null> | null }>({ pick: null, canvas: null });

/** The props that make an element pickable: a tap, and its box measured against the canvas whenever it lays out. */
function usePick(el: CardElement) {
    const { pick, canvas } = useContext(Picking);
    const ref = useRef<View & Text>(null);
    if (!pick) return {};
    return {
        ref,
        onPress: () => pick.onPick(el),
        onLayout: () => {
            const root = canvas?.current;
            if (root) ref.current?.measureLayout(root, (x, y, w, h) => pick.onRect(el, { x, y, w, h }));
        },
    };
}

/** An element's look at the moment being drawn, and how much of its text a typewriter shows. */
function useEl(el: CardElement, length = 0): { style: ViewStyle; chars: number | null; pick: ReturnType<typeof usePick> } {
    const { t: at, design } = useContext(Moment);
    const pick = usePick(el);
    const st = animState(design.anims[el], at, design.duration, length);
    // Moved and sized in the editor on top of how it animates; a deleted one keeps its room, unseen.
    const place = design.places[el] ?? { dx: 0, dy: 0, scale: 1 };
    const hidden = design.hidden.includes(el);
    return {
        style: { opacity: hidden ? 0 : st.opacity, transform: [{ translateX: place.dx + st.translateX }, { translateY: place.dy + st.translateY }, { scale: st.scale * place.scale }, { rotate: `${st.rotate}deg` }] },
        chars: st.chars,
        pick,
    };
}

function styleOf(a: Anim, at: number | undefined, duration: number, length = 0): { style: ViewStyle; chars: number | null } {
    const st = animState(a, at, duration, length);
    return { style: { opacity: st.opacity, transform: [{ translateX: st.translateX }, { translateY: st.translateY }, { scale: st.scale }, { rotate: `${st.rotate}deg` }] }, chars: st.chars };
}

const cut = (text: string, chars: number | null) => (chars === null ? text : text.slice(0, chars));

export function EndCard({ creator, reelStyle = DEFAULT_STYLE, style, t: at, picking = null, clip = true, playing = false }: {
    creator: CreatorProfile; reelStyle?: ReelStyle; style?: StyleProp<ViewStyle>;
    /** Seconds into the end card; leave out to draw it at rest. */
    t?: number;
    /** In the editor: the card's elements take taps. */
    picking?: CardPicking | null;
    /** False in the export's captures: it lays an animated background's clip in under them itself. */
    clip?: boolean;
    /** Whether the card is playing: an animated background runs only then. */
    playing?: boolean;
}) {
    const canvas = useRef<View>(null);
    const design = normalizeDesign(creator.endCard);
    const kit = useKit(design.kitId);
    // The kit's colours where the creator has set none.
    const brand = brandOf(creator, reelStyle);
    const primary = creator.primary ?? kit?.palette[0] ?? brand.primary;
    const secondary = creator.secondary ?? kit?.palette[1] ?? brand.secondary;
    const background: PieceSource | null = creator.art ? { uri: creator.art } : kit ? kit.source('endcard') : null;
    const props: Props = { c: creator, primary, secondary, family: TEXT_FAMILY[reelStyle.hook.font], art: !!background || !!design.bg.video, dim: overlayOf(endCardOf(creator.outro).id, design) ?? 0 };
    const Body = BODIES[endCardOf(creator.outro).id];
    return (
        <DarkTheme>
            <Moment.Provider value={{ t: at, design }}>
            <Picking.Provider value={{ pick: picking, canvas }}>
                <View ref={canvas} style={[s.canvas, style]} pointerEvents={picking ? 'box-none' : 'none'} collapsable={false}>
                    <Backdrop source={background} bg={design.bg} t={at ?? 0} duration={design.duration} clip={clip} playing={playing} />
                    <Body {...props} />
                    <Ambient fx={design.bg.fx} strength={design.bg.strength} t={at ?? 0} glow={primary} />
                    {design.extras.map((x) => <Extra key={x.id} x={x} family={props.family} t={at} duration={design.duration} kit={kit} />)}
                </View>
            </Picking.Provider>
            </Moment.Provider>
        </DarkTheme>
    );
}

/** A text or image added on top of the card, centred on its point. */
/** A kit piece's image, when the extra is one and its kit is the card's. */
function pieceOf(x: CardExtra, kit: Kit | null): PieceSource | null {
    if (!x.kitPiece || !kit || kit.id !== x.kitPiece.kitId) return null;
    return 'sticker' in x.kitPiece ? kit.stickerSource(x.kitPiece.sticker) : kit.source('mascot');
}

/** An added text's or image's box on the card, in canvas pixels; it grows with the extra's scale. */
export function extraSize(x: CardExtra): { w: number; h: number } {
    if (x.kind !== 'image') return { w: 300 * x.scale, h: 80 * x.scale };
    const w = 150 * x.scale;
    return { w, h: w / (x.aspect && x.aspect > 0 ? x.aspect : 1) };
}

function Extra({ x, family, t: at, duration, kit }: { x: CardExtra; family: Props['family']; t: number | undefined; duration: number; kit: Kit | null }) {
    const text = x.text ?? '';
    const { style, chars } = styleOf(x.anim, at, duration, text.length);
    const { w, h } = extraSize(x);
    return (
        <View pointerEvents="none" style={[{ position: 'absolute', left: x.x * CANVAS_W - w / 2, top: x.y * CANVAS_H - h / 2, width: w, height: h, alignItems: 'center', justifyContent: 'center' }, style]}>
            {x.kind === 'image' && (x.uri || pieceOf(x, kit))
                ? <Image source={pieceOf(x, kit) ?? { uri: x.uri! }} style={{ width: w, height: h }} contentFit="contain" transition={0} />
                : <Text style={[s.extra, family, { fontSize: 26 * x.scale, color: x.color ?? '#FFFFFF' }]} numberOfLines={2} adjustsFontSizeToFit>{cut(text, chars).toUpperCase()}</Text>}
        </View>
    );
}

// ── Pieces ────────────────────────────────────────────────────────────

function Handle({ c, family, size, color, style }: { c: CreatorProfile; family: Props['family']; size: number; color: string; style?: StyleProp<TextStyle> }) {
    const text = `@${c.handle}`;
    const a = useEl('handle', text.length);
    return <Text {...a.pick} style={[s.handle, family, { fontSize: size, color }, style, a.style as TextStyle]} numberOfLines={1} adjustsFontSizeToFit>{cut(text, a.chars)}</Text>;
}

function Cta({ c, family, bg, color, style }: { c: CreatorProfile; family: Props['family']; bg: string; color?: string; style?: StyleProp<TextStyle> }) {
    const text = c.cta.toUpperCase();
    const a = useEl('cta', text.length);
    return c.cta ? <Text {...a.pick} style={[s.cta, family, { backgroundColor: bg, color: color ?? onColor(bg) }, style, a.style as TextStyle]} numberOfLines={2}>{cut(text, a.chars)}</Text> : null;
}

function Line({ c, family, color, style }: { c: CreatorProfile; family: Props['family']; color: string; style?: StyleProp<TextStyle> }) {
    const text = c.platforms.toUpperCase();
    const a = useEl('line', text.length);
    return c.platforms ? <Text {...a.pick} style={[s.line, family, { color }, style, a.style as TextStyle]} numberOfLines={2}>{cut(text, a.chars)}</Text> : null;
}

/** The avatar as the design animates it. */
function Face(props: React.ComponentProps<typeof Avatar>) {
    const a = useEl('avatar');
    const { onPress, ...measure } = a.pick;
    return <Pressable {...measure} onPress={onPress} disabled={!onPress} style={a.style}><Avatar {...props} /></Pressable>;
}

const Shade = ({ alpha }: { alpha: number }) => <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(8,9,16,${alpha})` }]} />;

// ── Templates ─────────────────────────────────────────────────────────

/** The last frame, blurred and dimmed; the avatar in the story ring, the handle, the button. */
function Spotlight(p: Props) {
    return (
        <>
            <Shade alpha={p.dim} />
            <Centred p={p} handleColor="#FFFFFF" />
        </>
    );
}

/** The same on black, as creators cut it by hand. */
function Black(p: Props) {
    return (
        <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: p.art ? p.dim : 1 }]} />
            <Centred p={p} handleColor="#FFFFFF" />
        </>
    );
}

/** The whole frame in the primary colour; the button in the secondary. */
function Brand(p: Props) {
    const on = onColor(p.primary);
    return (
        <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: p.primary, opacity: p.art ? p.dim : 1 }]} />
            <Centred p={p} handleColor={on} ring={on} ctaBg={p.secondary} lineColor={withAlpha(on, 0.85)} />
        </>
    );
}

/** Primary into secondary, corner to corner; a white button. */
function Gradient(p: Props) {
    return (
        <>
            <LinearGradient colors={[p.primary, p.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { opacity: p.art ? p.dim : 1 }]} />
            <Centred p={p} handleColor="#FFFFFF" ring="#FFFFFF" ctaBg="#FFFFFF" lineColor="#FFFFFF" shadow />
        </>
    );
}

/** The column the centred templates share. */
function Centred({ p, handleColor, ring, ctaBg, lineColor, shadow = false }: {
    p: Props; handleColor: string; ring?: string; ctaBg?: string; lineColor?: string; shadow?: boolean;
}) {
    return (
        <View style={s.centre}>
            <Face uri={p.c.avatar} handle={p.c.handle} size={124} ring={ring} />
            <Handle c={p.c} family={p.family} size={32} color={handleColor} style={[{ marginTop: 6 }, shadow && s.shadow]} />
            <Cta c={p.c} family={p.family} bg={ctaBg ?? p.primary} />
            <Line c={p.c} family={p.family} color={lineColor ?? p.secondary} style={shadow ? s.shadow : null} />
        </View>
    );
}

/** A white profile card over the blurred frame, the button full width like a follow button. */
function Card(p: Props) {
    return (
        <>
            <Shade alpha={p.dim} />
            <View style={s.card}>
                <View style={s.cardAvatar}><Face uri={p.c.avatar} handle={p.c.handle} size={116} /></View>
                <Handle c={p.c} family={p.family} size={27} color="#11142A" />
                <Line c={p.c} family={p.family} color="#6B7088" style={{ fontSize: 12, marginTop: 0 }} />
                {p.c.cta ? <Cta c={p.c} family={p.family} bg={p.primary} style={s.cardButton} /> : null}
            </View>
        </>
    );
}

/** The frame stays sharp; a bar low on it with the avatar, the handle and the button. */
function Lower(p: Props) {
    return (
        <View style={s.lower}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Face uri={p.c.avatar} handle={p.c.handle} size={58} />
                <View style={{ flex: 1, gap: 2 }}>
                    <Handle c={p.c} family={p.family} size={23} color="#FFFFFF" style={{ textAlign: 'left' }} />
                    <Line c={p.c} family={p.family} color={p.secondary} style={{ fontSize: 11, textAlign: 'left', marginTop: 0 }} />
                </View>
            </View>
            <Cta c={p.c} family={p.family} bg={p.primary} style={{ alignSelf: 'stretch', borderRadius: 10 }} />
        </View>
    );
}

/** Type first: the handle huge, a rule in the primary colour, the call to action, the avatar small. */
function Poster(p: Props) {
    const handle = `@${p.c.handle.toUpperCase()}`;
    const h = useEl('handle', handle.length);
    const cta = p.c.cta.toUpperCase();
    const b = useEl('cta', cta.length);
    return (
        <>
            <Shade alpha={p.dim} />
            <View style={s.poster}>
                <Line c={p.c} family={p.family} color={p.secondary} style={{ fontSize: 13, textAlign: 'left', marginTop: 0 }} />
                <Text {...h.pick} style={[s.posterHandle, p.family, h.style as TextStyle]} numberOfLines={2} adjustsFontSizeToFit>{cut(handle, h.chars)}</Text>
                <View style={[s.rule, { backgroundColor: p.primary }]} />
                {p.c.cta ? <Text {...b.pick} style={[s.posterCta, p.family, b.style as TextStyle]} numberOfLines={3}>{cut(cta, b.chars)}</Text> : null}
                <View style={{ marginTop: 18 }}><Face uri={p.c.avatar} handle={p.c.handle} size={64} /></View>
            </View>
        </>
    );
}

/** The frame on top, sharp; the bottom half in the primary colour with the avatar on the seam. */
function Split(p: Props) {
    const on = onColor(p.primary);
    return (
        <>
            <View style={[s.splitPanel, { backgroundColor: p.primary }]} />
            <View style={s.split}>
                <Face uri={p.c.avatar} handle={p.c.handle} size={116} ring={on} />
                <Handle c={p.c} family={p.family} size={30} color={on} style={{ marginTop: 6 }} />
                <Cta c={p.c} family={p.family} bg={p.secondary} />
                <Line c={p.c} family={p.family} color={withAlpha(on, 0.85)} />
            </View>
        </>
    );
}

/** Near black, the handle glowing in the primary colour, an outlined button in the secondary. */
function Neon(p: Props) {
    const cta = p.c.cta.toUpperCase();
    const b = useEl('cta', cta.length);
    return (
        <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: '#05060A', opacity: p.art ? p.dim : 1 }]} />
            <View style={s.centre}>
                <Face uri={p.c.avatar} handle={p.c.handle} size={124} ring={p.primary} />
                <Handle c={p.c} family={p.family} size={36} color={p.primary} style={[{ marginTop: 6 }, glow(p.primary)]} />
                {p.c.cta ? (
                    <Text {...b.pick} style={[s.cta, p.family, s.outline, { borderColor: p.secondary, color: p.secondary }, glow(p.secondary), b.style as TextStyle]} numberOfLines={2}>
                        {cut(cta, b.chars)}
                    </Text>
                ) : null}
                <Line c={p.c} family={p.family} color="rgba(255,255,255,0.75)" />
            </View>
        </>
    );
}

const glow = (color: string): TextStyle => ({ textShadowColor: color, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14 });

const BODIES: Record<OutroTemplate, (p: Props) => React.ReactElement> = {
    spotlight: Spotlight, black: Black, brand: Brand, gradient: Gradient, card: Card, lower: Lower, poster: Poster, split: Split, neon: Neon,
};

const SPLIT = 0.5 * CANVAS_H;

const s = StyleSheet.create({
    canvas: { width: CANVAS_W, height: CANVAS_H, backgroundColor: 'transparent', overflow: 'hidden' },
    centre: { alignItems: 'center', paddingTop: 0.27 * CANVAS_H, paddingHorizontal: 30, gap: 14 },
    handle: { fontFamily: font.display, letterSpacing: -0.6, textAlign: 'center' },
    cta: { fontFamily: font.display, fontSize: 17, letterSpacing: 0.3, textAlign: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, overflow: 'hidden' },
    line: { fontFamily: font.display, fontSize: 14, letterSpacing: 0.4, textAlign: 'center', marginTop: 4 },
    shadow: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
    outline: { backgroundColor: 'transparent', borderWidth: 2 },
    extra: { fontFamily: font.display, textAlign: 'center', letterSpacing: 0.2, textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
    card: {
        position: 'absolute', left: 30, right: 30, top: 0.33 * CANVAS_H, alignItems: 'center', gap: 8,
        paddingTop: 66, paddingBottom: 22, paddingHorizontal: 22, borderRadius: 26, backgroundColor: '#FFFFFF',
    },
    cardAvatar: { position: 'absolute', top: -58 },
    cardButton: { alignSelf: 'stretch', marginTop: 10, borderRadius: 14, paddingVertical: 11 },
    lower: {
        position: 'absolute', left: 18, right: 18, top: 0.555 * CANVAS_H, gap: 12,
        padding: 14, borderRadius: 20, backgroundColor: 'rgba(10,10,12,0.82)',
    },
    poster: { position: 'absolute', left: 28, right: 46, top: 0.2 * CANVAS_H, gap: 10 },
    posterHandle: { fontFamily: font.display, fontSize: 48, lineHeight: 52, letterSpacing: -1.5, color: '#FFFFFF' },
    rule: { width: 64, height: 6, borderRadius: 3, marginVertical: 4 },
    posterCta: { fontFamily: font.display, fontSize: 25, lineHeight: 29, letterSpacing: -0.2, color: '#FFFFFF' },
    splitPanel: { position: 'absolute', left: 0, right: 0, top: SPLIT, bottom: 0 },
    split: { position: 'absolute', left: 30, right: 30, top: SPLIT - 58, alignItems: 'center', gap: 12 },
});
