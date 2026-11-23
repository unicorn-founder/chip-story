// app/replay/[id].tsx
//
// A table replay (Figma 339:308): the reel playing as the web studio and the
// export draw it (components/replay/reel-player.tsx), a scrubber marked with
// the streets, Review (coach notes, the reel stops on each street and ends on
// the verdict) or Story (just the action), and the edits that change how it
// looks and sounds — the table, the players' names, each moment's sound, the
// coach's notes (components/replay/edit-sheets.tsx). Edit hand goes back to
// Check the hand with this replay's hand; Export has the backend render the
// MP4 (lib/replay/api.ts exportReel), saves it to Photos and offers to post it.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { NavBar, StatePanel } from '@/components/cs/layout';
import { Segmented } from '@/components/cs/segmented';
import { ReelPlayer, type ReelPlayerHandle } from '@/components/replay/reel-player';
import { CoachSheet, LookSheet, NamesSheet, SoundsSheet, ExportedSheet } from '@/components/replay/edit-sheets';
import { VoiceSheet } from '@/components/hand/voice-sheet';
import { replayStory, withVoiceOver } from '@/lib/replay/voice';
import { coachTold, exportReel, type ExportStage } from '@/lib/replay/api';
import { setPendingHand } from '@/lib/replay/pending';
import { localProfile, renderProfile } from '@/lib/replay/profile';
import { REPLAY_ROUTES } from '@/lib/replay/routes';
import { deleteReplay, setReplayDoc, updateReplay, useReplay } from '@/lib/replay/store';
import { lookOf, replayLength, timelineOf, type ReplayDoc } from '@/lib/replay/web/replay';
import type { RenderProfile } from '@/lib/replay/web/render';
import { saveToPhotos, type Rendered } from '@/components/editor/export';
import { t as tr } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';

type Sheet = 'look' | 'names' | 'sounds' | 'coach' | 'voice' | null;

export default function ReplayRoute() {
    return (
        <AppThemeProvider>
            <Replay />
        </AppThemeProvider>
    );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Replay() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const { id } = useLocalSearchParams<{ id: string }>();
    const reel = useReplay(id);
    const copy = tr.replay.replay;

    const [profile, setProfile] = useState<RenderProfile>(localProfile);
    useEffect(() => { void renderProfile().then(setProfile).catch(() => undefined); }, []);

    const player = useRef<ReelPlayerHandle>(null);
    const [time, setTime] = useState(0);
    const [total, setTotal] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [sheet, setSheet] = useState<Sheet>(null);
    const [coaching, setCoaching] = useState(false);
    const [exporting, setExporting] = useState<ExportStage | null>(null);
    const [exported, setExported] = useState<Rendered | null>(null);
    /** The voice-over's script, kept while its sheet is closed. */
    const [script, setScript] = useState('');
    const abort = useRef<AbortController | null>(null);

    const replay = reel?.doc.replay ?? null;
    const draft = useMemo(() => (reel && replay ? { doc: reel.doc, clipDuration: replayLength(replay) } : null), [reel, replay]);
    const streets = useMemo(() => (replay ? timelineOf(replay).streets : []), [replay]);

    if (!reel || !replay || !draft) {
        return (
            <View style={[s.container, { paddingTop: insets.top + 4 }]}>
                <NavBar onBack={() => router.back()} />
                <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
                    <StatePanel title={copy.notFound} actionLabel={tr.replay.tell.title} onAction={() => router.replace(REPLAY_ROUTES.tell)} />
                </View>
            </View>
        );
    }

    const set = (next: ReplayDoc) => setReplayDoc(reel.id, next);
    const look = lookOf(replay);

    const toggle = () => {
        if (playing) { player.current?.pause(); setPlaying(false); }
        else { player.current?.play(); setPlaying(true); }
    };

    async function mode(m: ReplayDoc['mode']) {
        if (!replay) return;
        if (m === 'story' || replay.coach) { set({ ...replay, mode: m }); return; }
        // Review needs the coach's notes: asked for once, then it's a switch.
        setCoaching(true);
        try {
            const coach = await coachTold(replay.told);
            set({ ...replay, coach, mode: 'review' });
        } catch (e) {
            Alert.alert(tr.replay.coach.title, e instanceof Error ? e.message : tr.replay.coach.failed);
        } finally {
            setCoaching(false);
        }
    }

    async function runExport() {
        if (!reel || !replay) return;
        player.current?.pause();
        setPlaying(false);
        const ctl = new AbortController();
        abort.current = ctl;
        setExporting({ stage: 'prepare' });
        try {
            const { file } = await exportReel({ id: reel.id, doc: reel.doc, clipDuration: replayLength(replay), profile, onStage: setExporting, signal: ctl.signal });
            const rendered: Rendered = { uri: file, kind: 'video', w: 1080, h: 1920 };
            const saved = await saveToPhotos(rendered);
            if (!saved) Alert.alert(copy.export, copy.needsPhotos);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setExported(rendered);
        } catch (e) {
            if (!ctl.signal.aborted) Alert.alert(copy.export, e instanceof Error ? e.message : copy.exportFailed);
        } finally {
            abort.current = null;
            setExporting(null);
        }
    }

    const remove = () => Alert.alert(copy.delete, copy.deleteConfirm, [
        { text: tr.common.cancel, style: 'cancel' },
        { text: copy.delete, style: 'destructive', onPress: () => { deleteReplay(reel.id); router.back(); } },
    ]);

    // As big as fits between the header and the controls, at 9:16.
    const { width: W, height: H } = Dimensions.get('window');
    const playerH = Math.min((W - 64) * (16 / 9), H - insets.top - insets.bottom - 330);
    const playerW = playerH * (9 / 16);

    const chips: { key: Exclude<Sheet, null>; icon: IconName; label: string; on?: boolean }[] = [
        { key: 'look', icon: 'palette', label: tr.replay.replay.look, on: !!replay.look },
        { key: 'names', icon: 'users', label: tr.replay.replay.players, on: !!replay.names && Object.keys(replay.names).length > 0 },
        { key: 'sounds', icon: 'volume', label: tr.replay.replay.sounds, on: !!replay.sounds },
        { key: 'voice', icon: 'mic', label: tr.replay.replay.voice, on: reel.doc.layers.some((l) => l.sound?.role === 'voice') },
        ...(replay.coach ? [{ key: 'coach' as const, icon: 'sparkles' as IconName, label: tr.replay.replay.coach }] : []),
    ];

    return (
        <View style={[s.container, { paddingTop: insets.top + 4 }]}>
            <NavBar
                title={reel.title} subtitle={`${copy.kind.toUpperCase()} · ${clock(total || replayLength(replay))}`} onBack={() => router.back()}
                right={<IconButton icon="trash" onPress={remove} accessibilityLabel={copy.delete} />}
            />
            <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 110 }]} scrollEnabled={false}>
                <View style={[s.stage, { width: playerW, height: playerH }]}>
                    <ReelPlayer
                        ref={player} draft={draft} profile={profile} style={{ width: playerW, height: playerH }}
                        onReady={(len) => setTotal(len)} onTime={setTime} onEnded={() => setPlaying(false)}
                    />
                    <View style={s.saved}><Badge label={copy.saved} tone="positive" dot /></View>
                </View>

                <View style={s.playRow}>
                    <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={playing ? copy.pause : copy.play} style={s.play}>
                        <Icon name={playing ? 'pause' : 'play'} size={22} color="#FFFFFF" />
                    </Pressable>
                    <Scrubber
                        time={time} total={total || replayLength(replay)} streets={streets}
                        onSeek={(v) => { player.current?.seek(v); setTime(v); }}
                    />
                    <Text style={[t.numS, { color: c.textSecondary, width: 40, textAlign: 'right' }]}>{clock(time)}</Text>
                </View>

                <View>
                    <Segmented
                        options={[{ key: 'review', label: coaching ? tr.replay.replay.reviewing : tr.replay.replay.review }, { key: 'story', label: tr.replay.replay.story }]}
                        value={replay.mode} onChange={(m) => void mode(m)}
                    />
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
                    {chips.map((x) => (
                        <Pressable key={x.key} onPress={() => setSheet(x.key)} accessibilityRole="button" style={({ pressed }) => [s.chip, x.on && s.chipOn, pressed && { opacity: 0.8 }]}>
                            {x.key === 'look' ? <View style={[s.swatch, { backgroundColor: look.felt }]} /> : <Icon name={x.icon} size={14} color={x.on ? c.accentInk : c.textSecondary} />}
                            <Text style={[t.labelS, { color: x.on ? c.accentInk : c.textSecondary }]}>{x.label}</Text>
                        </Pressable>
                    ))}
                </ScrollView>
            </ScrollView>

            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                <Button
                    label={copy.editHand} variant="ghost" style={{ flex: 1 }}
                    onPress={() => { setPendingHand({ told: replay.told, eventId: reel.eventId, replayId: reel.id }); router.push(REPLAY_ROUTES.check); }}
                />
                <Button label={copy.export} icon="download" style={{ flex: 1.4 }} onPress={() => void runExport()} />
            </View>

            <LookSheet visible={sheet === 'look'} replay={replay} onChange={set} onClose={() => setSheet(null)} />
            <NamesSheet visible={sheet === 'names'} replay={replay} onChange={set} onClose={() => setSheet(null)} />
            <SoundsSheet visible={sheet === 'sounds'} replay={replay} onChange={set} onClose={() => setSheet(null)} />
            <CoachSheet visible={sheet === 'coach'} replay={replay} onChange={set} onClose={() => setSheet(null)} />
            <VoiceSheet
                visible={sheet === 'voice'} onClose={() => setSheet(null)}
                story={replayStory(reel.doc)} seconds={Math.max(1, replayLength(replay) - time)}
                script={script} onScript={setScript}
                onVoiceOver={async (v) => {
                    // Over the replay itself, never the end card after it.
                    updateReplay(reel.id, (r) => ({ ...r, doc: withVoiceOver(r.doc, v, time, replayLength(replay), copy.voice) }));
                    setSheet(null);
                }}
            />
            <ExportedSheet file={exported} onClose={() => setExported(null)} />

            <Modal visible={!!exporting} transparent animationType="fade">
                <View style={s.exportBack}>
                    <View style={s.exportCard}>
                        <ActivityIndicator color={c.accent} size="large" />
                        <Text style={t.titleM}>{copy.exporting}</Text>
                        <Text style={[t.bodyS, { color: c.textSecondary, textAlign: 'center' }]}>
                            {stageText(exporting)}
                        </Text>
                        <Text style={[t.caption, { color: c.textTertiary, textAlign: 'center' }]}>{copy.exportStays}</Text>
                        <Button label={tr.common.cancel} variant="ghost" size="sm" onPress={() => abort.current?.abort()} />
                    </View>
                </View>
            </Modal>
        </View>
    );
}

/** Where an export stands, in words. */
function stageText(e: ExportStage | null): string {
    const st = tr.replay.replay.stage;
    if (!e) return '';
    if (e.stage === 'encode') return typeof e.progress === 'number' ? st.encode(Math.round(e.progress * 100)) : st.prepare;
    return st[e.stage];
}

/** The time bar with the streets marked on it: drag or tap to move through the hand. */
function Scrubber({ time, total, streets, onSeek }: { time: number; total: number; streets: { street: string; t: number }[]; onSeek: (t: number) => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [width, setWidth] = useState(1);
    const live = useRef({ width, total, onSeek });
    live.current = { width, total, onSeek };
    const at = (x: number) => Math.max(0, Math.min(live.current.total, (x / Math.max(1, live.current.width)) * live.current.total));
    const pan = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => live.current.onSeek(at(e.nativeEvent.locationX)),
        onPanResponderMove: (e) => live.current.onSeek(at(e.nativeEvent.locationX)),
    })).current;
    const f = total > 0 ? Math.min(1, time / total) : 0;
    const label = (street: string) => (poker[street as 'preflop' | 'flop' | 'turn' | 'river'] ?? street).toUpperCase();
    return (
        <View style={{ flex: 1, gap: 6 }}>
            <View style={{ height: 14 }}>
                {streets.map((x) => {
                    const p = total > 0 ? x.t / total : 0;
                    return <Text key={x.street} style={[t.labelS, s.streetTick, { left: `${p * 100}%`, color: time >= x.t ? c.accentInk : c.textTertiary }]}>{label(x.street)}</Text>;
                })}
            </View>
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...pan.panHandlers} style={s.track} hitSlop={{ top: 12, bottom: 12 }}>
                <View style={[s.trackBar, { backgroundColor: c.segmentTrack }]} />
                <View style={[s.trackBar, { width: `${f * 100}%`, backgroundColor: c.accent }]} />
                <View style={[s.knob, { left: `${f * 100}%` }]} />
            </View>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    content: { alignItems: 'stretch', paddingHorizontal: 16, paddingTop: 6, gap: 14 },
    stage: { alignSelf: 'center', borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000' },
    saved: { position: 'absolute', top: 10, right: 10 },
    playRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    play: { width: 48, height: 48, borderRadius: 24, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    track: { height: 20, justifyContent: 'center' },
    trackBar: { position: 'absolute', left: 0, height: 4, borderRadius: 2, width: '100%' },
    knob: { position: 'absolute', width: 16, height: 16, borderRadius: 8, marginLeft: -8, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: c.accent },
    streetTick: { position: 'absolute', top: 0, fontSize: 9 },
    chips: { gap: 8, paddingVertical: 2 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.borderSubtle, backgroundColor: c.surface },
    chipOn: { borderColor: c.accent, backgroundColor: c.accentSoft },
    swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: 'rgba(0,0,0,0.15)' },
    footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle, backgroundColor: c.canvas },
    exportBack: { flex: 1, backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center', padding: 32 },
    exportCard: { width: '100%', backgroundColor: c.surface, borderRadius: radius.xl, padding: 24, alignItems: 'center', gap: 10 },
});
