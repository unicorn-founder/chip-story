// app/hand/editor.tsx
//
// Hand reel — the editor (Figma 53:481 "confirm & tune" for an all-in runout,
// 66:2946 for a hand with betting): the preview with the overlay, the streets
// and action timeline (drag a line or dot to nudge it), the cards (tap to
// fix), the action summary, and Hook / Voice / Stamp. Export renders one
// transparent PNG per overlay state, composites them onto the clip with
// ffmpeg-kit, saves the reel to Photos and opens "Ready to post" (61:1083).
//
// Opened while the read is still running, it shows the progress and fills in
// as the result lands.

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Modal, PixelRatio, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { captureRef } from 'react-native-view-shot';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, Divider, SectionLabel, SheetGrabber, StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { CardPickerSheet } from '@/components/hand/card-picker-sheet';
import { ReadySheet } from '@/components/hand/ready-sheet';
import { CANVAS_H, CANVAS_W, ReelOverlay } from '@/components/hand/reel-overlay';
import { ReelPreview, frameAt } from '@/components/hand/reel-preview';
import { TimelineStrip, type TimelineMarker } from '@/components/hand/timeline-strip';
import { HAND_ROUTES } from '@/lib/hand/routes';
import { startRead } from '@/lib/hand/read';
import { compositeAndSave, exportDir, saveStill, type ExportedReel } from '@/lib/hand/export';
import {
    actionSummary, buildStates, clock, hookSuggestions, madeHand, stateAt, STAMP_LABEL, type OverlayState,
} from '@/lib/hand/timeline';
import {
    getHandDraft, problemSlots, setSlot, slotCard, slotTitle, updateHandDraft, useHandDraft, usedCards, withDefaultReveals,
    type HandDraft, type Slot, type StampKind,
} from '@/lib/hand/store';
import { REEL_H, REEL_W, type OverlayLayer } from '@/lib/hand/video';

export default function HandEditorRoute() {
    return (
        <AppThemeProvider>
            <HandEditor />
        </AppThemeProvider>
    );
}

type Sheet = 'hook' | 'voice' | 'stamp' | null;

/** What the hidden export canvas is drawing right now. */
interface ExportJob {
    states: OverlayState[];
    index: number;
    hook: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    /** Set for the still fallback: the frame under the overlay. */
    background: string | null;
}

type ExportPhase = 'render' | 'compose' | 'save';
const PHASE_LABEL: Record<ExportPhase, string> = {
    render: 'Drawing the overlay',
    compose: 'Putting it on the video',
    save: 'Saving to Photos',
};

const STAMPS: StampKind[] = ['none', 'win', 'eliminated', 'win-eliminated', 'doubled', 'bad-beat', 'cooler'];

/** view-shot sizes in points on iOS (rendered at screen scale) and pixels on Android. */
const shotSize = () => (Platform.OS === 'ios'
    ? { width: REEL_W / PixelRatio.get(), height: REEL_H / PixelRatio.get() }
    : { width: REEL_W, height: REEL_H });

const nextPaint = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));

function subtitle(d: HandDraft): string {
    const at = d.clip.createdAt ? new Date(d.clip.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null;
    const len = d.clip.duration ? `${d.clip.duration < 20 ? d.clip.duration.toFixed(1) : Math.round(d.clip.duration)} s` : null;
    const head = d.kind === 'allin' && d.actions.length === 0 ? 'All-in' : null;
    return [head, at, len, d.clipStartsOnFlop && d.kind === 'betting' ? 'from the flop' : null].filter(Boolean).join(' · ');
}

function HandEditor() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const d = useHandDraft();
    const [time, setTime] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [scrollable, setScrollable] = useState(true);
    const [sheet, setSheet] = useState<Sheet>(null);
    const [slot, setSlotOpen] = useState<Slot | null>(null);
    const [phase, setPhase] = useState<{ step: ExportPhase; progress: number } | null>(null);
    const [job, setJob] = useState<ExportJob | null>(null);
    const [exported, setExported] = useState<ExportedReel | null>(null);
    const [ready, setReady] = useState(false);
    const canvas = useRef<View>(null);
    const fps = d?.frames?.fps ?? 6;
    const duration = d?.clip.duration ?? 0;
    const readDone = d?.read.step === 'done';
    const reading0 = d ? d.read.step !== 'done' && d.read.step !== 'error' : true;
    const id = d?.id;

    // Preview playback: step through the sampled frames at their own rate; it
    // stops by itself at the end of the clip.
    const running = playing && time < duration;
    useEffect(() => {
        if (!running) return;
        const timer = setInterval(() => setTime((x) => Math.min(duration, x + 1 / fps)), 1000 / fps);
        return () => clearInterval(timer);
    }, [running, fps, duration]);

    const states = d ? buildStates(d) : [];
    const suggestions = d ? hookSuggestions(d, states, madeHand(d)) : [];

    // Pick the first hook suggestion once the cards are in, until the user chooses.
    const firstHook = suggestions[0] ?? null;
    useEffect(() => {
        if (id && readDone && firstHook) updateHandDraft((x) => (x.hook === null ? { ...x, hook: firstHook } : x), id);
    }, [id, readDone, firstHook]);

    // Known board cards with no reveal time get one, so they show and can be dragged.
    const boardKey = d?.board.join() ?? '';
    useEffect(() => {
        if (id && !reading0) updateHandDraft(withDefaultReveals, id);
    }, [id, reading0, boardKey]);

    if (!d) {
        return (
            <View style={[s.container, { justifyContent: 'center' }]}>
                <StatePanel title="No hand in progress" body="Pick a clip to make a hand reel." actionLabel="Pick a clip" onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const draft = d;
    const state = stateAt(states, time);
    const hook = draft.hook || null;
    const unsure = problemSlots(draft).length;
    const reading = draft.read.step !== 'done' && draft.read.step !== 'error';
    const previewW = Math.min(200, Math.round(width * 0.48));

    const markers: TimelineMarker[] = [
        ...(!draft.clipStartsOnFlop ? [{ id: 'pre', t: 0, kind: 'street' as const, label: 'PRE', fixed: true }] : []),
        ...(['flop', 'turn', 'river'] as const).flatMap((st) => (draft.reveals[st] !== null ? [{ id: st, t: draft.reveals[st]!, kind: 'street' as const, label: st.toUpperCase() }] : [])),
        ...(draft.kind === 'betting' && draft.farShownAt !== null && draft.farShownAt > (draft.reveals.flop ?? 0) ? [{ id: 'show', t: draft.farShownAt, kind: 'street' as const, label: 'SHOW' }] : []),
        ...draft.actions.map((a, i) => ({ id: `a${i}`, t: a.t ?? 0, kind: 'action' as const })),
    ];

    function nudge(mid: string, at: number) {
        updateHandDraft((x) => {
            if (mid === 'show') return { ...x, farShownAt: at };
            if (mid.startsWith('a')) {
                const i = Number(mid.slice(1));
                return { ...x, actions: x.actions.map((a, k) => (k === i ? { ...a, t: at } : a)) };
            }
            // Streets keep their order: the turn cannot move before the flop.
            const r = { ...x.reveals };
            const key = mid as 'flop' | 'turn' | 'river';
            const lo = key === 'turn' ? r.flop ?? 0 : key === 'river' ? r.turn ?? r.flop ?? 0 : 0;
            const hi = key === 'flop' ? r.turn ?? x.clip.duration : key === 'turn' ? r.river ?? x.clip.duration : x.clip.duration;
            r[key] = Math.max(lo + 0.1, Math.min(hi - 0.1, at));
            return { ...x, reveals: r };
        }, draft.id);
        setTime(at);
    }

    async function runExport(still = false) {
        const cur = getHandDraft();
        if (!cur || phase) return;
        setPlaying(false);
        const all = buildStates(cur);
        const base: Omit<ExportJob, 'index' | 'states'> = {
            hook: cur.hook || null,
            eventName: cur.event?.name ?? null,
            location: cur.event?.location ?? null,
            watermark: cur.watermark,
            background: null,
        };
        try {
            setPhase({ step: 'render', progress: 0 });
            const dir = await exportDir(cur.id);
            if (still) {
                const last = all[all.length - 1];
                setJob({ ...base, states: [last], index: 0, background: frameAt(cur.frames, last.t0 + 0.2) ?? cur.clip.thumbUri ?? null });
                await nextPaint();
                // Give the background frame time to decode before the capture.
                await new Promise((r) => setTimeout(r, 400));
                const uri = await captureRef(canvas, { format: 'jpg', quality: 0.92, ...shotSize(), result: 'tmpfile' });
                setPhase({ step: 'save', progress: 1 });
                await saveStill(uri);
                setExported({ uri, poster: uri });
                setReady(true);
                return;
            }
            const layers: OverlayLayer[] = [];
            for (let i = 0; i < all.length; i++) {
                setJob({ ...base, states: all, index: i });
                await nextPaint();
                const uri = await captureRef(canvas, { format: 'png', ...shotSize(), result: 'tmpfile' });
                layers.push({ uri, from: all[i].t0, to: all[i].t1 });
                setPhase({ step: 'render', progress: (i + 1) / all.length });
            }
            setJob(null);
            const out = await compositeAndSave(cur.clip.uri, layers, dir, (p) => setPhase({ step: p, progress: p === 'save' ? 0.95 : 0.6 }));
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setExported(out);
            setReady(true);
        } catch (e) {
            const message = e instanceof Error ? e.message : 'Something went wrong.';
            Alert.alert(still ? 'Could not save' : 'Could not make the video', still ? message : `${message.slice(0, 240)}\n\nYou can save a still of the final moment instead.`,
                still ? [{ text: 'OK' }] : [{ text: 'Cancel', style: 'cancel' }, { text: 'Save a still', onPress: () => setTimeout(() => void runExport(true), 300) }]);
        } finally {
            setJob(null);
            setPhase(null);
        }
    }

    const slotView = (sl: Slot) => {
        const code = slotCard(draft, sl);
        const flagged = problemSlots(draft).some((p) => JSON.stringify(p) === JSON.stringify(sl));
        return (
            <PlayingCard
                key={JSON.stringify(sl)}
                code={code}
                size="s"
                tone={reading ? 'pending' : 'needed'}
                flagged={!!code && flagged}
                onPress={reading ? undefined : () => setSlotOpen(sl)}
            />
        );
    };

    return (
        <View style={[s.container, { paddingTop: insets.top + 4 }]}>
            {/* The export canvas: on-screen (view-shot needs a laid-out view) but under everything else. */}
            {job ? (
                <View ref={canvas} collapsable={false} style={s.canvas}>
                    {job.background ? <Image source={{ uri: job.background }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                    <ReelOverlay state={job.states[job.index]} hook={job.hook} eventName={job.eventName} location={job.location} watermark={job.watermark} />
                </View>
            ) : null}

            <View style={[StyleSheet.absoluteFill, { backgroundColor: c.canvas }]} />
            <View style={s.header}>
                <View style={s.headerSide}>
                    <IconButton icon="close" onPress={() => router.dismissAll()} accessibilityLabel="Close" />
                </View>
                <View style={{ flex: 1, alignItems: 'center', gap: 1 }}>
                    <Text style={t.titleM} numberOfLines={1}>Hand reel</Text>
                    <Text style={[t.numS, { color: c.textTertiary }]} numberOfLines={1}>{subtitle(draft)}</Text>
                </View>
                <View style={[s.headerSide, { alignItems: 'flex-end' }]}>
                    <Button label="Export" size="sm" onPress={() => void runExport()} disabled={reading || !!phase} style={{ alignSelf: 'flex-end' }} />
                </View>
            </View>
            <ScrollView scrollEnabled={scrollable} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 32 }]}>
                <ReelPreview
                    width={previewW}
                    frames={draft.frames}
                    fallbackUri={draft.clip.thumbUri}
                    t={time}
                    state={state}
                    hook={hook}
                    eventName={draft.event?.name ?? null}
                    location={draft.event?.location ?? null}
                    watermark={draft.watermark}
                    playing={running}
                    onTogglePlay={() => {
                        if (running) { setPlaying(false); return; }
                        if (time >= duration - 0.05) setTime(0);
                        setPlaying(true);
                    }}
                />

                {reading || draft.read.step === 'error' ? (
                    <Card style={s.banner}>
                        <Icon name={draft.read.step === 'error' ? 'alert' : 'clock'} size={18} color={draft.read.step === 'error' ? c.negative : c.accentInk} />
                        <Text style={[t.bodyS, { flex: 1, color: c.textSecondary }]}>
                            {draft.read.step === 'error' ? `The read failed: ${draft.read.error}` : 'Still reading the cards — they fill in here when it’s done.'}
                        </Text>
                        {draft.read.step === 'error' ? <Button label="Retry" size="sm" variant="secondary" onPress={() => startRead(draft.id)} /> : null}
                    </Card>
                ) : null}

                <View style={{ gap: 8 }}>
                    <View style={s.between}>
                        <Text style={[t.overline, { color: c.textTertiary }]}>{draft.kind === 'betting' ? 'Streets & action · drag to nudge' : 'Streets · drag to nudge'}</Text>
                        <Text style={[t.numS, { color: c.textSecondary }]}>{clock(time)} / {clock(duration)}</Text>
                    </View>
                    <TimelineStrip
                        duration={duration || 1}
                        t={time}
                        frames={draft.frames}
                        markers={markers}
                        onScrub={(x) => { setPlaying(false); setTime(x); }}
                        onMove={nudge}
                        onDragging={(on) => setScrollable(!on)}
                    />
                </View>

                <Card style={s.cardsBox}>
                    <View style={s.between}>
                        <SectionLabel label="Cards · tap to fix" />
                        {unsure ? (
                            <View style={s.flag}><Icon name="alert" size={14} color={c.amber} /><Text style={[t.labelS, { color: c.amber }]}>{unsure} card{unsure === 1 ? '' : 's'} to check</Text></View>
                        ) : draft.farShownAt !== null && draft.farShownAt > 1 ? (
                            <View style={s.flag}><Icon name="eye" size={14} color={c.textTertiary} /><Text style={[t.labelS, { color: c.textTertiary }]}>Opponent shown at {clock(draft.farShownAt)}</Text></View>
                        ) : null}
                    </View>
                    <View style={s.cardGroups}>
                        {draft.players.map((p, seat) => (
                            <View key={seat} style={{ gap: 6 }}>
                                <Text style={[t.labelS, { color: c.textSecondary }]} numberOfLines={1}>{p.me ? 'Me' : seat === 1 && p.name === 'Opponent' ? 'Opponent' : p.name}</Text>
                                <CardRow gap={4}>
                                    {p.unknown ? (
                                        <Pressable onPress={() => setSlotOpen({ kind: 'player', seat, index: 0 })} style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel="Unknown hand, tap to pick">
                                            <PlayingCard code={null} size="s" tone="back" /><PlayingCard code={null} size="s" tone="back" />
                                        </Pressable>
                                    ) : [0, 1].map((index) => slotView({ kind: 'player', seat, index }))}
                                </CardRow>
                            </View>
                        ))}
                        <View style={{ gap: 6 }}>
                            <Text style={[t.labelS, { color: c.textSecondary }]}>Board</Text>
                            <CardRow gap={4}>{[0, 1, 2, 3, 4].map((index) => slotView({ kind: 'board', index }))}</CardRow>
                        </View>
                    </View>
                </Card>

                <Card style={s.action}>
                    <Text style={[t.overline, { color: c.textTertiary }]}>Action</Text>
                    <Text style={[t.bodyM, { flex: 1 }]} numberOfLines={3}>
                        {draft.actions.length ? actionSummary(draft) : draft.kind === 'allin' ? 'All-in · runout only' : 'No betting added yet'}
                    </Text>
                    <Pressable
                        onPress={() => router.push(draft.actions.length || draft.players.every((p) => p.stack) ? HAND_ROUTES.betting : HAND_ROUTES.players)}
                        hitSlop={10}
                        accessibilityRole="button"
                    >
                        <Text style={[t.labelM, { color: c.accentInk }]}>{draft.actions.length ? 'Edit' : 'Add'}</Text>
                    </Pressable>
                </Card>

                <Card>
                    <SettingRow label="Hook" value={hook ?? 'None'} onPress={() => setSheet('hook')} />
                    <Divider />
                    <SettingRow label="Voice" value="Original sound" onPress={() => setSheet('voice')} />
                    <Divider />
                    <SettingRow label="Stamp" value={STAMP_LABEL[draft.stamp]} onPress={() => setSheet('stamp')} />
                </Card>
            </ScrollView>

            <CardPickerSheet
                visible={!!slot}
                title={slot ? slotTitle(draft, slot) : ''}
                initial={slot ? slotCard(draft, slot) : null}
                used={usedCards(draft)}
                nextLabel="Done"
                onPick={(card) => { if (slot) updateHandDraft((x) => setSlot(x, slot, card), draft.id); setSlotOpen(null); }}
                onClose={() => setSlotOpen(null)}
                extra={slot?.kind === 'player' && !draft.players[slot.seat]?.me ? (
                    <Pressable
                        onPress={() => {
                            const seat = slot.seat;
                            updateHandDraft((x) => ({ ...x, players: x.players.map((p, i) => (i === seat ? { ...p, unknown: true, cards: [null, null], sure: [false, false] } : p)) }), draft.id);
                            setSlotOpen(null);
                        }}
                        hitSlop={8}
                    >
                        <Text style={[t.labelM, { color: c.accentInk }]}>Mucked? Mark this hand unknown</Text>
                    </Pressable>
                ) : null}
            />

            <OptionSheet
                visible={sheet === 'hook'}
                title="Hook"
                subtitle="The line at the top of the reel. Written from this hand."
                options={[...suggestions, ...(hook && !suggestions.includes(hook) ? [hook] : []), 'None'].map((h) => ({ key: h, label: h }))}
                selected={hook ?? 'None'}
                onSelect={(k) => { updateHandDraft((x) => ({ ...x, hook: k === 'None' ? '' : k }), draft.id); setSheet(null); }}
                onClose={() => setSheet(null)}
                custom={(text) => updateHandDraft((x) => ({ ...x, hook: text }), draft.id)}
            />
            <OptionSheet
                visible={sheet === 'voice'}
                title="Voice"
                options={[{ key: 'original', label: 'Original sound' }, { key: 'ai', label: 'AI voiceover', badge: 'Soon', disabled: true }]}
                selected="original"
                onSelect={() => setSheet(null)}
                onClose={() => setSheet(null)}
            />
            <OptionSheet
                visible={sheet === 'stamp'}
                title="Stamp"
                subtitle="Shown over the overlay once the hand is decided."
                options={STAMPS.map((k) => ({ key: k, label: STAMP_LABEL[k] }))}
                selected={draft.stamp}
                onSelect={(k) => { updateHandDraft((x) => ({ ...x, stamp: k as StampKind }), draft.id); setSheet(null); }}
                onClose={() => setSheet(null)}
            />

            <Modal visible={!!phase} transparent animationType="fade">
                <View style={[s.busy, { backgroundColor: c.overlay }]}>
                    <View style={s.busyCard}>
                        <Text style={t.titleM}>{phase ? PHASE_LABEL[phase.step] : ''}</Text>
                        <View style={s.bar}><View style={[s.barFill, { width: `${Math.round((phase?.progress ?? 0) * 100)}%` }]} /></View>
                        <Text style={[t.bodyS, { color: c.textTertiary }]}>Keep the app open — it’s all on your phone.</Text>
                    </View>
                </View>
            </Modal>

            <ReadySheet
                visible={ready}
                videoUri={exported?.uri.endsWith('.mp4') ? exported.uri : null}
                posterUri={exported?.poster ?? null}
                watermark={draft.watermark}
                onToggleWatermark={() => {
                    updateHandDraft((x) => ({ ...x, watermark: !x.watermark }), draft.id);
                    setReady(false);
                    // Re-render with the new setting; the draft is read fresh inside.
                    setTimeout(() => void runExport(), 350);
                }}
                onClose={() => setReady(false)}
            />
        </View>
    );
}

function SettingRow({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
    const { c, t } = useTheme();
    return (
        <Pressable onPress={onPress} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 54 }, pressed && { backgroundColor: c.raised }]} accessibilityRole="button">
            <Text style={[t.bodyM, { width: 64, color: c.textSecondary }]}>{label}</Text>
            <Text style={[t.labelM, { flex: 1 }]} numberOfLines={1}>{value}</Text>
            <Icon name="chevron-right" size={18} color={c.textTertiary} />
        </Pressable>
    );
}

function OptionSheet({ visible, title, subtitle: sub, options, selected, onSelect, onClose, custom }: {
    visible: boolean;
    title: string;
    subtitle?: string;
    options: { key: string; label: string; badge?: string; disabled?: boolean }[];
    selected: string;
    onSelect: (key: string) => void;
    onClose: () => void;
    /** Free-text entry (the hook). */
    custom?: (text: string) => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [text, setText] = useState('');
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={{ flex: 1, justifyContent: 'flex-end' }}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel="Close" />
                <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
                    <SheetGrabber />
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View style={{ flex: 1, gap: 2 }}>
                            <Text style={t.titleL}>{title}</Text>
                            {sub ? <Text style={[t.bodyS, { color: c.textSecondary }]}>{sub}</Text> : null}
                        </View>
                        <IconButton icon="close" variant="plain" onPress={onClose} accessibilityLabel="Close" />
                    </View>
                    <Card>
                        {options.map((o, i) => (
                            <React.Fragment key={o.key}>
                                {i > 0 ? <Divider /> : null}
                                <Pressable
                                    disabled={o.disabled}
                                    onPress={() => { void Haptics.selectionAsync(); onSelect(o.key); }}
                                    style={({ pressed }) => [s.option, o.disabled && { opacity: 0.5 }, pressed && { backgroundColor: c.raised }]}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: o.key === selected, disabled: o.disabled }}
                                >
                                    <Text style={[t.bodyM, { flex: 1 }]} numberOfLines={2}>{o.label}</Text>
                                    {o.badge ? <Badge label={o.badge} tone="neutral" /> : null}
                                    {o.key === selected ? <Icon name="check" size={18} color={c.accentInk} /> : null}
                                </Pressable>
                            </React.Fragment>
                        ))}
                    </Card>
                    {custom ? (
                        <View style={s.customRow}>
                            <TextInput
                                value={text}
                                onChangeText={setText}
                                placeholder="Write your own"
                                placeholderTextColor={c.textTertiary}
                                maxLength={48}
                                style={[t.bodyM, { flex: 1, padding: 0 }]}
                                returnKeyType="done"
                                onSubmitEditing={() => { if (text.trim()) { custom(text.trim()); onClose(); } }}
                            />
                            <Pressable onPress={() => { if (text.trim()) { custom(text.trim()); onClose(); } }} hitSlop={8} disabled={!text.trim()}>
                                <Text style={[t.labelM, { color: text.trim() ? c.accentInk : c.textTertiary }]}>Use</Text>
                            </Pressable>
                        </View>
                    ) : null}
                </View>
            </View>
        </Modal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    canvas: { position: 'absolute', left: 0, top: 0, width: CANVAS_W, height: CANVAS_H, backgroundColor: 'transparent' },
    header: { height: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, zIndex: 1 },
    headerSide: { width: 96 },
    content: { paddingHorizontal: 20, paddingTop: 8, gap: 16 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    banner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
    cardsBox: { padding: 14, gap: 12 },
    flag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    cardGroups: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 12 },
    action: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
    sheet: {
        backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20, gap: 14,
    },
    option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, minHeight: 52 },
    customRow: {
        flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 52,
        borderRadius: radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    busy: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
    busyCard: { alignSelf: 'stretch', gap: 12, padding: 20, borderRadius: radius.lg, backgroundColor: c.raised },
    bar: { height: 6, borderRadius: 3, backgroundColor: c.surface, overflow: 'hidden' },
    barFill: { height: 6, borderRadius: 3, backgroundColor: c.accent },
});
