// components/editor/canvas.tsx
//
// The 9:16 (or 4:5) canvas: the template underneath, the layers on top, and the
// watermark. Everything inside is laid out on a BASE_W-wide stage and scaled to
// the canvas, so what you see is what exports. Layers drag, pinch and rotate;
// dragging shows the centre guide ("Centered", Figma "v2 · Editor — dragging")
// and dropping on the trash target below the canvas removes the layer.

import React, { forwardRef, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { font } from '@/constants/design';
import { BASE_W, type Doc, type El } from './model';
import type { EditorData, EditorSnap } from './data';
import { StickerLayer, TextLayer } from './stickers';
import { ChartPoster, RecapCollage, StoryBackground } from './templates';
import { Image as ExpoImage } from 'expo-image';

const SNAP = 0.02;
const ROTATE_SNAP = 5;

export type DragState = { dragging: boolean; overTrash: boolean; centered: boolean };

type Props = {
    doc: Doc;
    data: EditorData;
    snap: EditorSnap | null;
    width: number;
    height: number;
    selectedId: string | null;
    /** True while a pointer at this window y is over the trash target. */
    isOverTrash: (pageY: number) => boolean;
    onDrag: (state: DragState) => void;
    onChange: (id: string, patch: Partial<El>) => void;
    onDelete: (id: string) => void;
    onTap: (el: El) => void;
    onTapEmpty: () => void;
    /** Hides the layer being edited as text, which the text tool draws itself. */
    hiddenId?: string | null;
};

export const EditorCanvas = forwardRef<View, Props>(function EditorCanvas(
    { doc, data, snap, width, height, selectedId, isOverTrash, onDrag, onChange, onDelete, onTap, onTapEmpty, hiddenId }, ref,
) {
    const k = width / BASE_W;
    const stageH = height / k;
    const [centered, setCentered] = useState(false);

    return (
        <View ref={ref} collapsable={false} style={{ width, height, overflow: 'hidden', backgroundColor: '#0E0E0E' }}>
            <View
                style={{
                    position: 'absolute', width: BASE_W, height: stageH,
                    left: (width - BASE_W) / 2, top: (height - stageH) / 2,
                    transform: [{ scale: k }],
                }}
            >
                <View style={StyleSheet.absoluteFill} onTouchEnd={onTapEmpty}>
                    {doc.template === 'story' ? <StoryBackground snap={snap} photoUri={doc.photoUri} height={stageH} /> : null}
                    {doc.template === 'chart' ? <ChartPoster data={data} theme={doc.chartTheme} height={stageH} /> : null}
                    {doc.template === 'recap' ? <RecapCollage data={data} result={doc.recapResult} photos={doc.recapPhotos} height={stageH} /> : null}
                </View>

                {centered ? <View pointerEvents="none" style={[styles.guide, { left: BASE_W / 2 - 0.5, height: stageH }]} /> : null}
                {centered ? <Text pointerEvents="none" style={[styles.guideLabel, { left: BASE_W / 2 + 4 }]}>Centered</Text> : null}

                {doc.elements.map((el) => el.id === hiddenId ? null : (
                    <Layer
                        key={el.id}
                        el={el}
                        k={k}
                        stageW={BASE_W}
                        stageH={stageH}
                        selected={el.id === selectedId}
                        isOverTrash={isOverTrash}
                        onDrag={(s) => { setCentered(s.centered); onDrag(s); }}
                        onChange={(p) => onChange(el.id, p)}
                        onDelete={() => onDelete(el.id)}
                        onTap={() => onTap(el)}
                    >
                        {el.type === 'text' ? <TextLayer el={el} /> : null}
                        {el.type === 'sticker' ? <StickerLayer el={el} data={data} snap={snap} /> : null}
                        {el.type === 'gif' ? <ExpoImage source={{ uri: el.uri }} style={{ width: 110, height: 110 }} contentFit="contain" /> : null}
                    </Layer>
                ))}

                {doc.watermark && doc.template === 'story' ? (
                    <View pointerEvents="none" style={styles.watermark}>
                        <Text style={styles.watermarkText}>Poker Creator</Text>
                    </View>
                ) : null}
            </View>
        </View>
    );
});

function Layer({ el, k, stageW, stageH, selected, isOverTrash, onDrag, onChange, onDelete, onTap, children }: {
    el: El; k: number; stageW: number; stageH: number; selected: boolean;
    isOverTrash: (pageY: number) => boolean;
    onDrag: (s: DragState) => void;
    onChange: (patch: Partial<El>) => void;
    onDelete: () => void;
    onTap: () => void;
    children: React.ReactNode;
}) {
    const [size, setSize] = useState<{ w: number; h: number } | null>(null);
    const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
    const pinch = useRef(new Animated.Value(el.scale)).current;
    const turn = useRef(new Animated.Value(el.rotation)).current;
    // The latest props, for the responder created once below.
    const live = useRef({ el, k, stageW, stageH, onDrag, onChange, onDelete, onTap, isOverTrash });
    live.current = { el, k, stageW, stageH, onDrag, onChange, onDelete, onTap, isOverTrash };
    const g = useRef({ moved: false, start: 0, dist: 0, angle: 0, scale0: 1, rot0: 0, scale: el.scale, rot: el.rotation, centered: false, trash: false });

    const responder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
            const cur = live.current.el;
            g.current = { ...g.current, moved: false, start: Date.now(), dist: 0, angle: 0, scale: cur.scale, rot: cur.rotation, centered: false, trash: false };
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        },
        onPanResponderMove: (evt, gs) => {
            const t = evt.nativeEvent.touches;
            const L = live.current;
            if (t.length >= 2) {
                g.current.moved = true;
                const dist = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
                const angle = (Math.atan2(t[1].pageY - t[0].pageY, t[1].pageX - t[0].pageX) * 180) / Math.PI;
                if (!g.current.dist) {
                    g.current.dist = dist; g.current.angle = angle;
                    g.current.scale0 = g.current.scale; g.current.rot0 = g.current.rot;
                }
                g.current.scale = Math.min(4, Math.max(0.35, g.current.scale0 * (dist / g.current.dist)));
                let rot = g.current.rot0 + angle - g.current.angle;
                const near = Math.round(rot / 90) * 90;
                if (Math.abs(rot - near) < ROTATE_SNAP) rot = near;
                g.current.rot = rot;
                pinch.setValue(g.current.scale);
                turn.setValue(rot);
                return;
            }
            g.current.dist = 0;
            if (Math.abs(gs.dx) > 3 || Math.abs(gs.dy) > 3) {
                if (!g.current.moved) L.onDrag({ dragging: true, overTrash: false, centered: false });
                g.current.moved = true;
            }
            if (!g.current.moved) return;
            let dx = gs.dx / L.k;
            const cx = L.el.cx + dx / L.stageW;
            const centered = Math.abs(cx - 0.5) < SNAP;
            if (centered) dx = (0.5 - L.el.cx) * L.stageW;
            const trash = L.isOverTrash(evt.nativeEvent.pageY);
            if (centered !== g.current.centered || trash !== g.current.trash) {
                if (centered && !g.current.centered) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
                if (trash && !g.current.trash) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                g.current.centered = centered; g.current.trash = trash;
                L.onDrag({ dragging: true, overTrash: trash, centered });
            }
            pan.setValue({ x: dx, y: gs.dy / L.k });
        },
        onPanResponderRelease: (evt, gs) => {
            const L = live.current;
            const tap = !g.current.moved && Date.now() - g.current.start < 250;
            L.onDrag({ dragging: false, overTrash: false, centered: false });
            if (tap) { L.onTap(); return; }
            if (L.isOverTrash(evt.nativeEvent.pageY) && g.current.dist === 0) {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                L.onDelete();
                return;
            }
            const dx = g.current.centered ? (0.5 - L.el.cx) * L.stageW : gs.dx / L.k;
            pan.setValue({ x: 0, y: 0 });
            L.onChange({
                cx: Math.min(1, Math.max(0, L.el.cx + dx / L.stageW)),
                cy: Math.min(1, Math.max(0, L.el.cy + gs.dy / L.k / L.stageH)),
                scale: g.current.scale,
                rotation: g.current.rot,
            });
        },
        onPanResponderTerminate: () => {
            pan.setValue({ x: 0, y: 0 });
            live.current.onDrag({ dragging: false, overTrash: false, centered: false });
        },
    })).current;

    function onLayout(e: LayoutChangeEvent) {
        const { width, height } = e.nativeEvent.layout;
        if (!size || Math.abs(size.w - width) > 0.5 || Math.abs(size.h - height) > 0.5) setSize({ w: width, h: height });
    }

    const left = el.cx * stageW - (size?.w ?? 0) / 2;
    const top = el.cy * stageH - (size?.h ?? 0) / 2;

    return (
        <Animated.View
            {...responder.panHandlers}
            onLayout={onLayout}
            style={{
                position: 'absolute', left, top, opacity: size ? 1 : 0,
                transform: [
                    { translateX: pan.x }, { translateY: pan.y },
                    { scale: pinch },
                    { rotate: turn.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] }) },
                ],
            }}
        >
            {children}
            {selected ? (
                <View pointerEvents="none" style={styles.selection}>
                    {(['tl', 'tr', 'bl', 'br'] as const).map((c) => <View key={c} style={[styles.handle, HANDLE[c]]} />)}
                </View>
            ) : null}
        </Animated.View>
    );
}

const HANDLE = {
    tl: { left: -4, top: -4 }, tr: { right: -4, top: -4 }, bl: { left: -4, bottom: -4 }, br: { right: -4, bottom: -4 },
};

const styles = StyleSheet.create({
    guide: { position: 'absolute', top: 0, width: 1, backgroundColor: '#7C5CFF' },
    guideLabel: { position: 'absolute', top: 10, fontFamily: font.sansMedium, fontSize: 9, color: '#7C5CFF' },
    watermark: { position: 'absolute', right: 10, bottom: 10, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(12,12,22,0.6)' },
    watermarkText: { fontFamily: font.sansSemiBold, fontSize: 8, color: '#C9BDFF' },
    selection: { position: 'absolute', left: -6, right: -6, top: -6, bottom: -6, borderWidth: 1, borderStyle: 'dashed', borderColor: '#7C5CFF', borderRadius: 10 },
    handle: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: '#7C5CFF' },
});
