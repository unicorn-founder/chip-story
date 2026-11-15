// components/hand/clip-player.tsx
//
// The clip on "Check the read" (app/hand/review.tsx), with controls of our own
// instead of the system player's: tap the picture or the button to play or pause, step one
// sampled frame back or forward (the frames the read looked at), and a
// scrubber with a mark at each moment the read found, amber where it was
// unsure. Dragging or tapping the scrubber seeks; any seek leaves the clip
// paused, so the frame stays put to be looked at. The player itself is the
// screen's (expo-video), so the screen can jump the clip too: useClipClock
// keeps the time both show.

import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { VideoView, type VideoPlayer } from 'expo-video';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { clock } from '@/lib/hand/timeline';
import { t as tr } from '@/lib/i18n';

const copy = tr.hand.review;
const INK = '#F3F3FA';
const DIM = 'rgba(243,243,250,0.6)';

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

export function ClipPlayer({ player, clock: c, duration, fps, marks, height }: {
    player: VideoPlayer;
    clock: ClipClock;
    duration: number;
    /** The rate the read sampled at: one step is one of its frames. */
    fps: number;
    marks: { t: number; unsure: boolean }[];
    height: number;
}) {
    const { c: color } = useTheme();
    const step = 1 / (fps || 6);
    return (
        <View style={s.card}>
            <Pressable onPress={c.toggle} accessibilityRole="button" accessibilityLabel={c.playing ? copy.pause : copy.play} style={{ height }}>
                {/* No play button over the picture: paused, it's a frame to read cards off. */}
                <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsVideoFrameAnalysis={false} pointerEvents="none" />
            </Pressable>
            <View style={s.bar}>
                <Scrubber time={c.time} duration={duration} marks={marks} accent={color.accent} amber={color.amber} onSeek={c.seek} />
                <View style={s.row}>
                    <View style={s.buttons}>
                        <Pressable onPress={() => c.seek(c.time - step)} hitSlop={8} accessibilityRole="button" accessibilityLabel={copy.frameBack} style={s.small}>
                            <Icon name="chevron-left" size={20} color={INK} />
                        </Pressable>
                        <Pressable onPress={c.toggle} hitSlop={8} accessibilityRole="button" accessibilityLabel={c.playing ? copy.pause : copy.play} style={s.small}>
                            <Icon name={c.playing ? 'pause' : 'play'} size={18} color={INK} />
                        </Pressable>
                        <Pressable onPress={() => c.seek(c.time + step)} hitSlop={8} accessibilityRole="button" accessibilityLabel={copy.frameForward} style={s.small}>
                            <Icon name="chevron-right" size={20} color={INK} />
                        </Pressable>
                    </View>
                    <Text style={s.time}>
                        {clock(c.time)}<Text style={{ color: DIM }}>{` / ${clock(duration)}`}</Text>
                    </Text>
                </View>
            </View>
        </View>
    );
}

const TRACK_H = 4;
const HIT_H = 28;

function Scrubber({ time, duration, marks, accent, amber, onSeek }: {
    time: number; duration: number; marks: { t: number; unsure: boolean }[]; accent: string; amber: string; onSeek: (t: number) => void;
}) {
    const width = useRef(0);
    const seekTo = (x: number) => { if (width.current > 0 && duration > 0) onSeek((Math.max(0, Math.min(width.current, x)) / width.current) * duration); };
    const seekRef = useRef(seekTo);
    seekRef.current = seekTo;
    const pan = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => seekRef.current(e.nativeEvent.locationX),
        onPanResponderMove: (e) => seekRef.current(e.nativeEvent.locationX),
    })).current;
    const at = (t: number) => `${duration > 0 ? Math.max(0, Math.min(1, t / duration)) * 100 : 0}%` as const;
    return (
        <View
            style={{ height: HIT_H, justifyContent: 'center' }}
            onLayout={(e) => { width.current = e.nativeEvent.layout.width; }}
            accessibilityRole="adjustable"
            accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(time), text: clock(time) }}
            {...pan.panHandlers}
        >
            <View pointerEvents="none" style={s.track}>
                <View style={[s.fill, { width: at(time), backgroundColor: accent }]} />
            </View>
            {marks.map((m, i) => (
                <View key={i} pointerEvents="none" style={[s.mark, { left: at(m.t), backgroundColor: m.unsure ? amber : INK }]} />
            ))}
            <View pointerEvents="none" style={[s.thumb, { left: at(time) }]} />
        </View>
    );
}

const s = StyleSheet.create({
    card: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#0C0C16' },
    bar: { paddingHorizontal: 14, paddingBottom: 10, paddingTop: 2, backgroundColor: '#161625' },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    buttons: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    small: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
    time: { fontFamily: font.monoMedium, fontSize: 13, color: INK },
    track: { height: TRACK_H, borderRadius: TRACK_H / 2, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' },
    fill: { height: TRACK_H },
    mark: { position: 'absolute', top: HIT_H / 2 - 4, width: 8, height: 8, marginLeft: -4, borderRadius: 4, borderWidth: 1.5, borderColor: '#161625' },
    thumb: { position: 'absolute', top: HIT_H / 2 - 8, width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: '#FFFFFF' },
});
