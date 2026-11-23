// components/hand/drafts-row.tsx
//
// The hand reel row on Events: every hand reel started and not deleted, newest
// first, as 9:16 tiles with the hook and where it stands — still reading,
// couldn't read, or when it was last edited. Tap to pick it up where it was
// left (the reading screen, the card fix-up or the editor); long-press to
// delete it with its copy of the clip. Reels synced from the account show here
// too (lib/sync/reels.ts): a phone draft from elsewhere downloads its clip
// first, and a reel made on the web offers its export. Table replays (lib/
// replay/store.ts) sit among them, a tile in their felt's colour that opens
// the replay (app/replay/[id].tsx).

import React, { useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { SectionLabel } from '@/components/cs/layout';
import { HAND_ROUTES, nextAfterCards } from '@/lib/hand/routes';
import { deleteDraft, getDraft, layersOf, openDraft, useHandDrafts, type HandDraft } from '@/lib/hand/store';
import { exportUrl, prepareDraft } from '@/lib/sync/reels';
import { frameUri } from '@/lib/hand/video';
import { cancelRead } from '@/lib/hand/read';
import { formatDate, formatTime, t } from '@/lib/i18n';
import { deleteReplay, useReplays, type ReplayReel } from '@/lib/replay/store';
import { REPLAY_ROUTES } from '@/lib/replay/routes';
import { lookOf } from '@/lib/replay/web/replay';

function when(ms: number | undefined): string {
    if (!ms) return '';
    const d = new Date(ms);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return t.hand.drafts.today(formatTime(d));
    return formatDate(d, { day: 'numeric', month: 'short' });
}

// Drafts whose clip is being downloaded before they open.
const downloading = new Set<string>();
const downloadListeners = new Set<() => void>();
let downloadingNow: ReadonlySet<string> = new Set();
function setDownloading(id: string, on: boolean) {
    if (on) downloading.add(id); else downloading.delete(id);
    downloadingNow = new Set(downloading);
    downloadListeners.forEach((l) => l());
}
function useDownloading(): ReadonlySet<string> {
    return useSyncExternalStore((l) => { downloadListeners.add(l); return () => { downloadListeners.delete(l); }; }, () => downloadingNow, () => downloadingNow);
}

/** A reel made on the web: the phone can't edit it yet, but its export can be watched. */
function openWebReel(d: HandDraft) {
    const path = d.web?.exportPath;
    const watch = async () => {
        const url = path ? await exportUrl(path) : null;
        if (url) void Linking.openURL(url);
        else Alert.alert(t.hand.drafts.openFailed);
    };
    Alert.alert(t.hand.drafts.onWeb, t.hand.drafts.webBody, [
        ...(path ? [{ text: t.hand.drafts.watch, onPress: () => void watch() }] : []),
        { text: t.common.ok, style: 'cancel' as const },
    ]);
}

/** Picks a draft up where it was left: the reading screen, the card fix-up or the editor. */
export function openHandDraft(router: ReturnType<typeof useRouter>, d: HandDraft) {
    void Haptics.selectionAsync();
    if (d.origin === 'web') { openWebReel(d); return; }
    if (downloading.has(d.id)) return;
    void (async () => {
        try {
            await prepareDraft(d.id, () => setDownloading(d.id, true));
        } catch (e) {
            console.warn('[drafts] open', d.id, e);
            Alert.alert(t.hand.drafts.openFailed);
            return;
        } finally {
            setDownloading(d.id, false);
        }
        const cur = getDraft(d.id) ?? d;
        openDraft(cur.id);
        const reading = cur.read.step !== 'done';
        router.push(reading ? HAND_ROUTES.reading : cur.layers ? HAND_ROUTES.editor : nextAfterCards(cur));
    })();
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

/** Long-press on a replay: delete it, after asking. */
export function confirmDeleteReplay(r: ReplayReel) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(t.replay.replay.delete, t.replay.replay.deleteConfirm, [
        { text: t.common.cancel, style: 'cancel' },
        { text: t.common.delete, style: 'destructive', onPress: () => deleteReplay(r.id) },
    ]);
}

export function HandDraftsRow({ title = t.hand.drafts.title, drafts: only }: { title?: string; drafts?: HandDraft[] } = {}) {
    const all = useHandDrafts();
    const replays = useReplays();
    const drafts = only ?? all;
    const router = useRouter();
    // Given a list, the caller chose what shows; otherwise every replay sits among the drafts, newest first.
    const items: ({ kind: 'draft'; d: HandDraft; at: number } | { kind: 'replay'; r: ReplayReel; at: number })[] = [
        ...drafts.map((d) => ({ kind: 'draft' as const, d, at: d.updatedAt ?? 0 })),
        ...(only ? [] : replays.map((r) => ({ kind: 'replay' as const, r, at: r.updatedAt }))),
    ].sort((a, b) => b.at - a.at);
    if (!items.length) return null;

    const open = (d: HandDraft) => openHandDraft(router, d);
    const remove = confirmDeleteHandDraft;

    return (
        <View style={{ gap: 10 }}>
            <SectionLabel label={title} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginHorizontal: -20 }}>
                <View style={{ width: 10 }} />
                {items.map((x) => (x.kind === 'draft'
                    ? <DraftTile key={x.d.id} d={x.d} onPress={() => open(x.d)} onLongPress={() => remove(x.d)} />
                    : <ReplayTile key={x.r.id} r={x.r} onPress={() => { void Haptics.selectionAsync(); router.push(REPLAY_ROUTES.replay(x.r.id)); }} onLongPress={() => confirmDeleteReplay(x.r)} />))}
                <View style={{ width: 10 }} />
            </ScrollView>
        </View>
    );
}

/** A table replay: its felt's colour, a table drawn small, the hook. */
function ReplayTile({ r, onPress, onLongPress }: { r: ReplayReel; onPress: () => void; onLongPress: () => void }) {
    const { c } = useTheme();
    const replay = r.doc.replay;
    const look = replay ? lookOf(replay) : null;
    const hook = r.doc.layers.find((l) => l.id === r.doc.hookId)?.text ?? r.title;
    const status = `${t.replay.replay.kind} · ${when(r.updatedAt)}`;
    return (
        <Pressable onPress={onPress} onLongPress={onLongPress} style={{ width: 118, gap: 6 }} accessibilityRole="button" accessibilityLabel={`${hook}, ${status}`}>
            <View style={[s.tile, { backgroundColor: look?.bg ?? '#0C0C16' }]}>
                <View style={[s.felt, { backgroundColor: look?.felt ?? '#7658FA', borderColor: look?.rail ?? '#0B0B0E' }]} />
                <View style={[s.hook, { backgroundColor: '#7C5CFF' }]}>
                    <Text style={s.hookText} numberOfLines={2}>{hook}</Text>
                </View>
                <View style={[s.state, { backgroundColor: 'rgba(0,0,0,0.45)' }]}><Icon name="spade" size={12} color="#FFFFFF" /></View>
            </View>
            <Text style={[s.status, { color: c.textSecondary }]} numberOfLines={1}>{status}</Text>
        </Pressable>
    );
}

function DraftTile({ d, onPress, onLongPress }: { d: HandDraft; onPress: () => void; onLongPress: () => void }) {
    const { c } = useTheme();
    const fetching = useDownloading().has(d.id);
    const thumb = d.frames ? frameUri(d.frames.dir, Math.floor(d.frames.count / 2)) : d.clip.thumbUri;
    const hook = layersOf(d).find((l) => l.kind === 'text');
    const step = d.read.step;
    const busy = (step !== 'done' && step !== 'error') || fetching;
    const status = fetching ? t.hand.drafts.downloading : step !== 'done' && step !== 'error' ? t.hand.readingCards : step === 'error' ? t.hand.couldntRead
        : d.origin === 'web' ? t.hand.drafts.onWeb : when(d.updatedAt);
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
    felt: { position: 'absolute', top: 58, width: 64, height: 120, borderRadius: 32, borderWidth: 5 },
    hook: { marginTop: 12, marginHorizontal: 8, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
    hookText: { fontFamily: font.sansSemiBold, fontSize: 10, lineHeight: 12, color: '#FFFFFF', textAlign: 'center' },
    state: { position: 'absolute', right: 6, bottom: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
    status: { fontFamily: font.sansMedium, fontSize: 12 },
});
