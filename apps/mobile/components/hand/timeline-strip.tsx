// components/hand/timeline-strip.tsx
//
// "Streets & action · drag to nudge" (Figma 53:481 / 66:2946): a strip of
// frames from the clip with an accent line where each street turns face up, an
// amber dot per action, and the playhead. Drag near a line or dot to move it;
// drag anywhere else to scrub.

import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import type { FrameSet } from '@/lib/hand/store';
import { frameUri } from '@/lib/hand/video';

export interface TimelineMarker {
    id: string;
    t: number;
    kind: 'street' | 'action';
    label?: string;
    /** Fixed markers (PRE at 0) cannot be dragged. */
    fixed?: boolean;
}

const STRIP_H = 40;
const LABEL_H = 18;
const GRAB = 18;

export function TimelineStrip({ duration, t, frames, markers, onScrub, onMove, onDragging }: {
    duration: number;
    t: number;
    frames: FrameSet | null;
    markers: TimelineMarker[];
    onScrub: (t: number) => void;
    onMove: (id: string, t: number) => void;
    onDragging?: (dragging: boolean) => void;
}) {
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    const [width, setWidth] = useState(0);
    // The responder is created once; it reads the latest props through this ref.
    const latest = useRef({ width, duration, markers, onScrub, onMove, onDragging });
    useEffect(() => { latest.current = { width, duration, markers, onScrub, onMove, onDragging }; });
    const drag = useRef<{ id: string | null; x0: number }>({ id: null, x0: 0 });

    const responder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
            const { width: w, duration: d, markers: ms, onScrub: scrub, onDragging: dragging } = latest.current;
            const x = e.nativeEvent.locationX;
            let best: { id: string; dist: number } | null = null;
            for (const m of ms) {
                if (m.fixed) continue;
                const dist = Math.abs((m.t / d) * w - x);
                if (dist <= GRAB && (!best || dist < best.dist)) best = { id: m.id, dist };
            }
            drag.current = { id: best?.id ?? null, x0: x };
            dragging?.(true);
            if (!best) scrub(Math.max(0, Math.min(d, (x / w) * d)));
        },
        onPanResponderMove: (_, g) => {
            const { width: w, duration: d, onScrub: scrub, onMove: move } = latest.current;
            const x = Math.max(0, Math.min(w, drag.current.x0 + g.dx));
            const at = Math.round(((x / w) * d) * 100) / 100;
            if (drag.current.id) move(drag.current.id, at);
            else scrub(at);
        },
        onPanResponderRelease: () => { latest.current.onDragging?.(false); },
        onPanResponderTerminate: () => { latest.current.onDragging?.(false); },
    })).current;

    const thumbs = frames && width ? Math.max(4, Math.floor(width / 34)) : 0;
    const x = (time: number) => (duration > 0 ? (time / duration) * width : 0);

    return (
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...responder.panHandlers} style={{ height: LABEL_H + STRIP_H }}>
            <View pointerEvents="none" style={[s.strip, { top: LABEL_H }]}>
                {Array.from({ length: thumbs }, (_, i) => {
                    const at = ((i + 0.5) / thumbs) * duration;
                    const idx = Math.min(frames!.count - 1, Math.floor(at * frames!.fps));
                    return <Image key={i} source={{ uri: frameUri(frames!.dir, idx) }} style={{ flex: 1, height: STRIP_H }} contentFit="cover" transition={0} />;
                })}
                <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.25)' }]} />
            </View>
            {width > 0 && markers.map((m) => m.kind === 'street' ? (
                <View key={m.id} pointerEvents="none" style={[s.marker, { left: Math.min(width - 2, x(m.t)) }]}>
                    {m.label ? <Text style={[s.label, { color: c.accentInk }]} numberOfLines={1}>{m.label}</Text> : null}
                    <View style={[s.line, { backgroundColor: c.accent }]} />
                </View>
            ) : (
                <View key={m.id} pointerEvents="none" style={[s.dot, { left: x(m.t) - 5, backgroundColor: c.amber, borderColor: c.canvas }]} />
            ))}
            {width > 0 ? <View pointerEvents="none" style={[s.playhead, { left: Math.min(width - 2, x(t)), backgroundColor: c.text }]} /> : null}
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    strip: {
        position: 'absolute', left: 0, right: 0, height: STRIP_H, flexDirection: 'row',
        borderRadius: radius.xs, overflow: 'hidden', backgroundColor: c.raised,
    },
    marker: { position: 'absolute', top: 0, width: 60, height: LABEL_H + STRIP_H },
    label: { fontFamily: font.monoMedium, fontSize: 10, letterSpacing: 0.8, height: LABEL_H, lineHeight: LABEL_H - 4 },
    line: { width: 2, height: STRIP_H },
    dot: { position: 'absolute', top: LABEL_H + STRIP_H - 13, width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
    playhead: { position: 'absolute', top: LABEL_H - 4, width: 2, height: STRIP_H + 8, borderRadius: 1 },
});
