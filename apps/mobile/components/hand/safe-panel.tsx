// components/hand/safe-panel.tsx
//
// The reel editor's Safe area drawer: preview the reel under Instagram Reels,
// Instagram Stories or TikTok UI, pick the platforms the reel is checked for
// (remembered), and see which elements their UI would cover — tap one to
// select it, or move them all into the safe area at once.

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Panel, RoundTool, useEditorColors } from '@/components/editor/chrome';
import { PLATFORMS, togglePostingTo, type PlatformId } from '@/lib/hand/platforms';
import { t } from '@/lib/i18n';

export interface IssueRow { id: string; label: string; note: string }

const ICON = { 'ig-reels': 'film', 'ig-stories': 'image', tiktok: 'music' } as const;

export function SafePanel({ preview, onPreview, postingTo, issues, onSelect, onFixAll, onDone }: {
    preview: PlatformId | null;
    onPreview: (p: PlatformId | null) => void;
    postingTo: PlatformId[];
    issues: IssueRow[];
    onSelect: (id: string) => void;
    onFixAll: () => void;
    onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    return (
        <Panel tabs={[{ key: 'safe', label: t.hand.editor.panel.safe }]} tab="safe" onTab={() => {}} onDone={onDone}>
            <ScrollView contentContainerStyle={{ paddingTop: 10, gap: 12, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
                <View style={{ gap: 6 }}>
                    <Text style={[s.label, { color: e.muted }]}>{t.hand.safe.previewAs}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.round}>
                        <RoundTool icon="close" label={t.common.off} on={preview === null} onPress={() => onPreview(null)} />
                        {PLATFORMS.map((p) => <RoundTool key={p.id} icon={ICON[p.id]} label={p.short} on={preview === p.id} onPress={() => onPreview(p.id)} />)}
                    </ScrollView>
                </View>
                <View style={{ gap: 6 }}>
                    <Text style={[s.label, { color: e.muted }]}>{t.hand.safe.checkFor}</Text>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                        {PLATFORMS.map((p) => {
                            const on = postingTo.includes(p.id);
                            return (
                                <Pressable key={p.id} onPress={() => togglePostingTo(p.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                                    style={[s.chip, { backgroundColor: on ? c.accentSoft : e.track, borderColor: on ? c.accentInk : e.ring }]}>
                                    <Icon name={on ? 'check' : 'plus'} size={13} color={on ? c.accentInk : e.muted} />
                                    <Text style={[s.chipText, { color: on ? c.accentInk : e.fg }]}>{p.name}</Text>
                                </Pressable>
                            );
                        })}
                    </View>
                </View>
                {issues.length ? (
                    <View style={{ gap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Text style={[s.label, { color: c.amber }]}>{t.hand.safe.covered(issues.length)}</Text>
                            <Pressable onPress={onFixAll} hitSlop={8} accessibilityRole="button">
                                <Text style={[s.fix, { color: c.accentInk }]}>{t.hand.safe.moveAll}</Text>
                            </Pressable>
                        </View>
                        {issues.map((x) => (
                            <Pressable key={x.id} onPress={() => onSelect(x.id)} style={[s.issue, { backgroundColor: e.track }]} accessibilityRole="button">
                                <View style={[s.dot, { backgroundColor: c.amber }]} />
                                <Text style={[s.issueText, { color: e.fg }]} numberOfLines={1}>{x.label}</Text>
                                <Text style={[s.issueNote, { color: e.muted }]} numberOfLines={1}>{x.note}</Text>
                            </Pressable>
                        ))}
                    </View>
                ) : (
                    <View style={[s.issue, { backgroundColor: e.track }]}>
                        <Icon name="check" size={14} color={c.positive} />
                        <Text style={[s.issueText, { color: e.fg }]}>{t.hand.safe.nothing}</Text>
                    </View>
                )}
            </ScrollView>
        </Panel>
    );
}

const s = StyleSheet.create({
    label: { fontFamily: font.sansMedium, fontSize: 11, letterSpacing: 0.3 },
    round: { gap: 4, paddingRight: 8 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: radius.full, borderWidth: 1 },
    chipText: { fontFamily: font.sansMedium, fontSize: 13 },
    fix: { fontFamily: font.sansSemiBold, fontSize: 12 },
    issue: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.sm },
    dot: { width: 8, height: 8, borderRadius: 4 },
    issueText: { fontFamily: font.sansMedium, fontSize: 13, flexShrink: 1 },
    issueNote: { fontFamily: font.sans, fontSize: 12, flex: 1, textAlign: 'right' },
});
