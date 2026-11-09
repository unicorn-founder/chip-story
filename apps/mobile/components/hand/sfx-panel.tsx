// components/hand/sfx-panel.tsx
//
// The reel editor's Sound FX drawer (Audio → Sound FX): the reel's style kit's
// own sounds first, when it has some, then the bundled effects (lib/hand/sfx.ts)
// by group. Tap one to hear it, + to put it on the reel at the playhead, where
// it gets its own track to trim and move like any sound.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Panel, useEditorColors } from '@/components/editor/chrome';
import { SOUND_EFFECTS, SOUND_GROUPS, type SoundChoice } from '@/lib/hand/sfx';
import { formatNumber, t } from '@/lib/i18n';

export function SfxPanel({ onAdd, onDone, style }: {
    /** Awaited: the row shows a spinner until the editor has added it. */
    onAdd: (fx: SoundChoice) => Promise<void>;
    onDone: () => void;
    /** The reel's style kit's sounds, listed first under its name. */
    style?: { name: string; sounds: SoundChoice[] };
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const player = useAudioPlayer(null);
    const status = useAudioPlayerStatus(player);
    const [hearing, setHearing] = useState<string | null>(null);
    const [adding, setAdding] = useState<string | null>(null);

    // The preview ends with the sound.
    useEffect(() => { if (status.didJustFinish) setHearing(null); }, [status.didJustFinish]);

    const hear = (fx: SoundChoice) => {
        void Haptics.selectionAsync();
        if (hearing === fx.id) { player.pause(); setHearing(null); return; }
        player.replace(fx.source);
        player.play();
        setHearing(fx.id);
    };
    const add = async (fx: SoundChoice) => {
        if (adding) return;
        player.pause();
        setHearing(null);
        setAdding(fx.id);
        try { await onAdd(fx); } finally { setAdding(null); }
    };

    return (
        <Panel tabs={[{ key: 'sfx', label: t.hand.editor.panel.sfx }]} tab="sfx" onTab={() => {}} onDone={onDone}>
            <ScrollView contentContainerStyle={{ paddingTop: 8, paddingBottom: 12, gap: 6 }} showsVerticalScrollIndicator={false}>
                <Text style={[s.hint, { color: e.muted }]}>{t.hand.sfx.hint}</Text>
                {[
                    ...(style?.sounds.length ? [{ key: 'style', label: style.name, sounds: style.sounds }] : []),
                    ...SOUND_GROUPS.map((g) => ({ key: g.key, label: g.label, sounds: SOUND_EFFECTS.filter((fx) => fx.group === g.key && !fx.variant) as SoundChoice[] })),
                ].map((g) => (
                <View key={g.key} style={{ gap: 6 }}>
                <Text style={[s.group, { color: e.muted }]}>{g.label}</Text>
                <View style={s.grid}>
                    {g.sounds.map((fx) => {
                        const on = hearing === fx.id;
                        return (
                            <Pressable key={fx.id} onPress={() => hear(fx)} accessibilityRole="button" accessibilityLabel={t.hand.sfx.listen(fx.name)}
                                style={[s.row, { backgroundColor: on ? c.accentSoft : e.track, borderColor: on ? c.accentInk : 'transparent' }]}>
                                <Icon name={on ? 'pause' : fx.icon} size={16} color={on ? c.accentInk : e.fg} />
                                <View style={{ flex: 1 }}>
                                    <Text style={[s.name, { color: e.fg }]} numberOfLines={1}>{fx.name}</Text>
                                    <Text style={[s.length, { color: e.muted }]}>{`${formatNumber(fx.length, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`}</Text>
                                </View>
                                <Pressable onPress={() => void add(fx)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t.hand.sfx.add(fx.name)}
                                    style={[s.add, { backgroundColor: c.accent }]}>
                                    {adding === fx.id ? <ActivityIndicator size="small" color={c.onAccent} /> : <Icon name="plus" size={14} color={c.onAccent} />}
                                </Pressable>
                            </Pressable>
                        );
                    })}
                </View>
                </View>
                ))}
            </ScrollView>
        </Panel>
    );
}

const s = StyleSheet.create({
    hint: { fontFamily: font.sans, fontSize: 12 },
    group: { fontFamily: font.sansSemiBold, fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 8 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    row: {
        width: '48.8%', flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 11, paddingRight: 7, paddingVertical: 7,
        borderRadius: radius.sm, borderWidth: 1.5,
    },
    name: { fontFamily: font.sansMedium, fontSize: 13 },
    length: { fontFamily: font.monoMedium, fontSize: 10 },
    add: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
