// components/hand/preview-bar.tsx
//
// The hand editor's full-screen preview controls, under the reel: play/pause,
// the playhead to drag (the editor's Slider, with the time beside it) and
// Export. While an export runs in the background, Export gives way to its
// progress (BusyPill), so the reel can be watched while it's made.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { font } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { BusyPill, Slider, useEditorColors, type TopBarBusy } from '@/components/editor/chrome';
import { clock } from '@/lib/hand/timeline';
import { t as tr } from '@/lib/i18n';

/** The bar's height: the editor takes it off the preview's stage. */
export const PREVIEW_BAR_H = 56;

export function PreviewBar({ t, total, playing, onPlay, onSeek, onScrub, onExport, exportDisabled = false, busy }: {
    t: number; total: number; playing: boolean;
    onPlay: () => void;
    onSeek: (t: number) => void;
    /** A drag on the playhead starts (true) or ends (false). */
    onScrub: (scrubbing: boolean) => void;
    onExport: () => void;
    exportDisabled?: boolean;
    busy?: TopBarBusy | null;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    return (
        <View style={styles.bar}>
            <Pressable onPress={onPlay} hitSlop={12} style={styles.play} accessibilityRole="button" accessibilityLabel={playing ? tr.editor.chrome.pause : tr.editor.chrome.play}>
                <Icon name={playing ? 'pause' : 'play'} size={22} color={e.fg} />
            </Pressable>
            <View style={styles.track}>
                <Slider value={Math.min(t, total)} max={Math.max(total, 0.01)} step={0.01} format={clock} onChange={onSeek} onSlide={onScrub} />
            </View>
            {busy ? <BusyPill busy={busy} compact /> : (
                <Pressable onPress={onExport} disabled={exportDisabled} style={[styles.export, { backgroundColor: c.accent, opacity: exportDisabled ? 0.4 : 1 }]} accessibilityRole="button">
                    <Text style={styles.exportText}>{tr.editor.chrome.export}</Text>
                </Pressable>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { height: PREVIEW_BAR_H, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
    play: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
    track: { flex: 1 },
    export: { height: 32, paddingHorizontal: 14, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    exportText: { fontFamily: font.sansSemiBold, fontSize: 14, color: '#FFFFFF' },
});
