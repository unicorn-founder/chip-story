// components/editor/canvas.tsx
//
// The 9:16 (or 4:5) canvas: the template underneath, the layers on top, and the
// watermark. Everything inside is laid out on a BASE_W-wide stage and scaled to
// the canvas, so what you see is what exports. Each layer gets the editors'
// shared controls (components/editor/layer-handle.tsx), the same as on a hand
// reel: tap to select, drag to move with centre snapping, the corner handle or
// a pinch to resize, a twist to rotate, ✕ to delete.

import React, { forwardRef, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { font } from '@/constants/design';
import { BASE_W, type Doc, type El } from './model';
import type { EditorData, EditorSnap } from './data';
import { StickerLayer, TextLayer } from './stickers';
import { layerLabel } from './chrome';
import { ChartPoster, RecapCollage, StoryBackground } from './templates';
import { CenterGuides, LayerHandle, type Guides, type LayerChange } from './layer-handle';
import { Image as ExpoImage } from 'expo-image';

type Props = {
    doc: Doc;
    data: EditorData;
    snap: EditorSnap | null;
    width: number;
    height: number;
    selectedId: string | null;
    onChange: (id: string, patch: Partial<El>) => void;
    onDelete: (id: string) => void;
    onTap: (el: El) => void;
    onTapEmpty: () => void;
    /** Hides the layer being edited as text, which the text tool draws itself. */
    hiddenId?: string | null;
};

export const EditorCanvas = forwardRef<View, Props>(function EditorCanvas(
    { doc, data, snap, width, height, selectedId, onChange, onDelete, onTap, onTapEmpty, hiddenId }, ref,
) {
    const k = width / BASE_W;
    const stageH = height / k;
    // Each layer's size before scaling, the layer under the finger as it is now, and the guide lines.
    const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
    const [live, setLive] = useState<{ id: string; patch: Partial<El> } | null>(null);
    const [guides, setGuides] = useState<Guides | null>(null);
    const elements = doc.elements.map((el) => (live?.id === el.id ? { ...el, ...live.patch } as El : el));
    const toPatch = (c: LayerChange): Partial<El> => ({
        cx: Math.min(1, Math.max(0, c.cx / width)),
        cy: Math.min(1, Math.max(0, c.cy / height)),
        scale: c.scale,
        rotation: c.rotation,
    });
    const measured = (id: string) => (e: LayoutChangeEvent) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSizes((x) => (x[id] && Math.abs(x[id].w - w) < 0.5 && Math.abs(x[id].h - h) < 0.5 ? x : { ...x, [id]: { w, h } }));
    };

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

                {elements.map((el) => {
                    if (el.id === hiddenId) return null;
                    const size = sizes[el.id];
                    return (
                        <View
                            key={el.id}
                            pointerEvents="none"
                            onLayout={measured(el.id)}
                            style={{
                                position: 'absolute',
                                left: el.cx * BASE_W - (size?.w ?? 0) / 2,
                                top: el.cy * stageH - (size?.h ?? 0) / 2,
                                opacity: size ? 1 : 0,
                                transform: [{ scale: el.scale }, { rotate: `${el.rotation}deg` }],
                            }}
                        >
                            {el.type === 'text' ? <TextLayer el={el} /> : null}
                            {el.type === 'sticker' ? <StickerLayer el={el} data={data} snap={snap} /> : null}
                            {el.type === 'gif' ? <ExpoImage source={{ uri: el.uri }} style={{ width: 110, height: 110 }} contentFit="contain" /> : null}
                        </View>
                    );
                })}

                {doc.watermark && doc.template === 'story' ? (
                    <View pointerEvents="none" style={styles.watermark}>
                        <Text style={styles.watermarkText}>Poker Creator</Text>
                    </View>
                ) : null}
            </View>

            <CenterGuides guides={guides} area={{ w: width, h: height }} />
            {elements.map((el) => {
                const size = sizes[el.id];
                if (el.id === hiddenId || !size) return null;
                return (
                    <LayerHandle
                        key={el.id}
                        box={{ cx: el.cx * width, cy: el.cy * height, w: size.w * el.scale * k, h: size.h * el.scale * k, rotation: el.rotation, scale: el.scale }}
                        area={{ w: width, h: height }}
                        selected={el.id === selectedId}
                        label={layerLabel(el)}
                        onSelect={() => onTap(doc.elements.find((x) => x.id === el.id) ?? el)}
                        onChange={(c) => setLive({ id: el.id, patch: toPatch(c) })}
                        onEnd={(c) => { setLive(null); onChange(el.id, toPatch(c)); }}
                        onRemove={() => onDelete(el.id)}
                        onGuides={setGuides}
                    />
                );
            })}
        </View>
    );
});

const styles = StyleSheet.create({
    watermark: { position: 'absolute', right: 10, bottom: 10, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(12,12,22,0.6)' },
    watermarkText: { fontFamily: font.sansSemiBold, fontSize: 8, color: '#C9BDFF' },
});
