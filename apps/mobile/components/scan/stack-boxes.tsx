// components/scan/stack-boxes.tsx
//
// The stack detections drawn over the captured photo (Figma "v2 · Confirm
// count — needs review", the "Photo + detections" card). The scan endpoint's
// `count` line carries one box per stack in the pipeline's image space,
// centre-based; the processing screen shrinks them to fractions of the image
// so they survive a route param, and this draws them over a cover-fit photo.

import React, { useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { radius } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import type { Palette } from '@/constants/design';

/** One stack, as fractions of the image: left, top, width, height, and whether it needs a look. */
export type StackBox = { l: number; t: number; w: number; h: number; review: boolean };

type ApiStack = { box?: { x: number; y: number; width: number; height: number }; needsReview?: boolean };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Scan response → compact route param. Returns undefined when there is nothing drawable. */
export function encodeStacks(stacks: unknown, image: unknown): string | undefined {
    const img = image as { width?: number; height?: number } | undefined;
    if (!Array.isArray(stacks) || !img?.width || !img?.height) return undefined;
    const W = img.width;
    const H = img.height;
    const boxes: StackBox[] = (stacks as ApiStack[])
        .filter((s) => s.box && s.box.width > 0 && s.box.height > 0)
        .map((s) => ({
            l: r3((s.box!.x - s.box!.width / 2) / W),
            t: r3((s.box!.y - s.box!.height / 2) / H),
            w: r3(s.box!.width / W),
            h: r3(s.box!.height / H),
            review: !!s.needsReview,
        }));
    return boxes.length > 0 ? JSON.stringify({ a: r3(W / H), b: boxes }) : undefined;
}

/** Route param → boxes plus the image's aspect ratio (width / height). */
export function decodeStacks(param: string | undefined): { aspect: number; boxes: StackBox[] } | null {
    if (!param) return null;
    try {
        const parsed = JSON.parse(param);
        if (!parsed || !Array.isArray(parsed.b) || !(parsed.a > 0)) return null;
        return { aspect: parsed.a, boxes: parsed.b };
    } catch {
        return null;
    }
}

/** The captured photo, cover-fit, with the stack boxes on top. Lime is counted, amber needs a check. */
export function PhotoWithBoxes({ uri, stacks, height = 170, onPress, style }: {
    uri: string;
    stacks: { aspect: number; boxes: StackBox[] } | null;
    height?: number;
    onPress?: () => void;
    style?: StyleProp<ViewStyle>;
}) {
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    const [width, setWidth] = useState(0);
    const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

    // Cover fit: scale the image so it fills the card, centred, and map each box through the same transform.
    let frames: { left: number; top: number; width: number; height: number; review: boolean }[] = [];
    if (stacks && width > 0) {
        const cardAspect = width / height;
        const imgW = stacks.aspect >= cardAspect ? height * stacks.aspect : width;
        const imgH = stacks.aspect >= cardAspect ? height : width / stacks.aspect;
        const dx = (width - imgW) / 2;
        const dy = (height - imgH) / 2;
        frames = stacks.boxes.map((b) => ({
            left: dx + b.l * imgW,
            top: dy + b.t * imgH,
            width: b.w * imgW,
            height: b.h * imgH,
            review: b.review,
        }));
    }

    return (
        <Pressable onPress={onPress} disabled={!onPress} onLayout={onLayout} style={({ pressed }) => [s.card, { height }, pressed && { opacity: 0.9 }, style]}>
            <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            {frames.map((f, i) => (
                <View
                    key={i}
                    pointerEvents="none"
                    style={[s.box, { left: f.left, top: f.top, width: f.width, height: f.height, borderColor: f.review ? c.amber : c.accentInk }]}
                />
            ))}
        </Pressable>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    card: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.raised },
    box: { position: 'absolute', borderWidth: 2, borderRadius: 6 },
});
