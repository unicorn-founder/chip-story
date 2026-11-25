// components/hand/reel-preview.tsx
//
// The editor's video preview (Figma 53:481 / 66:2946): the clip as a 9:16
// frame with the reel overlay on top, scaled from its 360×640 canvas. The clip
// plays in a native video player, with its sound, when the editor passes one;
// without one it shows the frame the read sampled at `t`. A table replay passes
// its table instead (`background`, components/replay/replay-table.tsx). Past the clip's end it
// shows the end card over the last frame. With a platform picked it draws that
// platform's UI on top (components/hand/platform-mock).

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { VideoView, type VideoPlayer } from 'expo-video';
import { radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import type { Kit } from '@/lib/hand/kits';
import { CANVAS_H, CANVAS_W, ReelOverlay, type PartRect } from '@/components/hand/reel-overlay';
import { EndCard, endCardOf } from '@/components/hand/end-card';
import { PlatformMock } from '@/components/hand/platform-mock';
import type { PlatformId } from '@/lib/hand/platforms';
import type { EquityAnim } from '@/lib/hand/motion';
import type { CreatorProfile } from '@/lib/hand/creator';
import type { FrameSet, VisualLayer } from '@/lib/hand/store';
import type { ReelStyle } from '@/lib/hand/style';
import type { OverlayState } from '@/lib/hand/timeline';
import type { CaptionShot } from '@/lib/hand/captions';
import { frameUri } from '@/lib/hand/video';
import { t as tr } from '@/lib/i18n';

export function frameAt(frames: FrameSet | null, t: number): string | null {
    if (!frames) return null;
    const i = Math.max(0, Math.min(frames.count - 1, Math.floor(t * frames.fps)));
    return frameUri(frames.dir, i);
}

export function ReelPreview({ width, frames, player, background, fallbackUri, t, duration, outro, platform, hot, counting, state, layers, stamp, eventName, location, watermark, watermarkAt, playing, onTogglePlay, bare = false, reelStyle, kit = null, onMeasure, captions, captionColor, children }: {
    width: number;
    frames: FrameSet | null;
    /** The clip's player; its picture replaces the sampled frames. */
    player?: VideoPlayer | null;
    /** Drawn where the clip would be: a table replay's table. */
    background?: React.ReactNode;
    fallbackUri?: string;
    t: number;
    /** The clip's length: with it, layers fade in and out as they do in the export. */
    duration?: number;
    /** Past the clip's end: the end card over `still` (the last frame, blurred if the template wants); `alpha` while it fades in. */
    /** The end card at `t` seconds into it, over the clip's last frame. */
    outro?: { creator: CreatorProfile; t: number; still: string | null } | null;
    /** A platform's UI drawn over the reel, as it will look posted there; never exported. */
    platform?: PlatformId | null;
    /** That platform's zones a layer runs into, tinted red. */
    hot?: string[];
    /** The overlay states and the moment shown, so equities animate as in the export. */
    counting?: { states: OverlayState[]; t: number; mode: EquityAnim };
    state: OverlayState | null;
    layers: VisualLayer[];
    stamp: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    /** Where the watermark goes instead of the lower right (a replay's, under its table). */
    watermarkAt?: { x: number; y: number } | null;
    playing: boolean;
    onTogglePlay: () => void;
    /** No frame or play disc: the CapCut-style editor draws its own play button. */
    bare?: boolean;
    reelStyle?: ReelStyle;
    /** The style kit the reel is drawn in, if any. */
    kit?: Kit | null;
    onMeasure?: (id: string, rect: PartRect) => void;
    /** The subtitles showing at `t` and the colour of the word being said (components/hand/reel-overlay). */
    captions?: CaptionShot[];
    captionColor?: string;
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
            accessibilityLabel={playing ? tr.hand.preview.pause : tr.hand.preview.play}
            style={[styles.frame, { width, height, backgroundColor: c.sunken, borderColor: c.borderSubtle }, bare && { borderRadius: 0, borderWidth: 0 }]}
        >
            {background ?? (player ? (
                <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} pointerEvents="none" />
            ) : src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory" /> : null)}
            {outro?.still ? <Image source={{ uri: outro.still }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} blurRadius={endCardOf(outro.creator.outro).blur ? 16 : 0} /> : null}
            <View
                style={{
                    position: 'absolute', width: CANVAS_W, height: CANVAS_H,
                    left: (width - CANVAS_W) / 2, top: (height - CANVAS_H) / 2,
                    transform: [{ scale }],
                }}
            >
                {outro
                    ? <EndCard creator={outro.creator} reelStyle={reelStyle} t={outro.t} playing={playing} />
                    : <ReelOverlay state={state} layers={layers} stamp={stamp} eventName={eventName} location={location} watermark={watermark} watermarkAt={watermarkAt} reelStyle={reelStyle} kit={kit} onMeasure={onMeasure} fadeAt={duration ? { t, end: duration } : undefined} counting={counting} captions={captions} captionColor={captionColor} />}
                {platform ? <PlatformMock platform={platform} hot={hot} /> : null}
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
