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

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { font } from '@/constants/design';
import { DarkTheme } from '@/hooks/use-theme';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { Avatar, CANVAS_H, CANVAS_W } from '@/components/hand/reel-overlay';
import { brandOf, type CreatorProfile, type OutroTemplate } from '@/lib/hand/creator';
import { DEFAULT_STYLE, onColor, withAlpha, type ReelStyle } from '@/lib/hand/style';
import { t } from '@/lib/i18n';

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
}

/** How much of a filled template's own background stays over a drawn one. */
const OVER_ART = 0.55;

export function EndCard({ creator, reelStyle = DEFAULT_STYLE, style }: { creator: CreatorProfile; reelStyle?: ReelStyle; style?: StyleProp<ViewStyle> }) {
    const { primary, secondary } = brandOf(creator, reelStyle);
    const props: Props = { c: creator, primary, secondary, family: TEXT_FAMILY[reelStyle.hook.font], art: !!creator.art };
    const Body = BODIES[endCardOf(creator.outro).id];
    return (
        <DarkTheme>
            <View style={[s.canvas, style]} pointerEvents="none" collapsable={false}>
                {creator.art ? <Image source={{ uri: creator.art }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} /> : null}
                <Body {...props} />
            </View>
        </DarkTheme>
    );
}

// ── Pieces ────────────────────────────────────────────────────────────

const Handle = ({ c, family, size, color, style }: { c: CreatorProfile; family: Props['family']; size: number; color: string; style?: StyleProp<TextStyle> }) => (
    <Text style={[s.handle, family, { fontSize: size, color }, style]} numberOfLines={1} adjustsFontSizeToFit>@{c.handle}</Text>
);

const Cta = ({ c, family, bg, color, style }: { c: CreatorProfile; family: Props['family']; bg: string; color?: string; style?: StyleProp<TextStyle> }) => (c.cta ? (
    <Text style={[s.cta, family, { backgroundColor: bg, color: color ?? onColor(bg) }, style]} numberOfLines={2}>{c.cta.toUpperCase()}</Text>
) : null);

const Line = ({ c, family, color, style }: { c: CreatorProfile; family: Props['family']; color: string; style?: StyleProp<TextStyle> }) => (c.platforms ? (
    <Text style={[s.line, family, { color }, style]} numberOfLines={2}>{c.platforms.toUpperCase()}</Text>
) : null);

const Shade = ({ alpha }: { alpha: number }) => <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(8,9,16,${alpha})` }]} />;

// ── Templates ─────────────────────────────────────────────────────────

/** The last frame, blurred and dimmed; the avatar in the story ring, the handle, the button. */
function Spotlight(p: Props) {
    return (
        <>
            <Shade alpha={0.5} />
            <Centred p={p} handleColor="#FFFFFF" />
        </>
    );
}

/** The same on black, as creators cut it by hand. */
function Black(p: Props) {
    return (
        <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: p.art ? OVER_ART : 1 }]} />
            <Centred p={p} handleColor="#FFFFFF" />
        </>
    );
}

/** The whole frame in the primary colour; the button in the secondary. */
function Brand(p: Props) {
    const on = onColor(p.primary);
    return (
        <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: p.primary, opacity: p.art ? OVER_ART : 1 }]} />
            <Centred p={p} handleColor={on} ring={on} ctaBg={p.secondary} lineColor={withAlpha(on, 0.85)} />
        </>
    );
}

/** Primary into secondary, corner to corner; a white button. */
function Gradient(p: Props) {
    return (
        <>
            <LinearGradient colors={[p.primary, p.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { opacity: p.art ? OVER_ART : 1 }]} />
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
            <Avatar uri={p.c.avatar} handle={p.c.handle} size={124} ring={ring} />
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
            <Shade alpha={0.35} />
            <View style={s.card}>
                <View style={s.cardAvatar}><Avatar uri={p.c.avatar} handle={p.c.handle} size={116} /></View>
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
                <Avatar uri={p.c.avatar} handle={p.c.handle} size={58} />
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
    return (
        <>
            <Shade alpha={0.62} />
            <View style={s.poster}>
                <Line c={p.c} family={p.family} color={p.secondary} style={{ fontSize: 13, textAlign: 'left', marginTop: 0 }} />
                <Text style={[s.posterHandle, p.family]} numberOfLines={2} adjustsFontSizeToFit>@{p.c.handle.toUpperCase()}</Text>
                <View style={[s.rule, { backgroundColor: p.primary }]} />
                {p.c.cta ? <Text style={[s.posterCta, p.family]} numberOfLines={3}>{p.c.cta.toUpperCase()}</Text> : null}
                <View style={{ marginTop: 18 }}><Avatar uri={p.c.avatar} handle={p.c.handle} size={64} /></View>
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
                <Avatar uri={p.c.avatar} handle={p.c.handle} size={116} ring={on} />
                <Handle c={p.c} family={p.family} size={30} color={on} style={{ marginTop: 6 }} />
                <Cta c={p.c} family={p.family} bg={p.secondary} />
                <Line c={p.c} family={p.family} color={withAlpha(on, 0.85)} />
            </View>
        </>
    );
}

/** Near black, the handle glowing in the primary colour, an outlined button in the secondary. */
function Neon(p: Props) {
    return (
        <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: '#05060A', opacity: p.art ? OVER_ART : 1 }]} />
            <View style={s.centre}>
                <Avatar uri={p.c.avatar} handle={p.c.handle} size={124} ring={p.primary} />
                <Handle c={p.c} family={p.family} size={36} color={p.primary} style={[{ marginTop: 6 }, glow(p.primary)]} />
                {p.c.cta ? (
                    <Text style={[s.cta, p.family, s.outline, { borderColor: p.secondary, color: p.secondary }, glow(p.secondary)]} numberOfLines={2}>
                        {p.c.cta.toUpperCase()}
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
