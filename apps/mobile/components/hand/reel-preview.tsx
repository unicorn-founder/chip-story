// components/hand/reel-preview.tsx
//
// The editor's video preview (Figma 53:481 / 66:2946): the clip as a 9:16
// frame with the reel overlay on top, scaled from its 360×640 canvas. There is
// no video player in the app's native modules, so the preview flips through
// the frames the read already sampled (6 fps for most clips) — enough to place
// every street and action exactly. The export uses the real video and sound.

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { CANVAS_H, CANVAS_W, ReelOverlay, type OverlayPart, type PartRect } from '@/components/hand/reel-overlay';
import type { FrameSet, ReelLayout } from '@/lib/hand/store';
import type { ReelStyle } from '@/lib/hand/style';
import type { OverlayState } from '@/lib/hand/timeline';
import { frameUri } from '@/lib/hand/video';

export function frameAt(frames: FrameSet | null, t: number): string | null {
    if (!frames) return null;
    const i = Math.max(0, Math.min(frames.count - 1, Math.floor(t * frames.fps)));
    return frameUri(frames.dir, i);
}

export function ReelPreview({ width, frames, fallbackUri, t, state, hook, eventName, location, watermark, playing, onTogglePlay, bare = false, layout, reelStyle, onMeasure, children }: {
    width: number;
    frames: FrameSet | null;
    fallbackUri?: string;
    t: number;
    state: OverlayState | null;
    hook: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    playing: boolean;
    onTogglePlay: () => void;
    /** No frame or play disc: the CapCut-style editor draws its own play button. */
    bare?: boolean;
    layout?: ReelLayout;
    reelStyle?: ReelStyle;
    onMeasure?: (part: OverlayPart, rect: PartRect) => void;
    /** Drawn over the overlay, in preview pixels: the editor's move and resize handles. */
    children?: React.ReactNode;
}) {
    const { c } = useTheme();
    const height = Math.round((width * 16) / 9);
    const scale = width / CANVAS_W;
    const src = frameAt(frames, t) ?? fallbackUri;
    return (
        <Pressable
            onPress={onTogglePlay}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause preview' : 'Play preview'}
            style={[styles.frame, { width, height, backgroundColor: c.sunken, borderColor: c.borderSubtle }, bare && { borderRadius: 0, borderWidth: 0 }]}
        >
            {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory" /> : null}
            <View
                style={{
                    position: 'absolute', width: CANVAS_W, height: CANVAS_H,
                    left: (width - CANVAS_W) / 2, top: (height - CANVAS_H) / 2,
                    transform: [{ scale }],
                }}
            >
                <ReelOverlay state={state} hook={hook} eventName={eventName} location={location} watermark={watermark} layout={layout} reelStyle={reelStyle} onMeasure={onMeasure} />
            </View>
            {children}
            {!playing && !bare ? (
                <View style={styles.play} pointerEvents="none">
                    <View style={[styles.playDisc, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
                        <Icon name="chevron-right" size={22} color="#FFFFFF" />
                    </View>
                </View>
            ) : null}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    frame: { borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, alignSelf: 'center' },
    play: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
    playDisc: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
