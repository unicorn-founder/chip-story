// components/hand/drafts-row.tsx
//
// The hand reel row on Events: every hand reel started and not deleted, newest
// first, as 9:16 tiles with the hook and where it stands — still reading,
// couldn't read, or when it was last edited. Tap to pick it up where it was
// left (the reading screen, the card fix-up or the editor); long-press to
// delete it with its copy of the clip.

import React from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { SectionLabel } from '@/components/cs/layout';
import { HAND_ROUTES, nextAfterCards } from '@/lib/hand/routes';
import { deleteDraft, layersOf, openDraft, useHandDrafts, type HandDraft } from '@/lib/hand/store';
import { frameUri } from '@/lib/hand/video';
import { cancelRead } from '@/lib/hand/read';
import { formatDate, formatTime, t } from '@/lib/i18n';

function when(ms: number | undefined): string {
    if (!ms) return '';
    const d = new Date(ms);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return t.hand.drafts.today(formatTime(d));
    return formatDate(d, { day: 'numeric', month: 'short' });
}

/** Picks a draft up where it was left: the reading screen, the card fix-up or the editor. */
export function openHandDraft(router: ReturnType<typeof useRouter>, d: HandDraft) {
    void Haptics.selectionAsync();
    openDraft(d.id);
    const reading = d.read.step !== 'done';
    router.push(reading ? HAND_ROUTES.reading : d.layers ? HAND_ROUTES.editor : nextAfterCards(d));
}

/** Long-press on a draft: delete it with its copy of the clip, after asking. One still reading has its read stopped too. */
export function confirmDeleteHandDraft(d: HandDraft) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const reading = d.read.step !== 'done' && d.read.step !== 'error';
    Alert.alert(t.hand.drafts.deleteTitle, t.hand.drafts.deleteBody, [
        { text: t.common.cancel, style: 'cancel' },
        { text: t.common.delete, style: 'destructive', onPress: () => (reading ? void cancelRead(d.id) : deleteDraft(d.id)) },
    ]);
}

export function HandDraftsRow({ title = t.hand.drafts.title, drafts: only }: { title?: string; drafts?: HandDraft[] } = {}) {
    const all = useHandDrafts();
    const drafts = only ?? all;
    const router = useRouter();
    if (!drafts.length) return null;

    const open = (d: HandDraft) => openHandDraft(router, d);
    const remove = confirmDeleteHandDraft;

    return (
        <View style={{ gap: 10 }}>
            <SectionLabel label={title} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginHorizontal: -20 }}>
                <View style={{ width: 10 }} />
                {drafts.map((d) => <DraftTile key={d.id} d={d} onPress={() => open(d)} onLongPress={() => remove(d)} />)}
                <View style={{ width: 10 }} />
            </ScrollView>
        </View>
    );
}

function DraftTile({ d, onPress, onLongPress }: { d: HandDraft; onPress: () => void; onLongPress: () => void }) {
    const { c } = useTheme();
    const thumb = d.frames ? frameUri(d.frames.dir, Math.floor(d.frames.count / 2)) : d.clip.thumbUri;
    const hook = layersOf(d).find((l) => l.kind === 'text');
    const step = d.read.step;
    const busy = step !== 'done' && step !== 'error';
    const status = busy ? t.hand.readingCards : step === 'error' ? t.hand.couldntRead : when(d.updatedAt);
    return (
        <Pressable onPress={onPress} onLongPress={onLongPress} style={{ width: 118, gap: 6 }}
            accessibilityRole="button" accessibilityLabel={t.hand.drafts.a11y(hook?.kind === 'text' ? hook.text : null, status)}>
            <View style={[s.tile, { backgroundColor: c.raised }]}>
                {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.18)' }]} />
                {hook?.kind === 'text' ? (
                    <View style={[s.hook, { backgroundColor: '#7C5CFF' }]}>
                        <Text style={s.hookText} numberOfLines={2}>{hook.text}</Text>
                    </View>
                ) : null}
                {busy ? <View style={s.state}><ActivityIndicator size="small" color="#FFFFFF" /></View> : null}
                {step === 'error' ? <View style={[s.state, { backgroundColor: c.negative }]}><Icon name="alert" size={14} color="#FFFFFF" /></View> : null}
            </View>
            <Text style={[s.status, { color: step === 'error' ? c.negative : c.textSecondary }]} numberOfLines={1}>{status}</Text>
        </Pressable>
    );
}

const s = StyleSheet.create({
    tile: { width: 118, aspectRatio: 9 / 16, borderRadius: radius.md, overflow: 'hidden', justifyContent: 'flex-start', alignItems: 'center' },
    hook: { marginTop: 12, marginHorizontal: 8, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
    hookText: { fontFamily: font.sansSemiBold, fontSize: 10, lineHeight: 12, color: '#FFFFFF', textAlign: 'center' },
    state: { position: 'absolute', right: 6, bottom: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
    status: { fontFamily: font.sansMedium, fontSize: 12 },
});
