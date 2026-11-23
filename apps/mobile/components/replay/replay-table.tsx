// components/replay/replay-table.tsx
//
// A replay draft's table in the hand editor's preview, where a filmed hand's
// clip would play (components/hand/reel-preview.tsx `background`): the web's
// renderer drawing the table alone (lib/replay/draft.ts tableDoc) at the
// editor's playhead. The reel's own texts, stickers, subtitles and badge are
// the editor's overlay on top, and its sounds play from the editor, so the
// table here is silent and draws no badge or watermark of its own. Until the
// renderer has started (a few seconds the first time), the room's colour
// stands in for it.

import React, { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ReelPlayer } from '@/components/replay/reel-player';
import { localProfile } from '@/lib/replay/profile';
import { tableDoc } from '@/lib/replay/draft';
import { lookOf, replayLength, type ReplayDoc } from '@/lib/replay/web/replay';

export function ReplayTable({ replay, t }: { replay: ReplayDoc; t: number }) {
    const draft = useMemo(() => ({ doc: tableDoc(replay), clipDuration: replayLength(replay) }), [replay]);
    const profile = useMemo(() => ({ ...localProfile(), badgeOn: false }), []);
    const [ready, setReady] = useState(false);
    return (
        <View style={StyleSheet.absoluteFill}>
            <ReelPlayer draft={draft} profile={profile} time={t} style={StyleSheet.absoluteFill} onReady={() => setReady(true)} />
            {ready ? null : (
                <View style={[StyleSheet.absoluteFill, styles.starting, { backgroundColor: lookOf(replay).bg }]} pointerEvents="none">
                    <ActivityIndicator color="rgba(255,255,255,0.7)" />
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    starting: { alignItems: 'center', justifyContent: 'center' },
});
