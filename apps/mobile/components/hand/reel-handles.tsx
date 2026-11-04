// components/hand/reel-handles.tsx
//
// Touch handles for the hook and the runout overlay in the reel editor's
// preview, as in CapCut: tap a part to select it (violet outline), drag it to
// move, drag the corner handle or pinch to resize, tap ✕ to remove it. The
// boxes match what ReelOverlay draws, scaled into the preview; moves report
// live, so the overlay follows the finger, and once more at the end for undo.

import React, { useRef } from 'react';
import { PanResponder, Pressable, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Icon } from '@/components/cs/icon';
import { CANVAS_H, CANVAS_W, type PartRect } from '@/components/hand/reel-overlay';
import type { Placement } from '@/lib/hand/store';

const VIOLET = '#7C5CFF';
const MIN_SCALE = 0.5;
const MAX_SCALE = 1.8;

const clampPlace = (p: Placement): Placement => ({
    x: Math.min(0.9, Math.max(-0.4, p.x)),
    y: Math.min(0.97, Math.max(-0.05, p.y)),
    scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, p.scale)),
});

export function PartHandle({ place, rect, k, selected, label, onSelect, onMove, onEnd, onRemove }: {
    place: Placement;
    /** The part's box inside its wrapper, before scaling (from ReelOverlay's onMeasure). */
    rect: PartRect | null;
    /** Preview pixels per canvas unit. */
    k: number;
    selected: boolean;
    label: string;
    onSelect: () => void;
    onMove: (p: Placement) => void;
    onEnd: (p: Placement) => void;
    onRemove: () => void;
}) {
    const live = useRef({ place, rect, k, onSelect, onMove, onEnd });
    live.current = { place, rect, k, onSelect, onMove, onEnd };
    const g = useRef({ start: place, at: place, t0: 0, moved: false, dist: 0 });

    const body = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
            g.current = { start: live.current.place, at: live.current.place, t0: Date.now(), moved: false, dist: 0 };
        },
        onPanResponderMove: (e, gs) => {
            const L = live.current;
            const t = e.nativeEvent.touches;
            let next = g.current.start;
            if (t.length >= 2) {
                // Pinch: scale from the box's top-left corner.
                const dist = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
                if (!g.current.dist) g.current.dist = dist;
                next = { ...g.current.at, scale: g.current.start.scale * (dist / g.current.dist) };
            } else {
                if (Math.abs(gs.dx) + Math.abs(gs.dy) < 4 && !g.current.moved) return;
                next = { ...g.current.start, scale: g.current.at.scale, x: g.current.start.x + gs.dx / L.k / CANVAS_W, y: g.current.start.y + gs.dy / L.k / CANVAS_H };
            }
            g.current.moved = true;
            g.current.at = clampPlace(next);
            L.onMove(g.current.at);
        },
        onPanResponderRelease: () => {
            const L = live.current;
            if (!g.current.moved && Date.now() - g.current.t0 < 300) { void Haptics.selectionAsync(); L.onSelect(); return; }
            if (g.current.moved) L.onEnd(g.current.at);
        },
        onPanResponderTerminate: () => { if (g.current.moved) live.current.onEnd(g.current.at); },
    })).current;

    // The corner handle scales by how far the corner is dragged from the top-left anchor.
    const corner = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => { g.current = { start: live.current.place, at: live.current.place, t0: Date.now(), moved: false, dist: 0 }; },
        onPanResponderMove: (_, gs) => {
            const L = live.current;
            const r = L.rect;
            if (!r) return;
            const s0 = g.current.start.scale;
            // The corner, relative to the wrapper's top-left (the scale origin), in preview pixels.
            const cx = (r.x + r.w) * s0 * L.k;
            const cy = (r.y + r.h) * s0 * L.k;
            const ratio = Math.hypot(cx + gs.dx, cy + gs.dy) / Math.hypot(cx, cy);
            g.current.moved = true;
            g.current.at = clampPlace({ ...g.current.start, scale: s0 * ratio });
            L.onMove(g.current.at);
        },
        onPanResponderRelease: () => { if (g.current.moved) live.current.onEnd(g.current.at); },
        onPanResponderTerminate: () => { if (g.current.moved) live.current.onEnd(g.current.at); },
    })).current;

    if (!rect) return null;
    const left = (place.x * CANVAS_W + rect.x * place.scale) * k;
    const top = (place.y * CANVAS_H + rect.y * place.scale) * k;
    const w = rect.w * place.scale * k;
    const h = rect.h * place.scale * k;

    return (
        <View style={[StyleSheet.absoluteFill]} pointerEvents="box-none">
            <View {...body.panHandlers} accessibilityRole="button" accessibilityLabel={`Select ${label}`}
                style={[styles.box, { left, top, width: w, height: h }, selected && styles.selected]} />
            {selected ? (
                <>
                    <Pressable onPress={() => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); onRemove(); }}
                        hitSlop={10} accessibilityLabel={`Remove ${label}`} style={[styles.badge, { left: left - 11, top: top - 11 }]}>
                        <Icon name="close" size={12} color="#FFFFFF" />
                    </Pressable>
                    <View {...corner.panHandlers} accessibilityLabel={`Resize ${label}`} hitSlop={10}
                        style={[styles.badge, styles.corner, { left: left + w - 11, top: top + h - 11 }]}>
                        <Icon name="maximize" size={11} color="#FFFFFF" />
                    </View>
                </>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    box: { position: 'absolute', borderRadius: 6 },
    selected: { borderWidth: 1.5, borderColor: VIOLET, borderStyle: 'dashed' },
    badge: {
        position: 'absolute', width: 22, height: 22, borderRadius: 11,
        backgroundColor: '#1F1F33', borderWidth: 1.5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
    },
    corner: { backgroundColor: VIOLET },
});
