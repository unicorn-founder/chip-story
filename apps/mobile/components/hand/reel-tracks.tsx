// components/hand/reel-tracks.tsx
//
// The reel editor's layer tracks, under the frame strip as in CapCut: one row
// per layer, each bar placed where it shows in the clip — every text, runout
// overlay, photo and GIF, then the streets (PRE · FLOP · TURN · RIVER), the
// betting actions, the stamp, the original sound and any added sounds.
// Tapping a bar selects it; a selected bar with a span gets a handle at each
// end to trim it and moves when dragged. Edges snap to the playhead, the ends
// of the clip and the edges of other layers. The playhead runs through every
// row.

import React, { useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { font } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { t } from '@/lib/i18n';

export type SpanEdge = 'start' | 'end' | 'body';

export interface Track {
    /** A layer id, or 'streets' | 'action' | 'stamp' | 'sound'. */
    key: string;
    icon: IconName;
    color: string;
    /** One bar, or several segments (the streets) or points (the actions). */
    parts: { t0: number; t1?: number; label: string }[];
    /** Set when the bar can be trimmed and moved: its one span. */
    span?: { from: number; to: number };
    /** Platform UI would cover it (lib/hand/coverage): a warning dot on the bar. */
    warn?: boolean;
}

const ROW_H = 26;
const HANDLE_W = 14;
/** Pixels within which an edge snaps. */
const SNAP_PX = 8;
/** Same inset as the frame strip above, so bars line up with the clip. */
export const TRACK_INSET = 16;
/** The bars' accessibility labels (`t` is the playhead inside the components). */
const A11Y = t.hand.tracks;

export function ReelTracks({ tracks, duration, t, selected, onSelect, onSpan, onDragging, adders = [] }: {
    tracks: Track[]; duration: number; t: number; selected: string | null; onSelect: (key: string) => void;
    /** Rows above the tracks that say what else can go on the reel ("+ Add audio"), as in CapCut. */
    adders?: { key: string; label: string; icon: IconName; onPress: () => void }[];
    /** A span being trimmed or moved, live; the editor clamps it. */
    onSpan: (key: string, from: number, to: number, edge: SpanEdge) => void;
    /** A trim or move starting and ending: the editor makes it one undo step. */
    onDragging: (on: boolean) => void;
}) {
    const { c } = useTheme();
    const [width, setWidth] = useState(0);
    const x = (time: number) => (duration > 0 ? Math.max(0, Math.min(width, (time / duration) * width)) : 0);
    // Every other layer's edges, the playhead and the clip's ends: where a dragged edge snaps.
    const snapsFor = (key: string) => [0, duration, t, ...tracks.filter((tr) => tr.key !== key && tr.span).flatMap((tr) => [tr.span!.from, tr.span!.to])];

    return (
        <View style={{ paddingHorizontal: TRACK_INSET, gap: 5, paddingTop: 6 }}>
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 5 }}>
                {width > 0 ? adders.map((a) => (
                    <Pressable key={a.key} onPress={() => { void Haptics.selectionAsync(); a.onPress(); }} accessibilityRole="button" accessibilityLabel={a.label}
                        style={[s.adder, { borderColor: c.borderStrong, backgroundColor: c.raised }]}>
                        <Icon name="plus" size={12} color={c.textSecondary} />
                        <Text style={[s.adderText, { color: c.textSecondary }]} numberOfLines={1}>{a.label}</Text>
                    </Pressable>
                )) : null}
                {width > 0 ? tracks.map((tr) => {
                    const on = selected === tr.key;
                    if (on && tr.span) {
                        return (
                            <SpanBar key={tr.key} track={tr} width={width} duration={duration} snaps={snapsFor(tr.key)}
                                onSpan={(a, b, edge) => onSpan(tr.key, a, b, edge)} onDragging={onDragging} />
                        );
                    }
                    return (
                        <Pressable key={tr.key} onPress={() => onSelect(tr.key)} style={{ height: ROW_H }} accessibilityRole="button" accessibilityLabel={A11Y.select(tr.parts[0]?.label ?? tr.key)}>
                            {tr.parts.map((p, i) => {
                                if (p.t1 === undefined) {
                                    // A point in time (a bet, a call): a small pill.
                                    return (
                                        <View key={i} style={[s.point, { left: Math.min(width - 44, Math.max(0, x(p.t0) - 4)), backgroundColor: tr.color }, on && [s.on, { borderColor: c.text }]]}>
                                            <Text style={s.pointText} numberOfLines={1}>{p.label}</Text>
                                        </View>
                                    );
                                }
                                // A short single bar keeps room for its label and stays inside the track.
                                const minW = tr.parts.length > 1 ? 18 : 40;
                                const w = Math.max(minW, x(p.t1) - x(p.t0) - (tr.parts.length > 1 ? 2 : 0));
                                const left = Math.min(x(p.t0), width - w);
                                return (
                                    <View key={i} style={[s.bar, { left, width: w, backgroundColor: tr.color, opacity: on ? 1 : 0.82 }, on && [s.on, { borderColor: c.text }]]}>
                                        {i === 0 && tr.warn ? <View style={[s.warn, { backgroundColor: c.amber }]} /> : null}
                                        {i === 0 ? <Icon name={tr.icon} size={11} color="#FFFFFF" /> : null}
                                        <Text style={s.barText} numberOfLines={1}>{p.label}</Text>
                                    </View>
                                );
                            })}
                        </Pressable>
                    );
                }) : null}
                {width > 0 ? <View pointerEvents="none" style={[s.playhead, { left: x(t), backgroundColor: c.text }]} /> : null}
            </View>
        </View>
    );
}

/** The selected bar: drag a handle to trim that end, drag the bar to move it. */
function SpanBar({ track, width, duration, snaps, onSpan, onDragging }: {
    track: Track; width: number; duration: number; snaps: number[];
    onSpan: (from: number, to: number, edge: SpanEdge) => void;
    onDragging: (on: boolean) => void;
}) {
    const { c } = useTheme();
    const span = track.span!;
    const live = useRef({ span, width, duration, snaps, onSpan, onDragging });
    live.current = { span, width, duration, snaps, onSpan, onDragging };
    const g = useRef({ from: 0, to: 0, snapped: false });

    const responder = (edge: SpanEdge) => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // A second finger is a pinch: the timeline's zoom takes over. The request can come with no
        // touches at all (another responder asking), which a release build turned into a crash.
        onPanResponderTerminationRequest: (e) => (e.nativeEvent.touches?.length ?? 0) > 1,
        onPanResponderGrant: () => {
            g.current = { from: live.current.span.from, to: live.current.span.to, snapped: false };
            live.current.onDragging(true);
        },
        onPanResponderMove: (_, gs) => {
            const L = live.current;
            const perPx = L.duration / L.width;
            const dt = gs.dx * perPx;
            const tol = SNAP_PX * perPx;
            const near = (v: number) => L.snaps.find((p) => Math.abs(p - v) < tol);
            let { from, to } = g.current;
            let hit: number | undefined;
            if (edge === 'start') { from += dt; hit = near(from); if (hit !== undefined) from = hit; }
            else if (edge === 'end') { to += dt; hit = near(to); if (hit !== undefined) to = hit; }
            else {
                from += dt; to += dt;
                const a = near(from), b = near(to);
                if (a !== undefined) { to += a - from; from = a; hit = a; }
                else if (b !== undefined) { from += b - to; to = b; hit = b; }
            }
            const snapped = hit !== undefined;
            if (snapped && !g.current.snapped) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            g.current.snapped = snapped;
            L.onSpan(from, to, edge);
        },
        onPanResponderRelease: () => live.current.onDragging(false),
        onPanResponderTerminate: () => live.current.onDragging(false),
    });
    const handlers = useRef({ start: responder('start'), end: responder('end'), body: responder('body') }).current;

    const x = (time: number) => Math.max(0, Math.min(width, (time / duration) * width));
    const w = Math.max(HANDLE_W * 2 + 8, x(span.to) - x(span.from));
    const left = Math.min(x(span.from), width - w);
    const label = track.parts[0]?.label ?? '';
    return (
        <View style={{ height: ROW_H }}>
            <View {...handlers.body.panHandlers} accessibilityLabel={A11Y.move(label)}
                style={[s.bar, { left, width: w, backgroundColor: track.color, paddingHorizontal: HANDLE_W + 5 }, s.on, { borderColor: c.text }]}>
                {track.warn ? <View style={[s.warn, { backgroundColor: c.amber }]} /> : null}
                <Icon name={track.icon} size={11} color="#FFFFFF" />
                <Text style={s.barText} numberOfLines={1}>{label}</Text>
            </View>
            <View {...handlers.start.panHandlers} hitSlop={{ left: 12, right: 4, top: 6, bottom: 6 }} accessibilityLabel={A11Y.trimStart(label)}
                style={[s.handle, { left, backgroundColor: c.text, borderTopLeftRadius: 5, borderBottomLeftRadius: 5 }]}>
                <View style={[s.grip, { backgroundColor: c.canvas }]} />
            </View>
            <View {...handlers.end.panHandlers} hitSlop={{ left: 4, right: 12, top: 6, bottom: 6 }} accessibilityLabel={A11Y.trimEnd(label)}
                style={[s.handle, { left: left + w - HANDLE_W, backgroundColor: c.text, borderTopRightRadius: 5, borderBottomRightRadius: 5 }]}>
                <View style={[s.grip, { backgroundColor: c.canvas }]} />
            </View>
        </View>
    );
}

const s = StyleSheet.create({
    bar: { position: 'absolute', top: 0, height: ROW_H, borderRadius: 5, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, overflow: 'hidden' },
    barText: { flexShrink: 1, fontFamily: font.sansMedium, fontSize: 10.5, color: '#FFFFFF' },
    point: { position: 'absolute', top: 3, height: ROW_H - 6, minWidth: 20, maxWidth: 44, paddingHorizontal: 5, borderRadius: 4, justifyContent: 'center' },
    pointText: { fontFamily: font.monoMedium, fontSize: 9, color: '#0A0A0A' },
    on: { borderWidth: 2 },
    warn: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: '#FFFFFF' },
    handle: { position: 'absolute', top: 0, width: HANDLE_W, height: ROW_H, alignItems: 'center', justifyContent: 'center' },
    grip: { width: 2, height: 10, borderRadius: 1 },
    playhead: { position: 'absolute', top: -4, bottom: -4, width: 3, marginLeft: -1.5, borderRadius: 1.5 },
    adder: {
        height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10,
        borderRadius: 5, borderWidth: 1, borderStyle: 'dashed', alignSelf: 'stretch',
    },
    adderText: { fontFamily: font.sansMedium, fontSize: 11.5 },
});
