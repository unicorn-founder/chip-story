// components/hand/zoom-timeline.tsx
//
// The reel editor's timeline — the frame strip on top, the layer tracks under
// it — zoomable, so an element can be placed to the tenth of a second. Pinch
// anywhere on it to zoom about the fingers, or tap − / + (about the playhead);
// the zoom level resets to the whole clip. Zoomed in, both scroll sideways
// together: swipe the tracks to look along the clip, drag the frames to scrub
// (the view follows the playhead to the edge). While the clip plays, or the
// playhead jumps (selecting a layer, undo), the view keeps it in sight.
//
// Every child lays itself out at the zoomed width and maps time to x as before;
// only this container knows about scrolling.

import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { Icon } from '@/components/cs/icon';
import { useEditorColors } from '@/components/editor/chrome';
import { TRACK_INSET } from '@/components/hand/reel-tracks';
import { formatNumber, t as tr } from '@/lib/i18n';

/** At the most zoomed, one second of the clip is this many points wide. */
const MAX_PER_SEC = 140;
/** − / + zoom by this factor. */
const STEP = 1.6;
/** Points from an edge at which a drag starts pulling the view along. */
const EDGE = 36;
/** Below this, a zoom snaps back to the whole clip. */
const SNAP_FIT = 1.08;

/** How far in the timeline can zoom for a clip this long on a timeline this wide. */
export function maxZoom(duration: number, inner: number): number {
    return inner > 0 && duration > 0 ? Math.max(2, Math.min(40, (duration * MAX_PER_SEC) / inner)) : 1;
}

export function ZoomTimeline({ duration, t, zoom, onZoom, locked, scrollX, strip, children }: {
    duration: number;
    /** The playhead. */
    t: number;
    zoom: number;
    onZoom: (z: number) => void;
    /** A drag on the strip or a track is in progress: the view doesn't scroll under it, it follows the playhead to the edge. */
    locked: boolean;
    /** How far the timeline is scrolled; the strip reads it to keep a drag under the finger. */
    scrollX: { current: number };
    /** The frame strip: stays on top while the tracks scroll up and down. */
    strip: React.ReactNode;
    /** The tracks. */
    children: React.ReactNode;
}) {
    const e = useEditorColors();
    const scroller = useRef<ScrollView>(null);
    const box = useRef<View>(null);
    const [view, setView] = useState({ w: 0, h: 0, x: 0 });
    const [pinching, setPinching] = useState(false);
    // Two fingers down: both scroll views stop at once, before their own pan can start and
    // cancel the pinch (a native scroll takes the touches away from JS).
    const [multi, setMulti] = useState(false);
    const inner = Math.max(0, view.w - 2 * TRACK_INSET);
    const top = maxZoom(duration, inner);
    const content = inner * zoom + 2 * TRACK_INSET;
    const xOf = (time: number, z = zoom) => TRACK_INSET + (duration > 0 ? (time / duration) * inner * z : 0);
    // Where to scroll once the content has its new width (a zoom changes both at once).
    const pending = useRef<number | null>(null);

    const scrollTo = (x: number, z = zoom) => {
        const max = Math.max(0, inner * z + 2 * TRACK_INSET - view.w);
        const to = Math.max(0, Math.min(max, x));
        scrollX.current = to;
        pending.current = to;
        scroller.current?.scrollTo({ x: to, animated: false });
    };

    /** Zooms to `z`, keeping the moment at `at` (seconds) under the same point of the view. */
    const zoomAbout = (z: number, at: number, viewX: number) => {
        // Close to the whole clip is the whole clip, not a sliver wider than the screen.
        const next = z < SNAP_FIT ? 1 : Math.min(top, z);
        onZoom(next);
        scrollTo(xOf(at, next) - viewX, next);
    };

    // Keep the playhead in sight when it moves: while dragging, pulled along as it nears an
    // edge; otherwise brought back to a third of the way in when it leaves the view. A zoom
    // or a scroll of the user's own leaves the view where they put it.
    const lastT = useRef(t);
    useEffect(() => {
        if (t === lastT.current) return;
        lastT.current = t;
        if (pinching || !view.w || zoom <= 1) return;
        const x = xOf(t);
        const s = scrollX.current;
        if (locked) {
            if (x > s + view.w - EDGE) scrollTo(x - view.w + EDGE);
            else if (x < s + EDGE) scrollTo(x - EDGE);
        } else if (x < s + 8 || x > s + view.w - 8) {
            scrollTo(x - view.w * 0.3);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [t]);

    // A new timeline starts unscrolled, whatever the last one left behind.
    useEffect(() => { scrollX.current = 0; }, [scrollX]);

    // A clip of another length, or a narrower screen: the zoom stays in range.
    useEffect(() => {
        if (zoom > top) onZoom(top);
    }, [zoom, top, onZoom]);

    // Pinch: two fingers anywhere on the timeline. Captured ahead of the strip and the tracks.
    const live = useRef({ zoom, view, inner, duration, top, zoomAbout, scrollX });
    live.current = { zoom, view, inner, duration, top, zoomAbout, scrollX };
    const pinch = useRef<{ d0: number; z0: number; at: number; fx: number } | null>(null);
    const two = (ev: { nativeEvent: { touches?: unknown[] } }) => (ev.nativeEvent.touches?.length ?? 0) >= 2;
    const responder = useRef(PanResponder.create({
        onStartShouldSetPanResponderCapture: two,
        onMoveShouldSetPanResponderCapture: two,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => { pinch.current = null; setPinching(true); },
        onPanResponderMove: (ev) => {
            const ts = ev.nativeEvent.touches;
            if (!ts || ts.length < 2) return;
            const L = live.current;
            const d = Math.abs(ts[0].pageX - ts[1].pageX);
            const fx = (ts[0].pageX + ts[1].pageX) / 2 - L.view.x;
            if (!pinch.current) {
                // The moment under the fingers stays under them.
                const cx = L.scrollX.current + fx - TRACK_INSET;
                const at = L.inner > 0 ? Math.max(0, Math.min(L.duration, (cx / (L.inner * L.zoom)) * L.duration)) : 0;
                pinch.current = { d0: Math.max(20, d), z0: L.zoom, at, fx };
                return;
            }
            const p = pinch.current;
            L.zoomAbout(p.z0 * (Math.max(20, d) / p.d0), p.at, fx);
        },
        onPanResponderRelease: () => { pinch.current = null; setPinching(false); },
        onPanResponderTerminate: () => { pinch.current = null; setPinching(false); },
    })).current;

    const step = (dir: 1 | -1) => {
        void Haptics.selectionAsync();
        // About the playhead when it's in view, else about the middle of the view.
        const px = xOf(t) - scrollX.current;
        const inView = px >= 0 && px <= view.w;
        const fx = inView ? px : view.w / 2;
        const at = inView ? t : Math.max(0, Math.min(duration, ((scrollX.current + fx - TRACK_INSET) / (inner * zoom)) * duration));
        zoomAbout(dir > 0 ? zoom * STEP : zoom / STEP, at, fx);
    };
    const fit = () => { void Haptics.selectionAsync(); onZoom(1); scrollTo(0, 1); };

    const onScroll = (ev: NativeSyntheticEvent<NativeScrollEvent>) => { scrollX.current = ev.nativeEvent.contentOffset.x; };

    return (
        <View ref={box} style={{ flex: 1 }} {...responder.panHandlers}
            onTouchStart={(ev) => { if ((ev.nativeEvent.touches?.length ?? 0) >= 2) setMulti(true); }}
            onTouchEnd={(ev) => { if ((ev.nativeEvent.touches?.length ?? 0) < 2) setMulti(false); }}
            onTouchCancel={() => setMulti(false)}
            onLayout={(ev) => {
                const { width, height } = ev.nativeEvent.layout;
                box.current?.measureInWindow((x) => setView({ w: width, h: height, x }));
            }}>
            <ScrollView
                ref={scroller}
                horizontal
                scrollEnabled={!locked && !pinching && !multi && zoom > 1}
                showsHorizontalScrollIndicator={zoom > 1}
                onScroll={onScroll}
                scrollEventThrottle={16}
                bounces={false}
                onContentSizeChange={() => {
                    if (pending.current !== null) scroller.current?.scrollTo({ x: pending.current, animated: false });
                }}
                onMomentumScrollEnd={() => { pending.current = null; }}
                onScrollEndDrag={() => { pending.current = null; }}
            >
                <View style={{ width: content || view.w, height: view.h }}>
                    {strip}
                    <ScrollView style={{ flex: 1 }} scrollEnabled={!multi && !pinching} showsVerticalScrollIndicator={false}>
                        {children}
                    </ScrollView>
                </View>
            </ScrollView>
            {view.w ? (
                <View style={[s.zoom, { backgroundColor: e.deck, borderColor: e.line }]}>
                    <Pressable onPress={() => step(-1)} disabled={zoom <= 1} hitSlop={6} accessibilityLabel={tr.hand.zoom.out} style={s.zoomButton}>
                        <Icon name="minus" size={13} color={zoom <= 1 ? e.faint : e.fg} />
                    </Pressable>
                    <Pressable onPress={fit} disabled={zoom <= 1} hitSlop={4} accessibilityLabel={tr.hand.zoom.fit}>
                        <Text style={[s.zoomText, { color: zoom > 1 ? e.fg : e.muted }]}>{zoom > 1 ? `${formatNumber(zoom, { minimumFractionDigits: zoom < 10 ? 1 : 0, maximumFractionDigits: zoom < 10 ? 1 : 0 })}×` : tr.hand.zoom.label}</Text>
                    </Pressable>
                    <Pressable onPress={() => step(1)} disabled={zoom >= top} hitSlop={6} accessibilityLabel={tr.hand.zoom.in} style={s.zoomButton}>
                        <Icon name="plus" size={13} color={zoom >= top ? e.faint : e.fg} />
                    </Pressable>
                </View>
            ) : null}
        </View>
    );
}

const s = StyleSheet.create({
    zoom: {
        position: 'absolute', top: 0, right: 8, height: 20, flexDirection: 'row', alignItems: 'center', gap: 2,
        paddingHorizontal: 2, borderRadius: radius.full, borderWidth: StyleSheet.hairlineWidth,
    },
    zoomButton: { width: 20, height: 18, alignItems: 'center', justifyContent: 'center' },
    zoomText: { fontFamily: font.monoMedium, fontSize: 10, minWidth: 30, textAlign: 'center' },
});
