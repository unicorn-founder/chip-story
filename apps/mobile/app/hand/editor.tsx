// app/hand/editor.tsx
//
// Hand reel — the editor, laid out like the story editor and CapCut
// (components/editor/chrome.tsx): the reel preview on a black stage, a
// playback row (fullscreen · time · play · undo/redo), the clip as a frame
// strip with the street lines you drag to nudge, and a track per thing on the
// reel — hook, streets, action, stamp, original sound. Tapping a bar selects
// it and swaps in the clip toolbar; Cards, Hook, Stamp and Audio open as
// panels. Export renders one transparent PNG per overlay state, composites
// them onto the clip with ffmpeg-kit, saves the reel to Photos and opens
// "Ready to post" (Figma 61:1083).
//
// Opened while the read is still running, it shows the progress and fills in
// as the result lands.

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Modal, PixelRatio, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { captureRef } from 'react-native-view-shot';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { DarkTheme, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { CardPickerSheet } from '@/components/hand/card-picker-sheet';
import { ReadySheet } from '@/components/hand/ready-sheet';
import { CANVAS_H, CANVAS_W, ReelOverlay } from '@/components/hand/reel-overlay';
import { ReelPreview, frameAt } from '@/components/hand/reel-preview';
import { TimelineStrip, type TimelineMarker } from '@/components/hand/timeline-strip';
import { ReelTracks, TRACK_INSET, type Track, type TrackKey } from '@/components/hand/reel-tracks';
import { PartHandle } from '@/components/hand/reel-handles';
import { StylePanel, type StyleTab } from '@/components/hand/style-panel';
import type { ReelStyle } from '@/lib/hand/style';
import type { OverlayPart, PartRect } from '@/components/hand/reel-overlay';
import { Panel, PlaybackRow, RoundTool, STAGE, Toolbar, TopBar, type ToolItem } from '@/components/editor/chrome';
import { HAND_ROUTES } from '@/lib/hand/routes';
import { startRead } from '@/lib/hand/read';
import { compositeAndSave, exportDir, saveStill, type ExportedReel } from '@/lib/hand/export';
import {
    actionSummary, buildStates, clock, hookSuggestions, madeHand, stateAt, STAMP_LABEL, type OverlayState,
} from '@/lib/hand/timeline';
import {
    DEFAULT_LAYOUT, getHandDraft, layoutOf, styleOf, problemSlots, setSlot, slotCard, slotTitle, updateHandDraft, useHandDraft, usedCards, withDefaultReveals,
    type HandDraft, type OverlayStyle, type Placement, type ReelLayout, type Slot, type StampKind,
} from '@/lib/hand/store';
import type { ActionType } from '@/lib/hand/hand';
import { REEL_H, REEL_W, type OverlayLayer } from '@/lib/hand/video';

export default function HandEditorRoute() {
    return (
        <DarkTheme screen>
            <HandEditor />
        </DarkTheme>
    );
}

type PanelKey = 'cards' | 'overlay' | 'hook' | 'stamp' | 'audio' | 'style';

/** What the hidden export canvas is drawing right now. */
interface ExportJob {
    states: OverlayState[];
    index: number;
    hook: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    layout: ReelLayout;
    style: ReelStyle;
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
const ACTION_SHORT: Record<ActionType, string> = { post: 'P', check: 'X', bet: 'B', call: 'C', raise: 'R', allin: 'AI', fold: 'F' };
const HISTORY = 50;
const TOP_H = 52;
const PLAYBACK_H = 40;
/** Frame strip, tracks and toolbar, or a panel: one height, so the preview never jumps. */
const BOTTOM_H = 268;

/** view-shot sizes in points on iOS (rendered at screen scale) and pixels on Android. */
const shotSize = () => (Platform.OS === 'ios'
    ? { width: REEL_W / PixelRatio.get(), height: REEL_H / PixelRatio.get() }
    : { width: REEL_W, height: REEL_H });

const nextPaint = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));

function HandEditor() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width: SW, height: SH } = useWindowDimensions();
    const { c, t } = useTheme();
    const d = useHandDraft();
    const [time, setTime] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [selected, setSelected] = useState<TrackKey | null>(null);
    const [panel, setPanel] = useState<PanelKey | null>(null);
    const [styleTab, setStyleTab] = useState<StyleTab>('presets');
    const [preview, setPreview] = useState(false);
    const [slot, setSlotOpen] = useState<Slot | null>(null);
    const [customHook, setCustomHook] = useState('');
    const [kb, setKb] = useState(0);
    const [phase, setPhase] = useState<{ step: ExportPhase; progress: number } | null>(null);
    const [job, setJob] = useState<ExportJob | null>(null);
    const [exported, setExported] = useState<ExportedReel | null>(null);
    const [ready, setReady] = useState(false);
    // Where the hook and overlay boxes measure, and a placement being dragged right now.
    const [rects, setRects] = useState<Partial<Record<OverlayPart, PartRect>>>({});
    const [dragging, setDragging] = useState<{ part: OverlayPart; place: Placement } | null>(null);
    // Undo/redo over the draft. Drags record one step when they end.
    const past = useRef<HandDraft[]>([]);
    const future = useRef<HandDraft[]>([]);
    const dragStart = useRef<HandDraft | null>(null);
    const [, setTick] = useState(0);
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

    useEffect(() => {
        const a = Keyboard.addListener('keyboardWillShow', (e) => setKb(e.endCoordinates.height));
        const b = Keyboard.addListener('keyboardWillHide', () => setKb(0));
        return () => { a.remove(); b.remove(); };
    }, []);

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
            <View style={[styles.screen, { justifyContent: 'center' }]}>
                <StatePanel title="No hand in progress" body="Pick a clip to make a hand reel." actionLabel="Pick a clip" onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const draft = d;
    const state = stateAt(states, time);
    const hook = draft.hook || null;
    const unsure = problemSlots(draft).length;
    const reading = draft.read.step !== 'done' && draft.read.step !== 'error';

    /** A user edit: one undo step. */
    function edit(fn: (x: HandDraft) => HandDraft) {
        const cur = getHandDraft();
        if (!cur) return;
        past.current = [...past.current.slice(-(HISTORY - 1)), cur];
        future.current = [];
        setTick((n) => n + 1);
        updateHandDraft(fn, cur.id);
    }

    function travel(dir: 'undo' | 'redo') {
        const cur = getHandDraft();
        const from = dir === 'undo' ? past.current : future.current;
        const to = dir === 'undo' ? future.current : past.current;
        const target = from.pop();
        if (!cur || !target) return;
        to.push(cur);
        void Haptics.selectionAsync();
        updateHandDraft(() => target, cur.id);
        setTick((n) => n + 1);
    }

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

    /** Brackets a drag (timeline nudge, style slider): whatever changed becomes one undo step. */
    function recordDrag(on: boolean) {
        if (on) { dragStart.current = getHandDraft(); return; }
        // A scrub changes nothing; a nudge becomes one undo step.
        const before = dragStart.current;
        dragStart.current = null;
        if (before && before !== getHandDraft()) {
            past.current = [...past.current.slice(-(HISTORY - 1)), before];
            future.current = [];
            setTick((n) => n + 1);
        }
    }

    function togglePlay() {
        if (running) { setPlaying(false); return; }
        if (time >= duration - 0.05) setTime(0);
        setPlaying(true);
    }

    async function runExport(still = false) {
        const cur = getHandDraft();
        if (!cur || phase) return;
        setPlaying(false);
        setSelected(null);
        setPanel(null);
        const all = buildStates(cur);
        const base: Omit<ExportJob, 'index' | 'states'> = {
            hook: cur.hook || null,
            eventName: cur.event?.name ?? null,
            location: cur.event?.location ?? null,
            watermark: cur.watermark,
            layout: layoutOf(cur),
            style: styleOf(cur),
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

    // ── Tracks ─────────────────────────────────────────────────────────
    const end = duration || 1;
    const streetPoints = [
        ...(!draft.clipStartsOnFlop ? [{ label: 'PRE', t: 0 }] : []),
        ...(['flop', 'turn', 'river'] as const).flatMap((st) => (draft.reveals[st] !== null ? [{ label: st.toUpperCase(), t: draft.reveals[st]! }] : [])),
    ].sort((a, b) => a.t - b.t);
    if (streetPoints.length) streetPoints[0] = { ...streetPoints[0], t: 0 };
    const stampFrom = states.length ? states[states.length - 1].t0 : end * 0.8;
    const saved = layoutOf(draft);
    const reelStyle = styleOf(draft);
    const overlayKey = saved.overlay === 'strip' ? 'strip' : 'card';
    // The layout on screen: the saved one, with the part under the finger where it is now.
    const layout: ReelLayout = dragging
        ? dragging.part === 'hook' ? { ...saved, hook: dragging.place } : { ...saved, [overlayKey]: dragging.place }
        : saved;

    /** `live`: mid-drag, no undo step of its own (recordDrag makes the drag one). */
    function setLayout(fn: (l: ReelLayout) => ReelLayout, live = false) {
        if (live) updateHandDraft((x) => ({ ...x, layout: fn(layoutOf(x)) }), draft.id);
        else edit((x) => ({ ...x, layout: fn(layoutOf(x)) }));
    }
    function place(part: OverlayPart, p: Placement, live = false) {
        setLayout((l) => (part === 'hook' ? { ...l, hook: p } : { ...l, [l.overlay === 'strip' ? 'strip' : 'card']: p }), live);
    }
    function setOverlay(style: OverlayStyle) {
        void Haptics.selectionAsync();
        setLayout((l) => ({ ...l, overlay: style }));
        if (style === 'none' && selected === 'overlay') setSelected(null);
    }

    const tracks: Track[] = [
        ...(hook ? [{ key: 'hook' as const, icon: 'type' as const, color: '#7C5CFF', parts: [{ t0: 0, t1: end, label: hook }] }] : []),
        ...(saved.overlay !== 'none' ? [{ key: 'overlay' as const, icon: 'layers' as const, color: '#5D3BE7', parts: [{ t0: 0, t1: end, label: saved.overlay === 'strip' ? 'Runout strip' : 'Runout card' }] }] : []),
        ...(streetPoints.length ? [{
            key: 'streets' as const, icon: 'spade' as const, color: '#3A4DB8',
            parts: streetPoints.map((p, i) => ({ t0: p.t, t1: streetPoints[i + 1]?.t ?? end, label: p.label })),
        }] : []),
        ...(draft.actions.length ? [{
            key: 'action' as const, icon: 'zap' as const, color: '#F5A524',
            parts: draft.actions.map((a) => ({ t0: a.t ?? 0, label: ACTION_SHORT[a.type] })),
        }] : []),
        ...(draft.stamp !== 'none' ? [{ key: 'stamp' as const, icon: 'trophy' as const, color: '#E5484D', parts: [{ t0: stampFrom, t1: end, label: STAMP_LABEL[draft.stamp] }] }] : []),
        { key: 'audio', icon: 'volume', color: '#14A3B8', parts: [{ t0: 0, t1: end, label: 'Original sound' }] },
    ];

    function select(key: TrackKey) {
        void Haptics.selectionAsync();
        setPanel(null);
        setSelected((cur) => (cur === key ? null : key));
    }

    function openPanel(key: PanelKey) {
        setSelected(null);
        setPanel(key);
    }

    function openStyle(t: StyleTab) {
        setStyleTab(t);
        openPanel('style');
    }

    function goToAction() {
        router.push(draft.actions.length || draft.players.every((p) => p.stack) ? HAND_ROUTES.betting : HAND_ROUTES.players);
    }

    const tools: ToolItem[] = [
        { key: 'cards', label: unsure ? `Cards · ${unsure}` : 'Cards', icon: 'spade', active: panel === 'cards', disabled: reading },
        { key: 'style', label: 'Style', icon: 'palette', active: panel === 'style' },
        { key: 'overlay', label: 'Overlay', icon: 'layers', active: panel === 'overlay' },
        { key: 'action', label: 'Action', icon: 'zap', disabled: reading },
        { key: 'hook', label: 'Hook', icon: 'type', active: panel === 'hook' },
        { key: 'stamp', label: 'Stamp', icon: 'trophy', active: panel === 'stamp' },
        { key: 'audio', label: 'Audio', icon: 'volume', active: panel === 'audio' },
    ];
    const clipTools: Record<TrackKey, ToolItem[]> = {
        hook: [
            { key: 'edit-hook', label: 'Edit', icon: 'pencil' },
            { key: 'style-hook', label: 'Style', icon: 'palette' },
            { key: 'reset-hook', label: 'Reset', icon: 'rotate' },
            { key: 'delete-hook', label: 'Delete', icon: 'trash', danger: true },
        ],
        overlay: [
            { key: 'style-overlay-look', label: 'Style', icon: 'palette' },
            { key: 'style-overlay', label: saved.overlay === 'strip' ? 'Card' : 'Strip', icon: 'layers' },
            { key: 'reset-overlay', label: 'Reset', icon: 'rotate' },
            { key: 'delete-overlay', label: 'Delete', icon: 'trash', danger: true },
        ],
        streets: [{ key: 'cards', label: 'Cards', icon: 'spade' }],
        action: [{ key: 'action', label: 'Edit', icon: 'pencil' }],
        stamp: [{ key: 'stamp', label: 'Change', icon: 'trophy' }, { key: 'style-stamp', label: 'Style', icon: 'palette' }, { key: 'delete-stamp', label: 'Delete', icon: 'trash', danger: true }],
        audio: [{ key: 'audio', label: 'Voice', icon: 'volume' }],
    };

    function onTool(key: string) {
        void Haptics.selectionAsync();
        if (key === 'action') return goToAction();
        if (key === 'style') return openStyle(selected === 'hook' ? 'hook' : selected === 'stamp' ? 'stamp' : selected === 'overlay' ? 'overlay' : 'presets');
        if (key === 'style-hook') return openStyle('hook');
        if (key === 'style-overlay-look') return openStyle('overlay');
        if (key === 'style-stamp') return openStyle('stamp');
        if (key === 'edit-hook') return openPanel('hook');
        if (key === 'delete-hook') { edit((x) => ({ ...x, hook: '' })); setSelected(null); return; }
        if (key === 'delete-stamp') { edit((x) => ({ ...x, stamp: 'none' })); setSelected(null); return; }
        if (key === 'reset-hook') return place('hook', DEFAULT_LAYOUT.hook);
        if (key === 'reset-overlay') return place('overlay', DEFAULT_LAYOUT[overlayKey]);
        if (key === 'style-overlay') return setOverlay(saved.overlay === 'strip' ? 'card' : 'strip');
        if (key === 'delete-overlay') return setOverlay('none');
        if (key === 'cards' || key === 'overlay' || key === 'hook' || key === 'stamp' || key === 'audio') openPanel(key);
    }

    // ── Layout ─────────────────────────────────────────────────────────
    const bottomSafe = Math.max(insets.bottom, 8);
    const stageH = preview ? SH - insets.top - bottomSafe : SH - insets.top - TOP_H - PLAYBACK_H - BOTTOM_H - bottomSafe;
    const previewW = Math.min(SW, Math.floor((stageH * 9) / 16));

    const reel = (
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
            onTogglePlay={preview ? () => setPreview(false) : () => { if (selected) setSelected(null); else togglePlay(); }}
            bare
            layout={layout}
            reelStyle={reelStyle}
            onMeasure={(part, r) => setRects((x) => (sameRect(x[part], r) ? x : { ...x, [part]: r }))}
        >
            {preview ? null : (
                <>
                    {hook ? (
                        <PartHandle
                            place={layout.hook} rect={rects.hook ?? null} k={previewW / CANVAS_W} label="hook"
                            selected={selected === 'hook'}
                            onSelect={() => select('hook')}
                            onMove={(p) => { setPlaying(false); setDragging({ part: 'hook', place: p }); }}
                            onEnd={(p) => { setDragging(null); place('hook', p); setSelected('hook'); }}
                            onRemove={() => { edit((x) => ({ ...x, hook: '' })); setSelected(null); }}
                        />
                    ) : null}
                    {state && saved.overlay !== 'none' ? (
                        <PartHandle
                            place={layout[overlayKey]} rect={rects.overlay ?? null} k={previewW / CANVAS_W} label="runout overlay"
                            selected={selected === 'overlay'}
                            onSelect={() => select('overlay')}
                            onMove={(p) => { setPlaying(false); setDragging({ part: 'overlay', place: p }); }}
                            onEnd={(p) => { setDragging(null); place('overlay', p); setSelected('overlay'); }}
                            onRemove={() => setOverlay('none')}
                        />
                    ) : null}
                </>
            )}
        </ReelPreview>
    );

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
        <View style={[styles.screen, { paddingTop: insets.top }]}>
            {/* The export canvas: on-screen (view-shot needs a laid-out view) but under everything else. */}
            {job ? (
                <View ref={canvas} collapsable={false} style={styles.canvas}>
                    {job.background ? <Image source={{ uri: job.background }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                    <ReelOverlay state={job.states[job.index]} hook={job.hook} eventName={job.eventName} location={job.location} watermark={job.watermark} layout={job.layout} reelStyle={job.style} />
                </View>
            ) : null}
            <View style={[StyleSheet.absoluteFill, { backgroundColor: STAGE }]} />

            {preview ? (
                <View style={styles.stage}>{reel}</View>
            ) : (
                <>
                    <TopBar onClose={() => router.dismissAll()} onExport={() => void runExport()} exportDisabled={reading || !!phase} />
                    <View style={styles.stage}>{reel}</View>
                    <PlaybackRow
                        label={`${clock(time)} / ${clock(duration)}`}
                        playing={running}
                        onPlay={togglePlay}
                        canUndo={past.current.length > 0}
                        canRedo={future.current.length > 0}
                        onUndo={() => travel('undo')}
                        onRedo={() => travel('redo')}
                        onFullscreen={() => { setPlaying(false); setPreview(true); }}
                    />

                    <View style={{ height: BOTTOM_H, marginBottom: bottomSafe, transform: [{ translateY: kb ? -(kb - bottomSafe) : 0 }] }}>
                        {panel === 'style' ? (
                            <StylePanel
                                tab={styleTab}
                                onTab={setStyleTab}
                                onDone={() => { Keyboard.dismiss(); setPanel(null); }}
                                style={reelStyle}
                                onStyle={(fn, live) => (live
                                    ? updateHandDraft((x) => ({ ...x, style: fn(styleOf(x)) }), draft.id)
                                    : edit((x) => ({ ...x, style: fn(styleOf(x)) })))}
                                overlay={saved.overlay}
                                onOverlay={setOverlay}
                                hookSize={saved.hook.scale}
                                overlaySize={saved[overlayKey].scale}
                                onSize={(part, z, live) => place(part, { ...(part === 'hook' ? saved.hook : saved[overlayKey]), scale: z }, live)}
                                onSlide={recordDrag}
                            />
                        ) : panel ? (
                            <HandPanel
                                panel={panel}
                                onDone={() => { Keyboard.dismiss(); setPanel(null); }}
                                draft={draft}
                                reading={reading}
                                unsure={unsure}
                                slotView={slotView}
                                onUnknown={(seat) => setSlotOpen({ kind: 'player', seat, index: 0 })}
                                overlay={saved.overlay}
                                onOverlay={setOverlay}
                                hook={hook}
                                suggestions={suggestions}
                                onHook={(h) => edit((x) => ({ ...x, hook: h }))}
                                customHook={customHook}
                                setCustomHook={setCustomHook}
                                onStamp={(k) => edit((x) => ({ ...x, stamp: k }))}
                            />
                        ) : (
                            <View style={{ flex: 1, backgroundColor: '#0E0E12' }}>
                                {reading || draft.read.step === 'error' ? (
                                    <View style={styles.banner}>
                                        <Icon name={draft.read.step === 'error' ? 'alert' : 'clock'} size={14} color={draft.read.step === 'error' ? c.negative : c.accentInk} />
                                        <Text style={styles.bannerText} numberOfLines={1}>
                                            {draft.read.step === 'error' ? `The read failed: ${draft.read.error}` : 'Still reading the cards — they fill in when it’s done'}
                                        </Text>
                                        {draft.read.step === 'error' ? (
                                            <Pressable onPress={() => startRead(draft.id)} hitSlop={8}><Text style={[styles.bannerText, { color: c.accentInk }]}>Retry</Text></Pressable>
                                        ) : null}
                                    </View>
                                ) : null}
                                <View style={{ paddingHorizontal: TRACK_INSET, paddingTop: 4 }}>
                                    <TimelineStrip
                                        duration={duration || 1}
                                        t={time}
                                        frames={draft.frames}
                                        markers={markers}
                                        onScrub={(x) => { setPlaying(false); setTime(x); }}
                                        onMove={nudge}
                                        onDragging={recordDrag}
                                    />
                                </View>
                                <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
                                    <ReelTracks tracks={tracks} duration={end} t={time} selected={selected} onSelect={select} />
                                </ScrollView>
                                {selected
                                    ? <Toolbar items={clipTools[selected]} onPress={onTool} onBack={() => setSelected(null)} />
                                    : <Toolbar items={tools} onPress={onTool} />}
                            </View>
                        )}
                    </View>
                </>
            )}

            <CardPickerSheet
                visible={!!slot}
                title={slot ? slotTitle(draft, slot) : ''}
                initial={slot ? slotCard(draft, slot) : null}
                used={usedCards(draft)}
                nextLabel="Done"
                onPick={(card) => { if (slot) edit((x) => setSlot(x, slot, card)); setSlotOpen(null); }}
                onClose={() => setSlotOpen(null)}
                extra={slot?.kind === 'player' && !draft.players[slot.seat]?.me ? (
                    <Pressable
                        onPress={() => {
                            const seat = slot.seat;
                            edit((x) => ({ ...x, players: x.players.map((p, i) => (i === seat ? { ...p, unknown: true, cards: [null, null], sure: [false, false] } : p)) }));
                            setSlotOpen(null);
                        }}
                        hitSlop={8}
                    >
                        <Text style={[t.labelM, { color: c.accentInk }]}>Mucked? Mark this hand unknown</Text>
                    </Pressable>
                ) : null}
            />

            <Modal visible={!!phase} transparent animationType="fade">
                <View style={[styles.busy, { backgroundColor: c.overlay }]}>
                    <View style={[styles.busyCard, { backgroundColor: c.raised }]}>
                        <Text style={t.titleM}>{phase ? PHASE_LABEL[phase.step] : ''}</Text>
                        <View style={[styles.bar, { backgroundColor: c.surface }]}><View style={[styles.barFill, { backgroundColor: c.accent, width: `${Math.round((phase?.progress ?? 0) * 100)}%` }]} /></View>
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

/** Cards, Hook, Stamp and Audio as CapCut-style drawers in the bottom area. */
function HandPanel({ panel, onDone, draft, reading, unsure, slotView, onUnknown, overlay, onOverlay, hook, suggestions, onHook, customHook, setCustomHook, onStamp }: {
    panel: PanelKey; onDone: () => void;
    draft: HandDraft; reading: boolean; unsure: number;
    slotView: (s: Slot) => React.ReactNode; onUnknown: (seat: number) => void;
    overlay: OverlayStyle; onOverlay: (s: OverlayStyle) => void;
    hook: string | null; suggestions: string[]; onHook: (h: string) => void;
    customHook: string; setCustomHook: (s: string) => void;
    onStamp: (k: StampKind) => void;
}) {
    const { c } = useTheme();
    const tab = { cards: 'Cards', overlay: 'Overlay', hook: 'Hook', stamp: 'Stamp', audio: 'Audio', style: 'Style' }[panel];
    const hookOptions = [...suggestions, ...(hook && !suggestions.includes(hook) ? [hook] : [])];
    const useCustom = () => { if (customHook.trim()) { onHook(customHook.trim()); setCustomHook(''); Keyboard.dismiss(); } };

    return (
        <Panel tabs={[{ key: panel, label: tab }]} tab={panel} onTab={() => {}} onDone={onDone}>
            {panel === 'cards' ? (
                <ScrollView contentContainerStyle={{ paddingTop: 14, gap: 12 }} showsVerticalScrollIndicator={false}>
                    {unsure ? (
                        <View style={styles.flag}><Icon name="alert" size={13} color={c.amber} /><Text style={[styles.hint, { color: c.amber }]}>{`${unsure} card${unsure === 1 ? '' : 's'} to check — tap to fix`}</Text></View>
                    ) : <Text style={styles.hint}>{reading ? 'Still reading the cards' : 'Tap a card to fix it. Equity updates by itself.'}</Text>}
                    <View style={styles.cardGroups}>
                        {draft.players.map((p, seat) => (
                            <View key={seat} style={{ gap: 6 }}>
                                <Text style={styles.cardLabel} numberOfLines={1}>{p.me ? 'Me' : seat === 1 && p.name === 'Opponent' ? 'Opponent' : p.name}</Text>
                                <CardRow gap={4}>
                                    {p.unknown ? (
                                        <Pressable onPress={() => onUnknown(seat)} style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel="Unknown hand, tap to pick">
                                            <PlayingCard code={null} size="s" tone="back" /><PlayingCard code={null} size="s" tone="back" />
                                        </Pressable>
                                    ) : [0, 1].map((index) => slotView({ kind: 'player', seat, index }))}
                                </CardRow>
                            </View>
                        ))}
                        <View style={{ gap: 6 }}>
                            <Text style={styles.cardLabel}>Board</Text>
                            <CardRow gap={4}>{[0, 1, 2, 3, 4].map((index) => slotView({ kind: 'board', index }))}</CardRow>
                        </View>
                    </View>
                    {draft.actions.length ? <Text style={styles.hint} numberOfLines={2}>{actionSummary(draft)}</Text> : null}
                </ScrollView>
            ) : null}

            {panel === 'hook' ? (
                <ScrollView contentContainerStyle={{ paddingTop: 12, gap: 8 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {[...hookOptions, 'None'].map((h) => {
                            const on = h === 'None' ? !hook : h === hook;
                            return (
                                <Pressable key={h} onPress={() => { void Haptics.selectionAsync(); onHook(h === 'None' ? '' : h); }}
                                    style={[styles.chip, { backgroundColor: on ? c.accent : '#24242E' }]}>
                                    <Text style={styles.chipText} numberOfLines={1}>{h}</Text>
                                </Pressable>
                            );
                        })}
                    </View>
                    <View style={styles.customRow}>
                        <TextInput
                            value={customHook}
                            onChangeText={setCustomHook}
                            placeholder="Write your own"
                            placeholderTextColor="rgba(255,255,255,0.4)"
                            maxLength={48}
                            selectionColor={c.accentInk}
                            style={styles.customInput}
                            returnKeyType="done"
                            onSubmitEditing={useCustom}
                        />
                        <Pressable onPress={useCustom} hitSlop={8} disabled={!customHook.trim()}>
                            <Text style={[styles.chipText, { color: customHook.trim() ? c.accentInk : 'rgba(255,255,255,0.3)' }]}>Use</Text>
                        </Pressable>
                    </View>
                </ScrollView>
            ) : null}

            {panel === 'overlay' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roundRow}>
                    <RoundTool icon="layers" label="Card" on={overlay === 'card'} onPress={() => onOverlay('card')} />
                    <RoundTool icon="minus" label="Strip" on={overlay === 'strip'} onPress={() => onOverlay('strip')} />
                    <RoundTool icon="close" label="None" on={overlay === 'none'} onPress={() => onOverlay('none')} />
                </ScrollView>
            ) : null}

            {panel === 'stamp' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roundRow}>
                    {STAMPS.map((k) => (
                        <RoundTool key={k} icon={k === 'none' ? 'close' : k === 'eliminated' || k === 'bad-beat' ? 'skull' : 'trophy'}
                            label={k === 'none' ? 'None' : STAMP_LABEL[k].toLowerCase().replace(/^./, (m) => m.toUpperCase())}
                            on={draft.stamp === k} onPress={() => onStamp(k)} />
                    ))}
                </ScrollView>
            ) : null}

            {panel === 'audio' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roundRow}>
                    <RoundTool icon="volume" label="Original" on onPress={() => {}} />
                    <RoundTool icon="sparkles" label="AI voice · soon" on={false} onPress={() => {}} disabled />
                </ScrollView>
            ) : null}
        </Panel>
    );
}

function sameRect(a: PartRect | undefined, b: PartRect): boolean {
    return !!a && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: STAGE },
    canvas: { position: 'absolute', left: 0, top: 0, width: CANVAS_W, height: CANVAS_H, backgroundColor: 'transparent' },
    stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    banner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: TRACK_INSET, paddingTop: 8 },
    bannerText: { flexShrink: 1, fontFamily: font.sans, fontSize: 12, color: 'rgba(255,255,255,0.7)' },
    flag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    hint: { fontFamily: font.sans, fontSize: 12, color: 'rgba(255,255,255,0.55)' },
    cardGroups: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 12 },
    cardLabel: { fontFamily: font.sansMedium, fontSize: 12, color: 'rgba(255,255,255,0.7)' },
    chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.full, justifyContent: 'center', maxWidth: '100%' },
    chipText: { fontFamily: font.sansMedium, fontSize: 13, color: '#FFFFFF' },
    customRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: '#1C1C24' },
    customInput: { flex: 1, padding: 0, fontFamily: font.sans, fontSize: 14, color: '#FFFFFF' },
    roundRow: { flexDirection: 'row', gap: 4, paddingTop: 18, paddingRight: 8 },
    busy: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
    busyCard: { alignSelf: 'stretch', gap: 12, padding: 20, borderRadius: radius.lg },
    bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
    barFill: { height: 6, borderRadius: 3 },
});
