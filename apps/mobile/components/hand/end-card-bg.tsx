// components/hand/end-card-bg.tsx
//
// The end card's background brought to life (lib/hand/end-card-design CardBg):
// the art under a slow camera move, or the clip an image-to-video model made of
// it, and effects over it — embers, sparkles, snow, smoke, rain, a glow. Every
// movement is worked out from the moment drawn, `t`, so the preview, the
// export's captured frames and a scrub all show the same thing. The clip is
// held to the same moment: it plays only while the card does and follows a
// scrub frame by frame (the export lays the file itself under the card).

import React, { useEffect } from 'react';
import { useEvent } from 'expo';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView, useVideoPlayer } from 'expo-video';
import { CANVAS_H, CANVAS_W } from '@/components/hand/reel-overlay';
import { bgMotion, type BgFx, type CardBg } from '@/lib/hand/end-card-design';
import type { PieceSource } from '@/lib/hand/kits';

/** The art, moving as the design says; the clip in its place when there is one and `clip` allows it. */
export function Backdrop({ source, bg, t, duration, clip, playing }: {
    source: PieceSource | null; bg: CardBg; t: number; duration: number;
    /** Whether the card is playing: the clip runs only then, and otherwise shows moment `t`. */
    playing: boolean;
    /** False where the export lays the clip in itself: then nothing is drawn here. */
    clip: boolean;
}) {
    if (bg.video) return clip ? <Clip uri={bg.video.uri} t={t} playing={playing} /> : null;
    if (!source) return null;
    const m = bgMotion(bg, t, duration);
    return (
        <View style={StyleSheet.absoluteFill}>
            <Image source={source} contentFit="cover" transition={0}
                style={[StyleSheet.absoluteFill, { transform: [{ translateX: m.x }, { translateY: m.y }, { scale: m.scale }] }]} />
        </View>
    );
}

/** The animated background, silent, at the card's moment: looped under a card longer than it. */
function Clip({ uri, t, playing }: { uri: string; t: number; playing: boolean }) {
    const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; });
    const { status } = useEvent(player, 'statusChange', { status: player.status });
    useEffect(() => { if (playing) player.play(); else player.pause(); }, [playing, player]);
    useEffect(() => {
        if (status !== 'readyToPlay') return;
        const d = player.duration;
        const want = d > 0 ? t % d : t;
        const drift = Math.abs(player.currentTime - want);
        // Paused, every scrub step seeks; playing, only a real drift does (not the loop's wrap).
        if (playing ? drift > 0.25 && drift < d - 0.25 : drift > 1 / 48) player.currentTime = want;
    }, [t, playing, status, player]);
    return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} pointerEvents="none" />;
}

/** A fixed pseudo-random number in [0, 1) for particle `i` and a salt: the same every frame. */
const rand = (i: number, salt: number) => {
    const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
    return x - Math.floor(x);
};

const wrap = (v: number) => v - Math.floor(v);

interface Look { count: number; draw: (i: number, t: number) => React.ReactElement | null }

const LOOKS: Record<Exclude<BgFx, 'glow'>, Look> = {
    // Rising and swaying, flickering orange to gold.
    embers: {
        count: 34,
        draw: (i, t) => {
            const speed = 0.06 + rand(i, 1) * 0.1;
            const y = 1 - wrap(rand(i, 2) + t * speed);
            const x = rand(i, 3) + Math.sin(t * (0.8 + rand(i, 4)) + i) * 0.03;
            const size = 3 + rand(i, 5) * 6;
            const flicker = 0.55 + 0.45 * Math.sin(t * (6 + rand(i, 6) * 6) + i);
            const colour = rand(i, 7) > 0.5 ? '#FFB13B' : '#FF6A1A';
            return <View key={i} style={[s.dot, { left: x * CANVAS_W, top: y * CANVAS_H, width: size, height: size, borderRadius: size, backgroundColor: colour, opacity: flicker * (y < 0.15 ? y / 0.15 : 1), shadowColor: colour, shadowOpacity: 0.9, shadowRadius: size * 1.5 }]} />;
        },
    },
    // Still points that twinkle in and out.
    sparkles: {
        count: 26,
        draw: (i, t) => {
            const tw = Math.max(0, Math.sin(t * (2 + rand(i, 1) * 3) + rand(i, 2) * 6.3));
            const size = 4 + rand(i, 3) * 8;
            return (
                <View key={i} style={[s.star, { left: rand(i, 4) * CANVAS_W, top: rand(i, 5) * CANVAS_H, width: size, height: size, opacity: tw, transform: [{ rotate: '45deg' }, { scale: 0.6 + tw * 0.6 }] }]} />
            );
        },
    },
    // Falling slowly, drifting side to side.
    snow: {
        count: 46,
        draw: (i, t) => {
            const y = wrap(rand(i, 1) + t * (0.05 + rand(i, 2) * 0.07));
            const x = rand(i, 3) + Math.sin(t * (0.6 + rand(i, 4)) + i) * 0.025;
            const size = 3 + rand(i, 5) * 5;
            return <View key={i} style={[s.dot, { left: x * CANVAS_W, top: y * CANVAS_H, width: size, height: size, borderRadius: size, backgroundColor: '#FFFFFF', opacity: 0.55 + rand(i, 6) * 0.4 }]} />;
        },
    },
    // Big soft puffs rising and fading.
    smoke: {
        count: 9,
        draw: (i, t) => {
            const life = wrap(rand(i, 1) + t * 0.05);
            const size = 160 + rand(i, 2) * 160 + life * 120;
            const x = rand(i, 3) * CANVAS_W + Math.sin(t * 0.4 + i) * 20;
            const y = CANVAS_H * (1.05 - life * 0.9);
            return <View key={i} style={[s.dot, { left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: size, backgroundColor: '#C9CCD6', opacity: 0.1 * Math.sin(life * Math.PI) }]} />;
        },
    },
    // Thin streaks falling fast, a little slanted.
    rain: {
        count: 40,
        draw: (i, t) => {
            const y = wrap(rand(i, 1) + t * (0.9 + rand(i, 2) * 0.5));
            const len = 26 + rand(i, 3) * 30;
            return <View key={i} style={[s.streak, { left: wrap(rand(i, 4) + y * 0.08) * CANVAS_W, top: y * CANVAS_H - len, height: len, opacity: 0.25 + rand(i, 5) * 0.3 }]} />;
        },
    },
};

/** The effects over the art, at moment `t`. */
export function Ambient({ fx, strength, t, glow }: { fx: BgFx[]; strength: number; t: number; glow: string }) {
    if (!fx.length) return null;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {fx.includes('glow') ? (
                <LinearGradient colors={['transparent', glow]} start={{ x: 0.5, y: 0.35 }} end={{ x: 0.5, y: 1 }}
                    style={[StyleSheet.absoluteFill, { opacity: (0.25 + 0.35 * pulse) * (0.5 + strength / 2) }]} />
            ) : null}
            {fx.filter((f): f is Exclude<BgFx, 'glow'> => f !== 'glow').map((f) => {
                const look = LOOKS[f];
                const n = Math.max(4, Math.round(look.count * (0.35 + strength * 0.65)));
                return <React.Fragment key={f}>{Array.from({ length: n }, (_, i) => look.draw(i, t))}</React.Fragment>;
            })}
        </View>
    );
}

const s = StyleSheet.create({
    dot: { position: 'absolute' },
    star: { position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 2, shadowColor: '#FFFFFF', shadowOpacity: 0.9, shadowRadius: 6 },
    streak: { position: 'absolute', width: 2, borderRadius: 1, backgroundColor: '#DCE6FF' },
});
