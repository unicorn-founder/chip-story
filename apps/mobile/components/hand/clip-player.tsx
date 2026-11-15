// components/hand/clip-player.tsx
//
// The clip on "Check the read" (app/hand/review.tsx; Figma "v3 · Hand — check
// the read", 325:3048), with controls of our own instead of the system
// player's. ClipPlayer: the clip fills its card, the frame it's on in a pill at
// the top, and over a fade at the bottom play or pause, one sampled frame back
// or forward (the frames the read looked at) and the time. Nothing sits on the
// middle of the picture: paused, it's a frame to read cards off. FrameScrubber:
// the frames themselves are the track, with a dot over each moment the read
// found (green checked, amber not yet) and the playhead on the frame shown;
// what's still to play is veiled. Dragging or tapping it seeks; any seek leaves
// the clip paused. The player is the screen's (expo-video), so the screen can
// jump the clip too: useClipClock keeps the time both show.

import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { VideoView, type VideoPlayer } from 'expo-video';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { clock } from '@/lib/hand/timeline';
import { frameUri } from '@/lib/hand/video';
import { t as tr } from '@/lib/i18n';

const copy = tr.hand.review;
const INK = '#F3F3FA';
const NIGHT = '#0C0C16';
const TRACK_H = 42;
const DOTS_H = 12;

export interface ClipClock {
    time: number;
    playing: boolean;
    /** Jumps to `t` and holds there. */
    seek: (t: number) => void;
    toggle: () => void;
}

/** The clip's time and play state, kept current while it plays and set at once by a seek. */
export function useClipClock(player: VideoPlayer, duration: number): ClipClock {
    const [time, setTime] = useState(0);
    const [playing, setPlaying] = useState(false);
    useEffect(() => {
        player.timeUpdateEventInterval = 0.1;
        const subs = [
            player.addListener('timeUpdate', (e) => setTime(e.currentTime)),
            player.addListener('playingChange', (e) => setPlaying(e.isPlaying)),
        ];
        return () => subs.forEach((s) => s.remove());
    }, [player]);
    const seek = (t: number) => {
        const at = Math.max(0, Math.min(duration, t));
        player.pause();
        player.currentTime = at;
        setTime(at);
    };
    const toggle = () => {
        if (player.playing) { player.pause(); return; }
        // From the end, play again from the start.
        if (time >= duration - 0.1) { player.currentTime = 0; setTime(0); }
        player.play();
    };
    return { time, playing, seek, toggle };
}

/** The play glyph, filled (the icon set's is a stroke). */
function PlayGlyph({ size, color }: { size: number; color: string }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" style={{ marginLeft: size * 0.12 }}>
            <Path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" fill={color} />
        </Svg>
    );
}

export function ClipPlayer({ player, clock: c, duration, fps, height }: {
    player: VideoPlayer;
    clock: ClipClock;
    duration: number;
    /** The rate the read sampled at: one step is one of its frames. */
    fps: number;
    height: number;
}) {
    const rate = fps || 6;
    const step = 1 / rate;
    return (
        <View style={[s.card, { height }]}>
            <Pressable onPress={c.toggle} accessibilityRole="button" accessibilityLabel={c.playing ? copy.pause : copy.play} style={StyleSheet.absoluteFill}>
                <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} pointerEvents="none" />
            </Pressable>
            <View style={s.framePill} pointerEvents="none">
                <Text style={s.framePillText}>{copy.frame(Math.round(c.time * rate))}</Text>
            </View>
            <LinearGradient colors={['rgba(12,12,22,0)', 'rgba(12,12,22,0.82)']} style={s.fade} pointerEvents="none" />
            <View style={s.controls} pointerEvents="box-none">
                <View style={s.buttons}>
                    <Pressable onPress={c.toggle} hitSlop={6} accessibilityRole="button" accessibilityLabel={c.playing ? copy.pause : copy.play} style={({ pressed }) => [s.play, pressed && { opacity: 0.85 }]}>
                        {c.playing ? <Icon name="pause" size={16} color={NIGHT} /> : <PlayGlyph size={16} color={NIGHT} />}
                    </Pressable>
                    <Pressable onPress={() => c.seek(c.time - step)} hitSlop={6} accessibilityRole="button" accessibilityLabel={copy.frameBack} style={({ pressed }) => [s.step, pressed && { opacity: 0.7 }]}>
                        <Icon name="chevron-left" size={18} color="#FFFFFF" />
                    </Pressable>
                    <Pressable onPress={() => c.seek(c.time + step)} hitSlop={6} accessibilityRole="button" accessibilityLabel={copy.frameForward} style={({ pressed }) => [s.step, pressed && { opacity: 0.7 }]}>
                        <Icon name="chevron-right" size={18} color="#FFFFFF" />
                    </Pressable>
                </View>
                <Text style={s.time}>
                    {clock(c.time)}<Text style={{ color: 'rgba(243,243,250,0.55)' }}>{` / ${clock(duration)}`}</Text>
                </Text>
            </View>
        </View>
    );
}

export function FrameScrubber({ time, duration, dir, count, marks, onSeek }: {
    time: number;
    duration: number;
    /** The read's sampled frames: the track shows ten of them, spread over the clip. */
    dir: string;
    count: number;
    marks: { t: number; checked: boolean }[];
    onSeek: (t: number) => void;
}) {
    const { c } = useTheme();
    const [width, setWidth] = useState(0);
    const widthRef = useRef(0);
    const seekRef = useRef(onSeek);
    seekRef.current = onSeek;
    const seekTo = (x: number) => {
        const w = widthRef.current;
        if (w > 0 && duration > 0) seekRef.current((Math.max(0, Math.min(w, x)) / w) * duration);
    };
    const pan = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => seekTo(e.nativeEvent.locationX),
        onPanResponderMove: (e) => seekTo(e.nativeEvent.locationX),
    })).current;
    const x = (t: number) => (duration > 0 ? Math.max(0, Math.min(1, t / duration)) * width : 0);
    const shown = Array.from({ length: 10 }, (_, i) => Math.round((i * Math.max(0, count - 1)) / 9));
    const head = x(time);
    return (
        <View
            style={{ height: DOTS_H + TRACK_H }}
            onLayout={(e) => { widthRef.current = e.nativeEvent.layout.width; setWidth(e.nativeEvent.layout.width); }}
            accessibilityRole="adjustable"
            accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(time), text: clock(time) }}
            {...pan.panHandlers}
        >
            <View pointerEvents="none" style={[s.track, { top: DOTS_H }]}>
                {shown.map((f, i) => <Image key={i} source={{ uri: frameUri(dir, f) }} contentFit="cover" style={{ flex: 1, height: TRACK_H }} />)}
                <View style={[s.veil, { left: head, backgroundColor: c.canvas }]} />
            </View>
            {marks.map((m, i) => (
                <View
                    key={i}
                    pointerEvents="none"
                    style={[s.dot, { left: Math.max(0, Math.min(width - 12, x(m.t) - 6)), backgroundColor: m.checked ? c.positive : c.amber, borderColor: c.canvas }]}
                />
            ))}
            <View pointerEvents="none" style={[s.head, { left: head - 2, borderColor: c.accent }]} />
        </View>
    );
}

const s = StyleSheet.create({
    card: { borderRadius: radius.lg + 2, overflow: 'hidden', backgroundColor: NIGHT },
    framePill: { position: 'absolute', left: 12, top: 12, paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.full, backgroundColor: 'rgba(12,12,22,0.6)' },
    framePillText: { fontFamily: font.monoMedium, fontSize: 11, letterSpacing: 0.4, color: INK, textTransform: 'uppercase' },
    fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 120 },
    controls: { position: 'absolute', left: 14, right: 14, bottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    buttons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    play: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    step: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
    time: { fontFamily: font.monoMedium, fontSize: 13, color: INK },
    track: { position: 'absolute', left: 0, right: 0, height: TRACK_H, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', backgroundColor: '#24244A' },
    veil: { position: 'absolute', top: 0, bottom: 0, right: 0, opacity: 0.45 },
    dot: { position: 'absolute', top: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
    head: { position: 'absolute', top: DOTS_H - 4, width: 4, height: TRACK_H + 8, borderRadius: 2, borderWidth: 1.5, backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
});
