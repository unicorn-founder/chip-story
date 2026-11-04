// components/hand/reel-tracks.tsx
//
// The reel editor's layer tracks, under the frame strip as in CapCut: one row
// per thing on the reel, each bar placed where it shows in the clip — the hook
// (whole clip), the streets (PRE · FLOP · TURN · RIVER), the betting actions,
// the stamp (from the moment the hand is decided) and the original sound.
// Tapping a bar selects it; the playhead runs through every row.

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { font } from '@/constants/design';
import { Icon, type IconName } from '@/components/cs/icon';

export type TrackKey = 'hook' | 'overlay' | 'streets' | 'action' | 'stamp' | 'audio';

export interface Track {
    key: TrackKey;
    icon: IconName;
    color: string;
    /** One bar, or several segments (the streets) or points (the actions). */
    parts: { t0: number; t1?: number; label: string }[];
}

const ROW_H = 26;
/** Same inset as the frame strip above, so bars line up with the clip. */
export const TRACK_INSET = 16;

export function ReelTracks({ tracks, duration, t, selected, onSelect }: {
    tracks: Track[]; duration: number; t: number; selected: TrackKey | null; onSelect: (key: TrackKey) => void;
}) {
    const [width, setWidth] = useState(0);
    const x = (time: number) => (duration > 0 ? Math.max(0, Math.min(width, (time / duration) * width)) : 0);

    return (
        <View style={{ paddingHorizontal: TRACK_INSET, gap: 5, paddingTop: 6 }}>
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 5 }}>
                {width > 0 ? tracks.map((tr) => {
                    const on = selected === tr.key;
                    return (
                        <Pressable key={tr.key} onPress={() => onSelect(tr.key)} style={{ height: ROW_H }} accessibilityRole="button" accessibilityLabel={`Select ${tr.key}`}>
                            {tr.parts.map((p, i) => {
                                if (p.t1 === undefined) {
                                    // A point in time (a bet, a call): a small pill.
                                    return (
                                        <View key={i} style={[s.point, { left: Math.min(width - 44, Math.max(0, x(p.t0) - 4)), backgroundColor: tr.color }, on && s.on]}>
                                            <Text style={s.pointText} numberOfLines={1}>{p.label}</Text>
                                        </View>
                                    );
                                }
                                // A short single bar (the stamp, shown for the last moment) keeps room for its
                                // label and stays inside the track, ending at its real end time.
                                const minW = tr.parts.length > 1 ? 18 : 64;
                                const w = Math.max(minW, x(p.t1) - x(p.t0) - (tr.parts.length > 1 ? 2 : 0));
                                const left = Math.min(x(p.t0), width - w);
                                return (
                                    <View key={i} style={[s.bar, { left, width: w, backgroundColor: tr.color, opacity: on ? 1 : 0.82 }, on && s.on]}>
                                        {i === 0 ? <Icon name={tr.icon} size={11} color="#FFFFFF" /> : null}
                                        <Text style={s.barText} numberOfLines={1}>{p.label}</Text>
                                    </View>
                                );
                            })}
                        </Pressable>
                    );
                }) : null}
                {width > 0 ? <View pointerEvents="none" style={[s.playhead, { left: x(t) }]} /> : null}
            </View>
        </View>
    );
}

const s = StyleSheet.create({
    bar: { position: 'absolute', top: 0, height: ROW_H, borderRadius: 5, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, overflow: 'hidden' },
    barText: { flexShrink: 1, fontFamily: font.sansMedium, fontSize: 10.5, color: '#FFFFFF' },
    point: { position: 'absolute', top: 3, height: ROW_H - 6, minWidth: 20, maxWidth: 44, paddingHorizontal: 5, borderRadius: 4, justifyContent: 'center' },
    pointText: { fontFamily: font.monoMedium, fontSize: 9, color: '#0A0A0A' },
    on: { borderWidth: 2, borderColor: '#FFFFFF' },
    playhead: { position: 'absolute', top: -4, bottom: -4, width: 2, marginLeft: -1, backgroundColor: '#FFFFFF', borderRadius: 1 },
});
