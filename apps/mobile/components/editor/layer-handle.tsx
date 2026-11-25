// components/editor/layer-handle.tsx
//
// The on-canvas controls for a layer, shared by every editor — the story,
// chart and recap editor (an image) and the hand reel editor (a video) — so a
// layer handles the same way everywhere, as in CapCut:
//
//   tap            select it (violet dashed outline); tap again to edit text
//   drag           move it; its centre snaps to the canvas centre lines, with
//                  a tick and the guide line, across and down
//   corner handle  resize it
//   two fingers    pinch to resize, twist to rotate (snaps to 0/90/180/270°)
//   ✕              delete it
//
// The handle is laid over the canvas in canvas pixels. Each editor says where
// the layer's box is (centre, size, rotation, its model scale) and maps the
// changes back to its own model; moves report live, so the layer follows the
// finger, and once more when the gesture ends, for undo.

import React, { useRef } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { font } from '@/constants/design';
import { Icon } from '@/components/cs/icon';
import { t } from '@/lib/i18n';

const VIOLET = '#7C5CFF';
/** How close, in canvas pixels, a centre has to come to a centre line to snap. */
const SNAP = 6;
const ROTATE_SNAP = 5;
const BADGE = 22;
/** The model scale a resize is held to, in every editor. */
export const SCALE_RANGE: [number, number] = [0.35, 4];

/** A layer's box on the canvas, in canvas pixels, as drawn right now. */
export interface LayerBox {
    cx: number;
    cy: number;
    /** Size as drawn (already scaled). */
    w: number;
    h: number;
    /** Degrees. */
    rotation: number;
    /** The layer's own scale in its model, which a resize multiplies. */
    scale: number;
}

/** Where a gesture has taken the layer: centre in canvas pixels, model scale, degrees. */
export interface LayerChange { cx: number; cy: number; scale: number; rotation: number }

export type Guides = { v: boolean; h: boolean };

export function LayerHandle({ box, area, scaleRange = SCALE_RANGE, selected, label, onSelect, onChange, onEnd, onRemove, onGuides, removable = true }: {
    box: LayerBox | null;
    /** The canvas size in pixels: its centre lines are where layers snap. */
    area: { w: number; h: number };
    /** The model scale a resize is held to; SCALE_RANGE unless set. */
    scaleRange?: [number, number];
    selected: boolean;
    label: string;
    onSelect: () => void;
    onChange: (c: LayerChange) => void;
    onEnd: (c: LayerChange) => void;
    onRemove: () => void;
    /** Which centre lines the layer sits on while it is dragged; null when the drag ends. */
    onGuides: (g: Guides | null) => void;
    /** Whether it has the ✕ that removes it; a replay's table has not. */
    removable?: boolean;
}) {
    const live = useRef({ box, area, scaleRange, onSelect, onChange, onEnd, onGuides });
    live.current = { box, area, scaleRange, onSelect, onChange, onEnd, onGuides };
    const g = useRef({
        start: null as LayerBox | null, at: null as LayerChange | null, t0: 0, moved: false,
        pinch: null as { dist: number; angle: number; at: LayerChange } | null, guides: { v: false, h: false },
    });

    const clampScale = (s: number) => Math.min(live.current.scaleRange[1], Math.max(live.current.scaleRange[0], s));
    const snapAngle = (r: number) => {
        const near = Math.round(r / 90) * 90;
        return Math.abs(r - near) < ROTATE_SNAP ? near : r;
    };

    function begin() {
        const b = live.current.box;
        g.current = { start: b, at: b ? { cx: b.cx, cy: b.cy, scale: b.scale, rotation: b.rotation } : null, t0: Date.now(), moved: false, pinch: null, guides: { v: false, h: false } };
    }

    function report(next: LayerChange) {
        g.current.moved = true;
        g.current.at = next;
        live.current.onChange(next);
    }

    function finish() {
        if (g.current.guides.v || g.current.guides.h) live.current.onGuides(null);
        g.current.guides = { v: false, h: false };
        if (g.current.moved && g.current.at) live.current.onEnd(g.current.at);
    }

    const body = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: begin,
        onPanResponderMove: (e, gs) => {
            const s = g.current.start;
            const at = g.current.at;
            if (!s || !at) return;
            const touches = e.nativeEvent.touches ?? [];
            if (touches.length >= 2) {
                // Pinch and twist about the layer's centre.
                const dist = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
                const angle = (Math.atan2(touches[1].pageY - touches[0].pageY, touches[1].pageX - touches[0].pageX) * 180) / Math.PI;
                if (!g.current.pinch) g.current.pinch = { dist, angle, at };
                const p = g.current.pinch;
                report({ ...at, scale: clampScale(p.at.scale * (dist / p.dist)), rotation: snapAngle(p.at.rotation + angle - p.angle) });
                return;
            }
            if (g.current.pinch) return; // one finger lifted after a pinch: stay put until release
            if (!g.current.moved && Math.abs(gs.dx) + Math.abs(gs.dy) < 4) return;
            const A = live.current.area;
            let cx = s.cx + gs.dx;
            let cy = s.cy + gs.dy;
            const v = Math.abs(cx - A.w / 2) < SNAP;
            const h = Math.abs(cy - A.h / 2) < SNAP;
            if (v) cx = A.w / 2;
            if (h) cy = A.h / 2;
            const was = g.current.guides;
            if ((v && !was.v) || (h && !was.h)) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            if (v !== was.v || h !== was.h) { g.current.guides = { v, h }; live.current.onGuides({ v, h }); }
            report({ ...at, cx, cy });
        },
        onPanResponderRelease: () => {
            if (!g.current.moved && Date.now() - g.current.t0 < 300) {
                void Haptics.selectionAsync();
                live.current.onSelect();
                return;
            }
            finish();
        },
        onPanResponderTerminate: finish,
    })).current;

    // The corner scales by how far it is dragged from the layer's centre.
    const corner = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: begin,
        onPanResponderMove: (_, gs) => {
            const s = g.current.start;
            if (!s) return;
            const r = (s.rotation * Math.PI) / 180;
            // The corner, relative to the centre, in canvas pixels.
            const x0 = (s.w / 2) * Math.cos(r) - (s.h / 2) * Math.sin(r);
            const y0 = (s.w / 2) * Math.sin(r) + (s.h / 2) * Math.cos(r);
            const ratio = Math.hypot(x0 + gs.dx, y0 + gs.dy) / Math.hypot(x0, y0);
            report({ cx: s.cx, cy: s.cy, rotation: s.rotation, scale: clampScale(s.scale * ratio) });
        },
        onPanResponderRelease: finish,
        onPanResponderTerminate: finish,
    })).current;

    if (!box) return null;
    return (
        <View pointerEvents="box-none"
            style={[styles.box, { left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, transform: [{ rotate: `${box.rotation}deg` }] }]}>
            <View {...body.panHandlers} accessibilityRole="button" accessibilityLabel={t.editor.layer.select(label)}
                style={[StyleSheet.absoluteFill, selected && styles.selected]} />
            {selected ? (
                <>
                    {removable ? (
                        <Pressable onPress={() => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); onRemove(); }}
                            hitSlop={10} accessibilityLabel={t.editor.layer.delete(label)} style={[styles.badge, { left: -BADGE / 2, top: -BADGE / 2 }]}>
                            <Icon name="close" size={12} color="#FFFFFF" />
                        </Pressable>
                    ) : null}
                    <View {...corner.panHandlers} accessibilityLabel={t.editor.layer.resize(label)} hitSlop={10}
                        style={[styles.badge, styles.corner, { left: box.w - BADGE / 2, top: box.h - BADGE / 2 }]}>
                        <Icon name="maximize" size={11} color="#FFFFFF" />
                    </View>
                </>
            ) : null}
        </View>
    );
}

/** The centre lines a dragged layer snaps to, across the whole canvas. */
export function CenterGuides({ guides, area }: { guides: Guides | null; area: { w: number; h: number } }) {
    if (!guides || (!guides.v && !guides.h)) return null;
    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {guides.v ? <View style={[styles.line, { left: area.w / 2 - 0.5, top: 0, width: 1, height: area.h }]} /> : null}
            {guides.h ? <View style={[styles.line, { top: area.h / 2 - 0.5, left: 0, height: 1, width: area.w }]} /> : null}
            <Text style={[styles.label, { left: area.w / 2 + 5, top: guides.h ? area.h / 2 + 4 : 10 }]}>{t.editor.layer.centered}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    box: { position: 'absolute' },
    selected: { borderWidth: 1.5, borderColor: VIOLET, borderStyle: 'dashed', borderRadius: 6 },
    badge: {
        position: 'absolute', width: BADGE, height: BADGE, borderRadius: BADGE / 2,
        backgroundColor: '#1F1F33', borderWidth: 1.5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
    },
    corner: { backgroundColor: VIOLET },
    line: { position: 'absolute', backgroundColor: VIOLET },
    label: { position: 'absolute', fontFamily: font.sansMedium, fontSize: 9, color: VIOLET },
});
