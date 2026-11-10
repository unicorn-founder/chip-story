// app/end-card.tsx
//
// The end card editor (Figma "End card editor", EC 2–6): the creator's end card
// as a short reel of its own, opened from Profile → Your brand and from a hand
// reel's End card tool. The card plays on the stage; the timeline has a lane
// per element (avatar, @handle, button, line) and per added text, with its
// animation, and lanes for the music and each sound. Tools: Layout (the
// templates as starting points, the background, the length), Animate (how each
// element comes in, goes and loops), Music & sounds, Text, and Chat, which does
// any of it from a sentence. Layout's Style tab draws the card in one of the
// creator's style kits (its end card art and colours) and adds the kit's mascot
// and stickers as layers. Every change is one undo step; Save keeps it on
// the profile (lib/hand/creator) and every reel ends on it.

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAudioPlayer, useAudioPlayerStatus, type AudioSource } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { Panel, PlaybackRow, Slider, Toolbar, TopBar, useEditorColors, type ToolItem } from '@/components/editor/chrome';
import { ReelTracks, TRACK_INSET, type Track } from '@/components/hand/reel-tracks';
import { END_CARDS, EndCard, OVERLAY, endCardOf, extraSize, overlayOf, type CardPicking, type CardRect } from '@/components/hand/end-card';
import { CenterGuides, LayerHandle, type Guides, type LayerChange } from '@/components/editor/layer-handle';
import { Preview } from '@/components/hand/creator-form';
import { BrandChatSheet } from '@/components/hand/brand-chat-sheet';
import { animateEndCardArt, liftEndCardElement } from '@/lib/hand/end-card-chat';
import { LibraryPanel, type PickedAsset } from '@/components/hand/library-panel';
import { CANVAS_H, CANVAS_W } from '@/components/hand/reel-overlay';
import { frameAt } from '@/components/hand/reel-preview';
import { cleanHandle, getCreator, newCreator, setCreator, type CreatorProfile, type OutroTemplate } from '@/lib/hand/creator';
import {
    ANIM_INS, ANIM_LOOPS, BG_FX, BG_MOVES, CARD_ELEMENTS, MAX_LENGTH, MIN_LENGTH, normalizeDesign,
    type Anim, type AnimIn, type AnimLoop, type CardElement, type CardExtra, type EndCardDesign,
} from '@/lib/hand/end-card-design';
import { MUSIC_BEDS, moodOf, musicBed, useEndCardSounds } from '@/lib/hand/end-card-music';
import { SOUND_EFFECTS } from '@/lib/hand/sfx';
import { useLayerSounds } from '@/lib/hand/layer-sounds';
import { extractSound } from '@/lib/hand/video';
import { allDrafts, newLayerId, styleOf } from '@/lib/hand/store';
import { useKits, type Kit } from '@/lib/hand/kits';
import { SWATCHES } from '@/lib/hand/style';
import { formatNumber, t as tr } from '@/lib/i18n';

const L = () => tr.hand.endCard;
const LOOP_ICON: Record<AnimLoop, IconName> = { none: 'close', pulse: 'heart', float: 'chevron-up', sway: 'fade', wiggle: 'zap', hop: 'trending-up', spin: 'rotate' };

type PanelKey = 'layout' | 'style' | 'bg' | 'animate' | 'music' | 'text' | 'own-music' | 'edit';
type LayoutTab = 'layouts' | 'background' | 'length';
type Target = { kind: 'element'; el: CardElement } | { kind: 'extra'; id: string };
const secs = (v: number) => `${formatNumber(Math.round(v * 10) / 10)} s`;

export default function EndCardScreen() {
    return (
        <AppThemeProvider>
            <EndCardEditor />
        </AppThemeProvider>
    );
}

function EndCardEditor() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const e = useEditorColors();
    const { chat } = useLocalSearchParams<{ chat?: string }>();
    const { width: SW } = useWindowDimensions();

    // The profile being edited, with an undo history; Save keeps it.
    const [profile, setProfile] = useState<CreatorProfile>(() => getCreator() ?? newCreator());
    const past = useRef<CreatorProfile[]>([]);
    // The profile as it is now, for work that lands later (the background's clip, a minute on).
    const now = useRef(profile);
    now.current = profile;
    const [animating, setAnimating] = useState(false);
    const [animateError, setAnimateError] = useState<string | null>(null);
    // Lifting an element out of the background: the box drawn on the card (fractions), while it's drawn and sent.
    const [lift, setLift] = useState<{ box: Box | null; busy: boolean; error: string | null } | null>(null);
    const future = useRef<CreatorProfile[]>([]);
    const [dirty, setDirty] = useState(false);
    const design = normalizeDesign(profile.endCard);
    const commit = (next: CreatorProfile) => {
        past.current = [...past.current.slice(-49), profile];
        future.current = [];
        setProfile(next);
        setDirty(true);
    };
    const edit = (fn: (d: EndCardDesign) => EndCardDesign) => commit({ ...profile, endCard: fn(design) });
    const travel = (dir: 'undo' | 'redo') => {
        const from = dir === 'undo' ? past.current : future.current;
        const to = dir === 'undo' ? future.current : past.current;
        const target = from.pop();
        if (!target) return;
        to.push(profile);
        void Haptics.selectionAsync();
        setProfile(target);
        setDirty(true);
    };

    // Playback: the card's own clock, ticked on every screen refresh. It lives outside
    // this component's state, so only the card, the time and the playhead redraw as it runs.
    const [clock] = useState(() => createClock(design.duration));
    const [playing, setPlaying] = useState(false);
    useEffect(() => {
        if (!playing) return;
        let last = performance.now();
        let frame = requestAnimationFrame(function tick(now) {
            const next = clock.get() + (now - last) / 1000;
            last = now;
            if (next >= design.duration) { clock.set(design.duration); setPlaying(false); return; }
            clock.set(next);
            frame = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(frame);
    }, [playing, design.duration, clock]);
    const play = () => {
        void Haptics.selectionAsync();
        if (playing) { setPlaying(false); return; }
        if (clock.get() >= design.duration - 0.05) clock.set(0);
        setPlaying(true);
    };
    const soundLayers = useEndCardSounds(design, 0);

    const [panel, setPanel] = useState<PanelKey | null>(null);
    const [layoutTab, setLayoutTab] = useState<LayoutTab>('layouts');
    const [target, setTarget] = useState<Target>({ kind: 'element', el: 'handle' });
    const [selected, setSelected] = useState<string | null>(null);
    const [chatOpen, setChatOpen] = useState(chat === '1');
    const [preview, setPreview] = useState(false);
    const [stageH, setStageH] = useState(0);
    // Where the card's own elements sit, in canvas pixels, to outline the picked one; and the snap guides of a dragged text or image.
    const [rects, setRects] = useState<Partial<Record<CardElement, CardRect>>>({});
    const [guides, setGuides] = useState<Guides | null>(null);
    const moving = useRef(false);
    // A trim or move being dragged: one undo step when it ends.
    const dragStart = useRef<CreatorProfile | null>(null);

    // The latest reel's last frame under the card, as on Your brand.
    const [latest] = useState(() => allDrafts().find((d) => d.frames) ?? null);
    const background = latest ? frameAt(latest.frames, latest.clip.duration) : null;
    const reelStyle = latest ? styleOf(latest) : undefined;
    const shown: CreatorProfile = { ...profile, handle: cleanHandle(profile.handle) || tr.hand.creator.sampleHandle };

    const close = () => {
        if (!dirty) { router.back(); return; }
        Alert.alert(L().discardTitle, L().discardBody, [
            { text: L().keepEditing, style: 'cancel' },
            { text: L().discard, style: 'destructive', onPress: () => router.back() },
        ]);
    };
    const save = () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setCreator(profile);
        router.back();
    };

    // The card's elements on show: a button or line without words isn't drawn, and a deleted one is gone from the lanes.
    const elements = CARD_ELEMENTS.filter((k) => !design.hidden.includes(k) && (k === 'cta' ? !!profile.cta : k === 'line' ? !!profile.platforms : true));
    const openPanel = (key: PanelKey) => { setPlaying(false); setPanel(key); };
    const openAnimate = (tg: Target) => { setTarget(tg); openPanel('animate'); void Haptics.selectionAsync(); };
    const tools: ToolItem[] = [
        { key: 'layout', label: L().tools.layout, icon: 'layers', active: panel === 'layout' },
        { key: 'style', label: L().tools.style, icon: 'palette', active: panel === 'style' },
        { key: 'bg', label: L().tools.bg, icon: 'image', active: panel === 'bg' },
        { key: 'animate', label: L().tools.animate, icon: 'wand', active: panel === 'animate' },
        { key: 'music', label: L().tools.music, icon: 'music', active: panel === 'music' },
        { key: 'text', label: L().tools.text, icon: 'type', active: panel === 'text' },
    ];

    // The tracks, top layer first as in the reel editor: what's added, the card's elements, then the sound.
    const elLabel = (el: CardElement) => (el === 'handle' ? `@${shown.handle}` : L().elements[el]);
    const withAnim = (label: string, a: Anim) => (a.in === 'none' ? label : `${label} · ${L().anims[a.in]}`);
    const tracks: Track[] = [
        ...design.extras.map((x) => ({ key: `x:${x.id}`, icon: (x.kind === 'image' ? 'image' : 'type') as IconName, color: '#F26B1D',
            parts: [{ t0: x.anim.at, t1: design.duration, label: withAnim(x.text ?? x.label ?? '', x.anim) }], span: { from: x.anim.at, to: design.duration } })),
        ...elements.map((el) => ({ key: `el:${el}`, icon: ELEMENT_ICON[el], color: LANE_COLORS[el],
            parts: [{ t0: design.anims[el].at, t1: design.duration, label: withAnim(elLabel(el), design.anims[el]) }], span: { from: design.anims[el].at, to: design.duration } })),
        ...(design.music ? [{ key: 'music', icon: 'music' as IconName, color: '#16A34A', parts: [{ t0: 0, t1: design.duration, label: design.music.fadeOut ? `${design.music.name} · ${L().fadeOut}` : design.music.name }] }] : []),
        ...design.sounds.map((sd) => ({ key: `snd:${sd.id}`, icon: 'zap' as IconName, color: '#2F80ED',
            parts: [{ t0: sd.at, t1: Math.min(design.duration, sd.at + 0.8), label: sd.name }], span: { from: sd.at, to: Math.min(design.duration, sd.at + 0.8) } })),
    ];
    /** A dragged edge: an element or text starts later or sooner; a sound moves. */
    const onSpan = (key: string, from: number) => {
        const at = Math.max(0, Math.min(design.duration - 0.3, Math.round(from * 100) / 100));
        const next = (fn: (d: EndCardDesign) => EndCardDesign) => setProfile((p) => ({ ...p, endCard: fn(normalizeDesign(p.endCard)) }));
        if (key.startsWith('el:')) { const el = key.slice(3) as CardElement; next((d) => ({ ...d, anims: { ...d.anims, [el]: { ...d.anims[el], at } } })); }
        else if (key.startsWith('x:')) { const id = key.slice(2); next((d) => ({ ...d, extras: d.extras.map((x) => (x.id === id ? { ...x, anim: { ...x.anim, at } } : x)) })); }
        else if (key.startsWith('snd:')) { const id = key.slice(4); next((d) => ({ ...d, sounds: d.sounds.map((x) => (x.id === id ? { ...x, at } : x)) })); }
    };
    const onDragging = (on: boolean) => {
        if (on) { dragStart.current = profile; return; }
        if (dragStart.current) { past.current = [...past.current.slice(-49), dragStart.current]; future.current = []; setDirty(true); }
        dragStart.current = null;
    };
    // The selected track's own tools, led by « as in the reel editor.
    const removeTool: ToolItem = { key: 'remove', label: tr.common.remove, icon: 'trash', danger: true };
    const editTool: ToolItem = { key: 'edit', label: L().tools.edit, icon: 'pencil' };
    const animateTool: ToolItem = { key: 'animate', label: L().tools.animate, icon: 'wand' };
    const selExtra = selected?.startsWith('x:') ? design.extras.find((x) => x.id === selected.slice(2)) : undefined;
    const selTools: ToolItem[] | null = !selected ? null
        : selected === 'music' ? [{ key: 'music', label: L().tools.music, icon: 'music' }, removeTool]
            : selected.startsWith('snd:') ? [removeTool]
                : selected.startsWith('x:') ? [...(selExtra?.kind === 'text' ? [editTool] : []), animateTool, removeTool]
                    // The button and the line are the creator's words, to edit.
                    : selected === 'el:cta' || selected === 'el:line' ? [editTool, animateTool, removeTool]
                        : [animateTool, removeTool];
    const onSelTool = (key: string) => {
        if (!selected) return;
        if (key === 'music') { openPanel('music'); return; }
        if (key === 'edit') { openPanel('edit'); return; }
        if (key === 'animate') {
            openAnimate(selected.startsWith('x:') ? { kind: 'extra', id: selected.slice(2) } : { kind: 'element', el: selected.slice(3) as CardElement });
            return;
        }
        if (key === 'remove') {
            void Haptics.selectionAsync();
            const id = selected.includes(':') ? selected.slice(selected.indexOf(':') + 1) : '';
            if (selected.startsWith('el:')) { removeEl(selected.slice(3) as CardElement); return; }
            edit((d) => (selected === 'music' ? { ...d, music: null }
                : selected.startsWith('snd:') ? { ...d, sounds: d.sounds.filter((x) => x.id !== id) }
                    : { ...d, extras: d.extras.filter((x) => x.id !== id) }));
            setSelected(null);
        }
    };

    /** The art brought to life by the video model; it lands on the card as it is then, as one undo step. */
    const bringToLife = async (motion: string) => {
        setAnimating(true);
        setAnimateError(null);
        try {
            const ch = await animateEndCardArt(now.current, { bgAnimate: motion });
            const at = now.current;
            const d = normalizeDesign(at.endCard);
            if (ch.bgClipUri) commitFrom(at, { ...at, endCard: { ...d, bg: { ...d.bg, video: { uri: ch.bgClipUri, motion } } } });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (e) {
            setAnimateError(e instanceof Error ? e.message : L().bg.failed);
        } finally {
            setAnimating(false);
        }
    };
    /** The boxed element cut out and put back where it was, as a layer that floats, over the art without it. */
    const liftOut = async (label: string) => {
        const box = lift?.box;
        if (!box) return;
        setLift({ box, busy: true, error: null });
        try {
            const r = await liftEndCardElement(now.current, box, label);
            const at = now.current;
            const d = normalizeDesign(at.endCard);
            // As large as fits the box, centred on it (extras are 150 canvas pixels wide at scale 1).
            const bw = box.w * CANVAS_W, bh = box.h * CANVAS_H;
            const w = Math.min(bw, bh * r.aspect);
            const x: CardExtra = {
                id: newLayerId(), kind: 'image', uri: r.layer, aspect: r.aspect, label: label || L().lift.element,
                x: box.x + box.w / 2, y: box.y + box.h / 2, scale: w / 150, anim: { in: 'none', out: 'none', loop: 'float', at: 0, speed: 0.4 },
            };
            commitFrom(at, { ...at, art: r.background, endCard: { ...d, bg: { ...d.bg, video: null }, extras: [...d.extras, x] } });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setLift(null);
            setSelected(`x:${x.id}`);
            setTarget({ kind: 'extra', id: x.id });
            setPanel('animate');
        } catch (e) {
            setLift({ box, busy: false, error: e instanceof Error ? e.message : L().lift.failed });
        }
    };
    function commitFrom(from: CreatorProfile, next: CreatorProfile) {
        past.current = [...past.current.slice(-49), from];
        future.current = [];
        setProfile(next);
        setDirty(true);
    }

    const bottomSafe = Math.max(insets.bottom, 8);
    const cardH = Math.max(120, stageH - 20);
    const cardW = (cardH * CANVAS_W) / CANVAS_H;
    const k = cardW / CANVAS_W;
    const blur = endCardOf(profile.outro).blur;
    // Tapping the card's avatar, handle, button or line picks it, as its lane does.
    const picking: CardPicking = {
        onPick: (el) => { void Haptics.selectionAsync(); setPlaying(false); setSelected(`el:${el}`); },
        onRect: (el, r) => setRects((cur) => {
            const was = cur[el];
            return was && was.x === r.x && was.y === r.y && was.w === r.w && was.h === r.h ? cur : { ...cur, [el]: r };
        }),
    };
    /** A layer dragged or resized on the card, as in the reel editor: live while the finger moves, one undo step for the gesture. */
    const placeLayer = (key: string, fn: (d: EndCardDesign) => EndCardDesign, done: boolean) => {
        if (!moving.current) { moving.current = true; onDragging(true); setPlaying(false); }
        setProfile((p) => ({ ...p, endCard: fn(normalizeDesign(p.endCard)) }));
        if (done) { moving.current = false; onDragging(false); setSelected(key); }
    };
    const placeExtra = (id: string, ch: LayerChange, done: boolean) => {
        const x = Math.max(0, Math.min(1, ch.cx / cardW));
        const y = Math.max(0, Math.min(1, ch.cy / cardH));
        placeLayer(`x:${id}`, (d) => ({ ...d, extras: d.extras.map((e) => (e.id === id ? { ...e, x, y, scale: ch.scale } : e)) }), done);
    };
    /** The card's own element moved: kept as how far it is from where the layout puts it. */
    const placeEl = (el: CardElement, r: CardRect, ch: LayerChange, done: boolean) => {
        const place = { dx: Math.round(ch.cx / k - (r.x + r.w / 2)), dy: Math.round(ch.cy / k - (r.y + r.h / 2)), scale: ch.scale };
        placeLayer(`el:${el}`, (d) => ({ ...d, places: { ...d.places, [el]: place } }), done);
    };
    function removeEl(el: CardElement) {
        edit((d) => ({ ...d, hidden: [...d.hidden.filter((x) => x !== el), el] }));
        setSelected(null);
    }
    const selectLayer = (key: string, editable: boolean) => {
        setPlaying(false);
        // Tapping a selected text edits it, as in the reel editor.
        if (editable && selected === key) { openPanel('edit'); return; }
        setSelected(key);
    };
    const card = stageH ? (
        <View style={{ width: cardW, height: cardH }}>
            <Pressable onPress={preview ? () => setPreview(false) : selected ? () => setSelected(null) : play} style={{ width: cardW, height: cardH, borderRadius: 10, overflow: 'hidden' }}
                accessibilityRole="button" accessibilityLabel={playing ? tr.editor.chrome.pause : tr.editor.chrome.play}>
                {background
                    ? <Image source={{ uri: background }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={blur ? 16 : 0} transition={0} />
                    : <LinearGradient colors={['#1F5C45', '#0B241B']} style={StyleSheet.absoluteFill} />}
                <View style={{ width: CANVAS_W, height: CANVAS_H, transform: [{ scale: k }], transformOrigin: 'top left' }}>
                    <LiveCard clock={clock} creator={shown} reelStyle={reelStyle} picking={preview ? null : picking} playing={playing} />
                </View>
            </Pressable>
            {lift && !preview ? (
                <BoxDraw w={cardW} h={cardH} box={lift.box} busy={lift.busy} onBox={(box) => setLift({ box, busy: false, error: null })} />
            ) : preview ? null : (
                <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
                    <CenterGuides guides={guides} area={{ w: cardW, h: cardH }} />
                    {elements.map((el) => {
                        const r = rects[el];
                        if (!r) return null;
                        const p = design.places[el] ?? { dx: 0, dy: 0, scale: 1 };
                        return (
                            <LayerHandle
                                key={el}
                                box={{ cx: (r.x + r.w / 2 + p.dx) * k, cy: (r.y + r.h / 2 + p.dy) * k, w: r.w * p.scale * k, h: r.h * p.scale * k, rotation: 0, scale: p.scale }}
                                area={{ w: cardW, h: cardH }}
                                scaleRange={[0.4, 3]}
                                selected={selected === `el:${el}`}
                                label={elLabel(el)}
                                onSelect={() => selectLayer(`el:${el}`, el === 'cta' || el === 'line')}
                                onChange={(ch) => placeEl(el, r, ch, false)}
                                onEnd={(ch) => placeEl(el, r, ch, true)}
                                onRemove={() => removeEl(el)}
                                onGuides={setGuides}
                            />
                        );
                    })}
                    {design.extras.map((x) => {
                        const size = extraSize(x);
                        return (
                            <LayerHandle
                                key={x.id}
                                box={{ cx: x.x * cardW, cy: x.y * cardH, w: size.w * k, h: size.h * k, rotation: 0, scale: x.scale }}
                                area={{ w: cardW, h: cardH }}
                                scaleRange={[0.3, 3]}
                                selected={selected === `x:${x.id}`}
                                label={x.text ?? x.label ?? L().tools.text}
                                onSelect={() => selectLayer(`x:${x.id}`, x.kind === 'text')}
                                onChange={(ch) => placeExtra(x.id, { ...ch, rotation: 0 }, false)}
                                onEnd={(ch) => placeExtra(x.id, { ...ch, rotation: 0 }, true)}
                                onRemove={() => { edit((d) => ({ ...d, extras: d.extras.filter((e) => e.id !== x.id) })); setSelected(null); }}
                                onGuides={setGuides}
                            />
                        );
                    })}
                </View>
            )}
        </View>
    ) : null;

    return (
        <View style={[s.screen, { backgroundColor: e.stage, paddingTop: insets.top }]}>
            {preview ? null : <TopBar title={L().title} onClose={close} onExport={save} exportLabel={tr.common.save} />}
            <View style={[s.stage, { paddingBottom: preview ? bottomSafe : 0 }]} onLayout={(ev) => setStageH(ev.nativeEvent.layout.height)}>
                {card}
            </View>
            {preview ? null : (
                <>
                    <View style={{ backgroundColor: e.stage }}>
                        <PlaybackRow
                            label={<TimeLabel clock={clock} duration={design.duration} />}
                            playing={playing}
                            onPlay={play}
                            canUndo={past.current.length > 0}
                            canRedo={future.current.length > 0}
                            onUndo={() => travel('undo')}
                            onRedo={() => travel('redo')}
                            onFullscreen={() => { setPreview(true); setPlaying(false); clock.set(0); setTimeout(() => setPlaying(true), 50); }}
                            extra={
                                <Pressable onPress={() => { setLayoutTab('length'); openPanel('layout'); }} hitSlop={8} style={[s.lengthChip, { backgroundColor: e.track }]} accessibilityRole="button" accessibilityLabel={L().length}>
                                    <Icon name="clock" size={13} color={e.fg} />
                                    <Text style={[s.mono, { color: e.fg }]}>{secs(design.duration)}</Text>
                                </Pressable>
                            }
                        />
                    </View>
                    {/* The deck runs to the screen's edge, as in the reel editor: its colour fills the safe area under the toolbar. */}
                    <View style={{ height: DECK_H + bottomSafe, paddingBottom: bottomSafe, backgroundColor: e.deck }}>
                        {panel === 'animate' ? (
                            <AnimatePanel design={design} target={target} elements={elements} onTarget={setTarget} onEdit={edit} profile={profile} onDone={() => setPanel(null)} />
                        ) : panel === 'music' ? (
                            <MusicPanel design={design} time={clock.get()} playing={playing} onHear={() => setPlaying(false)} onEdit={edit} onOwn={() => setPanel('own-music')} onDone={() => setPanel(null)} />
                        ) : panel === 'own-music' ? (
                            <LibraryPanel kind="video" title={L().ownSound} hint={L().ownSoundHint} onPick={(a) => addOwnMusic(a, edit).then(() => setPanel('music'))} onDone={() => setPanel('music')} />
                        ) : panel === 'layout' ? (
                            <LayoutPanel tab={layoutTab} onTab={setLayoutTab} profile={profile} shown={shown} design={design} background={background} reelStyle={reelStyle} onProfile={commit} onEdit={edit} onDone={() => setPanel(null)} />
                        ) : panel === 'style' ? (
                            <Panel tabs={[{ key: 'style', label: L().tools.style }]} tab="style" onTab={() => {}} onDone={() => setPanel(null)}>
                                <KitTab design={design} hasArt={!!profile.art} template={profile.outro} time={clock.get()} onEdit={edit} />
                            </Panel>
                        ) : panel === 'bg' ? (
                            <BgPanel design={design} hasArt={!!profile.art || !!design.kitId} animating={animating} error={animateError} lift={lift}
                                onLiftStart={() => { setPlaying(false); setSelected(null); setLift({ box: null, busy: false, error: null }); }}
                                onLiftCancel={() => setLift(null)} onLift={(label) => void liftOut(label)}
                                onEdit={edit} onAnimate={(m) => void bringToLife(m)} onDone={() => { setLift(null); setPanel(null); }} />
                        ) : panel === 'edit' && selected ? (
                            <EditPanel key={selected} selected={selected} profile={profile} design={design} onProfile={commit} onEdit={edit} onDone={() => setPanel(null)} />
                        ) : panel === 'text' ? (
                            <TextPanel design={design} time={clock.get()} onEdit={edit} onAnimate={(id) => openAnimate({ kind: 'extra', id })} onDone={() => setPanel(null)} />
                        ) : (
                            <>
                                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 10 }} showsVerticalScrollIndicator={false}>
                                    <Ruler duration={design.duration} width={SW - 2 * TRACK_INSET} onSeek={(x) => { setPlaying(false); clock.set(x); }} />
                                    <LiveTracks clock={clock} tracks={tracks} duration={design.duration} selected={selected}
                                        onSelect={(key) => { void Haptics.selectionAsync(); setPlaying(false); setSelected((cur) => (cur === key ? null : key)); }}
                                        onSpan={(key, from) => onSpan(key, from)} onDragging={onDragging} />
                                </ScrollView>
                                {selTools
                                    ? <Toolbar items={selTools} onPress={onSelTool} onBack={() => setSelected(null)} />
                                    : <Toolbar items={tools} onPress={(key) => openPanel(key as PanelKey)} more
                                        pinned={{ label: tr.hand.chat.tool, icon: 'sparkles', onPress: () => { setPlaying(false); setChatOpen(true); } }} />}
                            </>
                        )}
                    </View>
                </>
            )}

            <CardSounds clock={clock} layers={soundLayers} playing={playing} />
            <BrandChatSheet visible={chatOpen} value={profile} onChange={commit} background={background} reelStyle={reelStyle} onClose={() => setChatOpen(false)} editor />
        </View>
    );
}

/** The deck's height above the safe area: the reel editor's. */
const DECK_H = 268;

/** The playhead, outside React state: set every frame while playing, read by the few parts that show it. */
interface Clock { get: () => number; set: (t: number) => void; subscribe: (l: () => void) => () => void }

function createClock(start: number): Clock {
    let t = start;
    const listeners = new Set<() => void>();
    return {
        get: () => t,
        set: (v) => { t = v; listeners.forEach((l) => l()); },
        subscribe: (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    };
}

const useTime = (clock: Clock) => useSyncExternalStore(clock.subscribe, clock.get, clock.get);

function LiveCard({ clock, creator, reelStyle, picking, playing }: { clock: Clock; creator: CreatorProfile; reelStyle: ReturnType<typeof styleOf> | undefined; picking: CardPicking | null; playing: boolean }) {
    return <EndCard creator={creator} reelStyle={reelStyle} t={useTime(clock)} picking={picking} playing={playing} />;
}

/** The playback row's time, ticking with the clock; it sits in the row's own text style. */
function TimeLabel({ clock, duration }: { clock: Clock; duration: number }) {
    const t = useTime(clock);
    return <Text>{`${secs(Math.min(t, duration))} / ${secs(duration)}`}</Text>;
}

/** The reel editor's tracks, with the playhead as the clock has it. */
function LiveTracks({ clock, ...props }: { clock: Clock } & Omit<React.ComponentProps<typeof ReelTracks>, 't'>) {
    return <ReelTracks {...props} t={useTime(clock)} />;
}

/** Seconds along the top of the tracks; tap or drag along it to scrub, as on the reel editor's strip. */
function Ruler({ duration, width, onSeek }: { duration: number; width: number; onSeek: (t: number) => void }) {
    const e = useEditorColors();
    const px = width / duration;
    const live = useRef({ px, duration, onSeek });
    live.current = { px, duration, onSeek };
    const x0 = useRef(0);
    const at = (x: number) => Math.max(0, Math.min(live.current.duration, x / live.current.px));
    const pan = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (ev) => { x0.current = ev.nativeEvent.locationX; void Haptics.selectionAsync(); live.current.onSeek(at(x0.current)); },
        onPanResponderMove: (_, g) => live.current.onSeek(at(x0.current + g.dx)),
    })).current;
    return (
        <View {...pan.panHandlers} accessibilityRole="adjustable" accessibilityLabel={L().scrub} style={[s.ruler, { marginHorizontal: TRACK_INSET, width }]}>
            {Array.from({ length: Math.floor(duration) + 1 }, (_, i) => (
                <Text key={i} style={[s.rulerText, { color: e.muted, left: Math.min(width - 16, i * px) }]}>{`${i}s`}</Text>
            ))}
        </View>
    );
}

/** The music and sounds, in step with the clock. */
function CardSounds({ clock, layers, playing }: { clock: Clock; layers: ReturnType<typeof useEndCardSounds>; playing: boolean }) {
    useLayerSounds(layers, useTime(clock), playing, false);
    return null;
}

async function addOwnMusic(a: PickedAsset, edit: (fn: (d: EndCardDesign) => EndCardDesign) => void) {
    const dir = `${FileSystem.documentDirectory}creator/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const uri = `${dir}music-${Date.now().toString(36)}.m4a`;
    try {
        await extractSound(a.uri, uri);
        edit((d) => ({ ...d, music: { id: `own-${Date.now().toString(36)}`, name: a.filename.replace(/\.[^.]+$/, ''), uri, volume: 0.8, fadeOut: true } }));
    } catch {
        Alert.alert(L().ownSoundFailed);
    }
}

// ── Timeline ──────────────────────────────────────────────────────────

const LANE_COLORS: Record<CardElement, string> = { avatar: '#D1497B', handle: '#7C5CFF', cta: '#5D3BE7', line: '#2A7BD5' };
const ELEMENT_ICON: Record<CardElement, IconName> = { avatar: 'user', handle: 'type', cta: 'layers', line: 'align-left' };

// ── Animate ───────────────────────────────────────────────────────────

const ANIM_ICON: Record<AnimIn, IconName> = { none: 'close', fade: 'fade', pop: 'sparkles', slide: 'chevron-up', bounce: 'zap', type: 'type' };

function AnimatePanel({ design, target, elements, onTarget, onEdit, profile, onDone }: {
    design: EndCardDesign; target: Target; elements: CardElement[]; onTarget: (t: Target) => void;
    onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void; profile: CreatorProfile; onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const [tab, setTab] = useState<'in' | 'out' | 'loop'>('in');
    const extra = target.kind === 'extra' ? design.extras.find((x) => x.id === target.id) : undefined;
    const anim: Anim = target.kind === 'element' ? design.anims[target.el] : extra?.anim ?? design.anims.handle;
    const set = (patch: Partial<Anim>) => onEdit((d) => (target.kind === 'element'
        ? { ...d, anims: { ...d.anims, [target.el]: { ...d.anims[target.el], ...patch } } }
        : { ...d, extras: d.extras.map((x) => (x.id === target.id ? { ...x, anim: { ...x.anim, ...patch } } : x)) }));
    const everything = () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        const plan: Record<CardElement, Partial<Anim>> = { avatar: { in: 'pop', at: 0 }, handle: { in: 'slide', at: 0.2 }, cta: { in: 'bounce', at: 0.45 }, line: { in: 'fade', at: 0.65 } };
        onEdit((d) => ({ ...d, anims: Object.fromEntries(CARD_ELEMENTS.map((k) => [k, { ...d.anims[k], ...plan[k], speed: 0.45 }])) as EndCardDesign['anims'] }));
    };
    const targets: { key: string; label: string; tg: Target }[] = [
        ...elements.map((el) => ({ key: el, label: el === 'handle' ? `@${cleanHandle(profile.handle) || tr.hand.creator.sampleHandle}` : L().elements[el], tg: { kind: 'element', el } as Target })),
        ...design.extras.map((x) => ({ key: x.id, label: x.text ?? x.label ?? L().tools.text, tg: { kind: 'extra', id: x.id } as Target })),
    ];
    const isOn = (tg: Target) => (tg.kind === target.kind && (tg.kind === 'element' ? tg.el === (target as { el: CardElement }).el : tg.id === (target as { id: string }).id));
    const options: { key: string; label: string; icon: IconName; on: boolean; apply: () => void }[] = tab === 'in'
        ? ANIM_INS.map((a) => ({ key: a, label: L().anims[a], icon: ANIM_ICON[a], on: anim.in === a, apply: () => set({ in: a }) }))
        : tab === 'out'
            ? (['none', 'fade'] as const).map((a) => ({ key: a, label: L().anims[a], icon: ANIM_ICON[a], on: anim.out === a, apply: () => set({ out: a }) }))
            : ANIM_LOOPS.map((a) => ({ key: a, label: L().anims[a], icon: LOOP_ICON[a], on: anim.loop === a, apply: () => set({ loop: a }) }));
    return (
        <Panel tabs={[{ key: 'in', label: L().tabs.in }, { key: 'out', label: L().tabs.out }, { key: 'loop', label: L().tabs.loop }]} tab={tab} onTab={setTab} onDone={onDone}>
            <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 12 }} showsVerticalScrollIndicator={false}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {targets.map((x) => (
                        <Pressable key={x.key} onPress={() => onTarget(x.tg)} style={[s.chip, { backgroundColor: isOn(x.tg) ? c.accent : e.chip }]} accessibilityRole="button">
                            <Text style={[s.chipText, { color: isOn(x.tg) ? c.onAccent : e.fg }]} numberOfLines={1}>{x.label}</Text>
                        </Pressable>
                    ))}
                </ScrollView>
                <View style={s.grid}>
                    {options.map((o) => (
                        <Pressable key={o.key} onPress={() => { void Haptics.selectionAsync(); o.apply(); }} accessibilityRole="button" accessibilityState={{ selected: o.on }}
                            style={[s.tile, { backgroundColor: o.on ? c.accentSoft : e.chip, borderColor: o.on ? c.accent : 'transparent' }]}>
                            <Icon name={o.icon} size={20} color={o.on ? c.accentInk : e.fg} />
                            <Text style={[s.tileText, { color: o.on ? c.accentInk : e.fg }]}>{o.label}</Text>
                        </Pressable>
                    ))}
                </View>
                <SliderRow label={L().speed}>
                    <Slider value={anim.speed} min={0.15} max={1.2} step={0.05} format={secs} onChange={(v) => set({ speed: v })} />
                </SliderRow>
                <SliderRow label={L().startsAt}>
                    <Slider value={anim.at} min={0} max={Math.max(0.1, design.duration - 0.3)} step={0.05} format={secs} onChange={(v) => set({ at: v })} />
                </SliderRow>
                <Pressable onPress={everything} style={s.link} accessibilityRole="button">
                    <Icon name="wand" size={14} color={c.accentInk} />
                    <Text style={[s.linkText, { color: c.accentInk }]}>{L().animateAll}</Text>
                </Pressable>
            </ScrollView>
        </Panel>
    );
}

// ── Music & sounds ────────────────────────────────────────────────────

function MusicPanel({ design, time, playing, onHear, onEdit, onOwn, onDone }: {
    design: EndCardDesign; time: number; playing: boolean;
    /** Hearing a track or a sound stops the card's own playback. */
    onHear: () => void;
    onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void; onOwn: () => void; onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const [tab, setTab] = useState<'music' | 'sounds'>('music');
    const music = design.music;

    // Hearing a bed or a sound before it goes on the card, as in the reel's Sound FX panel.
    const player = useAudioPlayer(null);
    const status = useAudioPlayerStatus(player);
    const [hearing, setHearing] = useState<string | null>(null);
    useEffect(() => { if (status.didJustFinish) setHearing(null); }, [status.didJustFinish]);
    // Playing the card stops the preview.
    useEffect(() => { if (playing) { player.pause(); setHearing(null); } }, [playing, player]);
    const hear = (key: string, source: AudioSource, toggle = true) => {
        void Haptics.selectionAsync();
        if (hearing === key && toggle) { player.pause(); setHearing(null); return; }
        onHear();
        player.replace(source);
        player.play();
        setHearing(key);
    };
    const quiet = () => { player.pause(); setHearing(null); };

    const pick = (id: string | null) => {
        void Haptics.selectionAsync();
        const bed = id ? musicBed(id) : undefined;
        // Picking a bed plays it, as music pickers do.
        if (bed) hear(bed.id, bed.source, false); else quiet();
        onEdit((d) => ({ ...d, music: bed ? { id: bed.id, name: bed.name, volume: d.music?.volume ?? 0.8, fadeOut: d.music?.fadeOut ?? true } : null }));
    };
    const addFx = (id: string, name: string) => {
        void Haptics.selectionAsync();
        const at = time >= design.duration - 0.05 ? 0 : Math.round(time * 100) / 100;
        quiet();
        onEdit((d) => ({ ...d, sounds: [...d.sounds, { id: newLayerId(), fx: id, name, at, volume: 1 }] }));
    };
    return (
        <Panel tabs={[{ key: 'music', label: L().tabs.music }, { key: 'sounds', label: L().tabs.sounds }]} tab={tab} onTab={setTab} onDone={onDone}>
            {tab === 'music' ? (
                <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 6 }} showsVerticalScrollIndicator={false}>
                    <Row on={!music} icon="close" title={L().noMusic} onPress={() => pick(null)} />
                    {MUSIC_BEDS.map((m) => (
                        <Row key={m.id} on={music?.id === m.id} icon="music" title={m.name} sub={moodOf(m.id)} onPress={() => pick(m.id)}
                            hearing={hearing === m.id} onHear={() => hear(m.id, m.source)} />
                    ))}
                    {music && !musicBed(music.id) ? (
                        <Row on icon="music" title={music.name} sub={L().ownSound} onPress={() => {}}
                            hearing={hearing === music.id} onHear={music.uri ? () => hear(music.id, { uri: music.uri }) : undefined} />
                    ) : null}
                    <Row on={false} icon="film" title={L().ownSound} sub={L().ownSoundHint} onPress={onOwn} dashed />
                    {music ? (
                        <>
                            <SliderRow label={L().volume}>
                                <Slider value={music.volume} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onEdit((d) => (d.music ? { ...d, music: { ...d.music, volume: v } } : d))} />
                            </SliderRow>
                            <Pressable onPress={() => onEdit((d) => (d.music ? { ...d, music: { ...d.music, fadeOut: !d.music.fadeOut } } : d))}
                                style={[s.chip, { alignSelf: 'flex-start', backgroundColor: music.fadeOut ? c.accent : e.chip }]} accessibilityRole="switch" accessibilityState={{ checked: music.fadeOut }}>
                                <Text style={[s.chipText, { color: music.fadeOut ? c.onAccent : e.fg }]}>{L().fadeOut}</Text>
                            </Pressable>
                        </>
                    ) : null}
                </ScrollView>
            ) : (
                <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 10 }} showsVerticalScrollIndicator={false}>
                    <Text style={[s.hint, { color: e.muted }]}>{L().effectsHint}</Text>
                    {design.sounds.length ? (
                        <View style={{ gap: 6 }}>
                            {design.sounds.map((sd) => (
                                <View key={sd.id} style={[s.added, { backgroundColor: e.chip }]}>
                                    <Icon name="zap" size={14} color={e.fg} />
                                    <Text style={[s.addedText, { color: e.fg }]} numberOfLines={1}>{sd.name}</Text>
                                    <Text style={[s.mono, { color: e.muted }]}>{secs(sd.at)}</Text>
                                    <Pressable onPress={() => onEdit((d) => ({ ...d, sounds: d.sounds.filter((x) => x.id !== sd.id) }))} hitSlop={8} accessibilityLabel={tr.common.remove}>
                                        <Icon name="trash" size={16} color={c.negative} />
                                    </Pressable>
                                </View>
                            ))}
                        </View>
                    ) : null}
                    <View style={s.wrap}>
                        {SOUND_EFFECTS.filter((fx) => !fx.variant).map((fx) => {
                            const on = hearing === `fx:${fx.id}`;
                            return (
                                <Pressable key={fx.id} onPress={() => hear(`fx:${fx.id}`, fx.source)} accessibilityRole="button" accessibilityLabel={tr.hand.sfx.listen(fx.name)}
                                    style={[s.fxChip, { backgroundColor: on ? c.accentSoft : e.chip, borderColor: on ? c.accentInk : 'transparent' }]}>
                                    <Icon name={on ? 'pause' : 'play'} size={12} color={on ? c.accentInk : e.fg} />
                                    <Text style={[s.chipText, { color: e.fg }]}>{fx.name}</Text>
                                    <Pressable onPress={() => addFx(fx.id, fx.name)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr.hand.sfx.add(fx.name)}
                                        style={[s.fxAdd, { backgroundColor: c.accent }]}>
                                        <Icon name="plus" size={12} color={c.onAccent} />
                                    </Pressable>
                                </Pressable>
                            );
                        })}
                    </View>
                </ScrollView>
            )}
        </Panel>
    );
}

function Row({ on, icon, title, sub, onPress, dashed = false, hearing = false, onHear }: {
    on: boolean; icon: IconName; title: string; sub?: string; onPress: () => void; dashed?: boolean;
    /** Given, the round icon is a play button that previews the track without picking it. */
    hearing?: boolean; onHear?: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const badge = { backgroundColor: on ? c.accent : e.panel };
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={[s.row, { backgroundColor: on ? c.accentSoft : dashed ? 'transparent' : e.chip }, dashed && { borderWidth: 1, borderStyle: 'dashed', borderColor: e.ring }]}>
            {onHear ? (
                <Pressable onPress={onHear} hitSlop={8} accessibilityRole="button" accessibilityLabel={hearing ? tr.editor.chrome.pause : tr.hand.sfx.listen(title)} style={[s.rowIcon, badge]}>
                    <Icon name={hearing ? 'pause' : 'play'} size={14} color={on ? c.onAccent : e.fg} />
                </Pressable>
            ) : <View style={[s.rowIcon, badge]}><Icon name={icon} size={14} color={on ? c.onAccent : e.fg} /></View>}
            <View style={{ flex: 1 }}>
                <Text style={[s.rowTitle, { color: e.fg }]} numberOfLines={1}>{title}</Text>
                {sub ? <Text style={[s.rowSub, { color: e.muted }]} numberOfLines={1}>{sub}</Text> : null}
            </View>
            {on ? <Icon name="check" size={18} color={c.accentInk} /> : null}
        </Pressable>
    );
}

// ── Layout, background, length ────────────────────────────────────────

function LayoutPanel({ tab, onTab, profile, shown, design, background, reelStyle, onProfile, onEdit, onDone }: {
    tab: LayoutTab; onTab: (t: LayoutTab) => void; profile: CreatorProfile; shown: CreatorProfile; design: EndCardDesign;
    background: string | null; reelStyle: ReturnType<typeof styleOf> | undefined;
    onProfile: (p: CreatorProfile) => void; onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void; onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const current = tab;
    return (
        <Panel tabs={[{ key: 'layouts', label: L().tabs.layouts }, { key: 'background', label: L().tabs.background }, { key: 'length', label: L().tabs.length }]}
            tab={current} onTab={onTab} onDone={onDone}>
            {current === 'layouts' ? (
                <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 10 }}>
                    <Text style={[s.hint, { color: e.muted }]}>{L().layoutsHint}</Text>
                    {design.hidden.length ? (
                        <View style={{ gap: 7 }}>
                            <Text style={[s.label, { color: e.muted }]}>{L().deleted}</Text>
                            <View style={s.wrap}>
                                {design.hidden.map((el) => (
                                    <Pressable key={el} onPress={() => { void Haptics.selectionAsync(); onEdit((d) => ({ ...d, hidden: d.hidden.filter((x) => x !== el) })); }}
                                        style={[s.chip, { backgroundColor: e.chip, flexDirection: 'row', alignItems: 'center', gap: 5 }]} accessibilityRole="button">
                                        <Icon name="plus" size={12} color={e.fg} />
                                        <Text style={[s.chipText, { color: e.fg }]}>{L().elements[el]}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        </View>
                    ) : null}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                        {END_CARDS.map((tpl) => {
                            const on = tpl.id === profile.outro;
                            return (
                                <Pressable key={tpl.id} onPress={() => { void Haptics.selectionAsync(); onProfile({ ...profile, outro: tpl.id as OutroTemplate }); }} style={{ alignItems: 'center', gap: 5 }} accessibilityRole="button" accessibilityState={{ selected: on }}>
                                    <View style={{ borderRadius: 10, borderWidth: 2, borderColor: on ? c.accentInk : 'transparent' }}>
                                        <Preview creator={{ ...shown, outro: tpl.id }} width={64} background={background} reelStyle={reelStyle} />
                                    </View>
                                    <Text style={[s.tileText, { color: on ? c.accentInk : e.muted }]}>{tpl.name}</Text>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                </ScrollView>
            ) : current === 'background' ? (
                <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 12 }}>
                    <Swatches label={L().primary} value={profile.primary} onPick={(v) => onProfile({ ...profile, primary: v })} />
                    <Swatches label={L().secondary} value={profile.secondary} onPick={(v) => onProfile({ ...profile, secondary: v })} />
                    <View style={[s.added, { backgroundColor: e.chip }]}>
                        <Icon name="image" size={14} color={e.fg} />
                        <Text style={[s.addedText, { color: e.fg }]}>{profile.art ? L().art : L().artNone}</Text>
                        {profile.art ? (
                            <Pressable onPress={() => onProfile({ ...profile, art: null })} hitSlop={8}><Text style={[s.linkText, { color: c.negative }]}>{tr.common.remove}</Text></Pressable>
                        ) : null}
                    </View>
                    <Text style={[s.hint, { color: e.muted }]}>{L().artHint}</Text>
                    {profile.art || design.kitId || endCardOf(profile.outro).blur ? <OverlaySlider template={profile.outro} design={design} onEdit={onEdit} /> : null}
                </ScrollView>
            ) : (
                <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 12 }}>
                    <SliderRow label={L().length}>
                        <Slider value={design.duration} min={MIN_LENGTH} max={MAX_LENGTH} step={0.5} format={secs} onChange={(v) => onEdit((d) => ({ ...d, duration: v }))} />
                    </SliderRow>
                    <Text style={[s.hint, { color: e.muted }]}>{L().lengthHint}</Text>
                </ScrollView>
            )}
        </Panel>
    );
}

/** The creator's style kits: one draws the card in its end card art and colours; its mascot and stickers add as layers. */
function KitTab({ design, hasArt, template, time, onEdit }: {
    design: EndCardDesign; hasArt: boolean; template: OutroTemplate; time: number; onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const kits = useKits().filter((k) => k.status === 'ready');
    const kit = kits.find((k) => k.id === design.kitId) ?? null;
    const pick = (k: Kit | null) => {
        void Haptics.selectionAsync();
        // A kit's stickers go with it.
        onEdit((d) => ({ ...d, kitId: k?.id ?? null, extras: d.extras.filter((x) => !x.kitPiece || x.kitPiece.kitId === k?.id) }));
    };
    const add = (piece: { piece: 'mascot' } | { sticker: string }, aspect: number, label: string) => {
        if (!kit) return;
        void Haptics.selectionAsync();
        const at = time >= design.duration - 0.05 ? 0.3 : Math.round(time * 100) / 100;
        const n = design.extras.filter((x) => x.kitPiece).length;
        const x: CardExtra = {
            id: newLayerId(), kind: 'image', kitPiece: { kitId: kit.id, ...piece } as CardExtra['kitPiece'], aspect, label,
            // Low on the card and off to the sides, clear of the avatar and handle; left first, as kit art puts its mascot bottom right.
            x: n % 2 ? 0.73 : 0.27, y: 0.78, scale: 0.7, anim: { in: 'pop', out: 'none', loop: 'none', at, speed: 0.4 },
        };
        onEdit((d) => ({ ...d, extras: [...d.extras, x] }));
    };
    return (
        <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 12 }}>
            <Text style={[s.hint, { color: e.muted }]}>{hasArt ? L().kitArtNote : L().kitHint}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                <Pressable onPress={() => pick(null)} style={{ width: 76, gap: 5 }} accessibilityRole="button" accessibilityState={{ selected: !kit }}>
                    <View style={[s.kitTile, { borderColor: !kit ? c.accentInk : e.line, borderWidth: !kit ? 2 : 1 }]}><Icon name="close" size={20} color={e.fg} /></View>
                    <Text style={[s.tileText, { color: !kit ? c.accentInk : e.muted, textAlign: 'center' }]}>{L().noKit}</Text>
                </Pressable>
                {kits.map((k) => {
                    const on = k.id === kit?.id;
                    return (
                        <Pressable key={k.id} onPress={() => pick(k)} style={{ width: 76, gap: 5 }} accessibilityRole="button" accessibilityState={{ selected: on }}>
                            <View style={[s.kitTile, { borderColor: on ? c.accentInk : e.line, borderWidth: on ? 2 : 1 }]}>
                                <Image source={k.source('endcard')} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
                            </View>
                            <Text style={[s.tileText, { color: on ? c.accentInk : e.muted, textAlign: 'center' }]} numberOfLines={1}>{k.name}</Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
            {kit ? (
                <>
                    <Text style={[s.label, { color: e.muted }]}>{L().kitPieces}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                        {[{ key: 'mascot', label: L().mascot, source: kit.source('mascot'), aspect: kit.pieces.mascot.w / kit.pieces.mascot.h, piece: { piece: 'mascot' as const } },
                            ...kit.pieces.stickers.flatMap((st) => {
                                const src = kit.stickerSource(st.name);
                                return src ? [{ key: st.name, label: st.name, source: src, aspect: st.w / st.h, piece: { sticker: st.name } }] : [];
                            })].map((p) => (
                            <Pressable key={p.key} onPress={() => add(p.piece, p.aspect, p.label)} style={{ width: 66, gap: 4 }} accessibilityRole="button" accessibilityLabel={L().addPiece(p.label)}>
                                <View style={[s.pieceTile, { backgroundColor: e.chip }]}>
                                    <Image source={p.source} style={{ width: 52, height: 52 }} contentFit="contain" transition={0} />
                                    <View style={s.pieceAdd}><Icon name="plus" size={11} color="#FFFFFF" /></View>
                                </View>
                                <Text style={[s.tileText, { color: e.muted, textAlign: 'center' }]} numberOfLines={1}>{p.label}</Text>
                            </Pressable>
                        ))}
                    </ScrollView>
                </>
            ) : null}
            {kit ? <OverlaySlider template={template} design={design} onEdit={onEdit} /> : null}
            {!kits.length ? <Text style={[s.hint, { color: e.muted }]}>{L().noKits}</Text> : null}
        </ScrollView>
    );
}

/** How dark the layer between the art and the card's pieces is; nothing for a layout that has none. */
function OverlaySlider({ template, design, onEdit }: { template: OutroTemplate; design: EndCardDesign; onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void }) {
    const e = useEditorColors();
    const { c } = useTheme();
    const value = overlayOf(template, design);
    if (value === null) return null;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    return (
        <View style={{ gap: 4 }}>
            <SliderRow label={L().overlay}>
                <Slider value={value} min={0} max={1} step={0.05} format={pct} onChange={(v) => onEdit((d) => ({ ...d, overlay: v }))} />
            </SliderRow>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={[s.hint, { color: e.muted, flex: 1 }]}>{L().overlayHint}</Text>
                {design.overlay !== null && design.overlay !== OVERLAY[template] ? (
                    <Pressable onPress={() => onEdit((d) => ({ ...d, overlay: null }))} hitSlop={8} accessibilityRole="button">
                        <Text style={[s.linkText, { color: c.accentInk }]}>{L().overlayReset}</Text>
                    </Pressable>
                ) : null}
            </View>
        </View>
    );
}

function Swatches({ label, value, onPick }: { label: string; value: string | null; onPick: (v: string) => void }) {
    const e = useEditorColors();
    const { c } = useTheme();
    return (
        <View style={{ gap: 7 }}>
            <Text style={[s.label, { color: e.muted }]}>{label}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {SWATCHES.map((hex) => (
                    <Pressable key={hex} onPress={() => { void Haptics.selectionAsync(); onPick(hex); }} accessibilityRole="button" accessibilityLabel={hex}
                        style={[s.swatch, { backgroundColor: hex, borderColor: value?.toUpperCase() === hex.toUpperCase() ? c.accentInk : e.line, borderWidth: value?.toUpperCase() === hex.toUpperCase() ? 3 : 1 }]} />
                ))}
            </ScrollView>
        </View>
    );
}

// ── Background ────────────────────────────────────────────────────────

/** The art behind the card brought to life: a camera move, effects over it, or the art itself animated by a video model. */
function BgPanel({ design, hasArt, animating, error, lift, onLiftStart, onLiftCancel, onLift, onEdit, onAnimate, onDone }: {
    design: EndCardDesign; hasArt: boolean; animating: boolean; error: string | null;
    lift: { box: Box | null; busy: boolean; error: string | null } | null;
    onLiftStart: () => void; onLiftCancel: () => void; onLift: (label: string) => void;
    onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void; onAnimate: (motion: string) => void; onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const [tab, setTab] = useState<'motion' | 'effects' | 'life' | 'lift'>(design.bg.video ? 'life' : 'motion');
    const [motion, setMotion] = useState('');
    const [label, setLabel] = useState('');
    const pick = (next: typeof tab) => { if (next !== 'lift') onLiftCancel(); setTab(next); };
    const B = L().bg;
    const bg = design.bg;
    const set = (patch: Partial<EndCardDesign['bg']>) => { void Haptics.selectionAsync(); onEdit((d) => ({ ...d, bg: { ...d.bg, ...patch } })); };
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const strength = (
        <SliderRow label={B.strength}>
            <Slider value={bg.strength} min={0.1} max={1} step={0.05} format={pct} onChange={(v) => onEdit((d) => ({ ...d, bg: { ...d.bg, strength: v } }))} />
        </SliderRow>
    );
    const chip = (key: string, label: string, on: boolean, onPress: () => void) => (
        <Pressable key={key} onPress={onPress} style={[s.chip, { backgroundColor: on ? c.accent : e.chip }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[s.chipText, { color: on ? c.onAccent : e.fg }]}>{label}</Text>
        </Pressable>
    );
    return (
        <Panel tabs={[{ key: 'motion', label: B.tabs.motion }, { key: 'effects', label: B.tabs.effects }, { key: 'lift', label: L().lift.tab }, { key: 'life', label: B.tabs.life }]} tab={tab} onTab={pick} onDone={onDone}>
            <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
                {tab === 'motion' ? (
                    <>
                        <Text style={[s.hint, { color: e.muted }]}>{bg.video ? B.lifeHint : B.hint}</Text>
                        <View style={s.wrap}>{BG_MOVES.map((m) => chip(m, B.moves[m], bg.move === m, () => set({ move: m })))}</View>
                        {bg.move !== 'none' ? strength : null}
                    </>
                ) : tab === 'lift' ? (
                    <>
                        <Text style={[s.hint, { color: e.muted }]}>{!hasArt ? B.needsArt : !lift ? L().lift.hint : !lift.box ? L().lift.draw : L().lift.name}</Text>
                        {hasArt && !lift ? (
                            <Pressable onPress={onLiftStart} accessibilityRole="button" style={[s.lifeBtn, { backgroundColor: c.accent }]}>
                                <Icon name="scan" size={15} color={c.onAccent} />
                                <Text style={[s.lifeText, { color: c.onAccent }]}>{L().lift.start}</Text>
                            </Pressable>
                        ) : null}
                        {lift?.box ? (
                            <>
                                <View style={[s.field, { backgroundColor: e.chip }]}>
                                    <TextInput value={label} onChangeText={setLabel} placeholder={L().lift.placeholder} placeholderTextColor={e.faint} style={[s.input, { color: e.fg }]}
                                        editable={!lift.busy} maxLength={60} returnKeyType="done" onSubmitEditing={() => { if (!lift.busy) onLift(label.trim()); }} />
                                </View>
                                <Pressable onPress={() => onLift(label.trim())} disabled={lift.busy} accessibilityRole="button"
                                    style={[s.lifeBtn, { backgroundColor: c.accent, opacity: lift.busy ? 0.6 : 1 }]}>
                                    {lift.busy ? <ActivityIndicator size="small" color={c.onAccent} /> : <Icon name="scissors" size={15} color={c.onAccent} />}
                                    <Text style={[s.lifeText, { color: c.onAccent }]}>{lift.busy ? L().lift.working : L().lift.go}</Text>
                                </Pressable>
                            </>
                        ) : null}
                        {lift && !lift.busy ? (
                            <Pressable onPress={onLiftCancel} hitSlop={8} style={{ alignSelf: 'center' }}><Text style={[s.linkText, { color: e.muted }]}>{tr.common.cancel}</Text></Pressable>
                        ) : null}
                        {lift?.error ? <Text style={[s.hint, { color: c.negative }]}>{lift.error}</Text> : null}
                    </>
                ) : tab === 'effects' ? (
                    <>
                        <Text style={[s.hint, { color: e.muted }]}>{B.hint}</Text>
                        <View style={s.wrap}>{BG_FX.map((f) => chip(f, B.fxs[f], bg.fx.includes(f), () => set({ fx: bg.fx.includes(f) ? bg.fx.filter((x) => x !== f) : [...bg.fx, f] })))}</View>
                        {bg.fx.length ? strength : null}
                    </>
                ) : (
                    <>
                        <Text style={[s.hint, { color: e.muted }]}>{hasArt ? B.lifeHint : B.needsArt}</Text>
                        {bg.video ? (
                            <View style={[s.added, { backgroundColor: e.chip }]}>
                                <Icon name="film" size={14} color={e.fg} />
                                <Text style={[s.addedText, { color: e.fg }]} numberOfLines={2}>{bg.video.motion || B.alive}</Text>
                                <Pressable onPress={() => set({ video: null })} hitSlop={8}><Text style={[s.linkText, { color: c.negative }]}>{B.remove}</Text></Pressable>
                            </View>
                        ) : null}
                        {hasArt ? (
                            <>
                                <View style={[s.field, { backgroundColor: e.chip }]}>
                                    <TextInput value={motion} onChangeText={setMotion} placeholder={B.placeholder} placeholderTextColor={e.faint} style={[s.input, { color: e.fg }]}
                                        editable={!animating} maxLength={200} returnKeyType="done" onSubmitEditing={() => { if (motion.trim() && !animating) onAnimate(motion.trim()); }} />
                                </View>
                                <Pressable onPress={() => onAnimate(motion.trim())} disabled={!motion.trim() || animating} accessibilityRole="button"
                                    style={[s.lifeBtn, { backgroundColor: c.accent, opacity: !motion.trim() || animating ? 0.5 : 1 }]}>
                                    {animating ? <ActivityIndicator size="small" color={c.onAccent} /> : <Icon name="sparkles" size={15} color={c.onAccent} />}
                                    <Text style={[s.lifeText, { color: c.onAccent }]}>{animating ? B.working : B.animate}</Text>
                                </Pressable>
                            </>
                        ) : null}
                        {error ? <Text style={[s.hint, { color: c.negative }]}>{error}</Text> : null}
                    </>
                )}
            </ScrollView>
        </Panel>
    );
}

/** A box on the card, as fractions of it. */
interface Box { x: number; y: number; w: number; h: number }

/** Drawing a box around something in the background with a finger, over the whole card. */
function BoxDraw({ w, h, box, busy, onBox }: { w: number; h: number; box: Box | null; busy: boolean; onBox: (b: Box) => void }) {
    const live = useRef({ w, h, onBox, busy });
    live.current = { w, h, onBox, busy };
    const start = useRef({ x: 0, y: 0 });
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const pan = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => !live.current.busy,
        onMoveShouldSetPanResponder: () => !live.current.busy,
        onPanResponderGrant: (ev) => { start.current = { x: ev.nativeEvent.locationX, y: ev.nativeEvent.locationY }; },
        onPanResponderMove: (_, g) => {
            const { w: W, h: H } = live.current;
            const x0 = start.current.x, y0 = start.current.y, x1 = x0 + g.dx, y1 = y0 + g.dy;
            live.current.onBox({ x: clamp01(Math.min(x0, x1) / W), y: clamp01(Math.min(y0, y1) / H), w: Math.abs(x1 - x0) / W, h: Math.abs(y1 - y0) / H });
        },
    })).current;
    return (
        <View {...pan.panHandlers} style={[StyleSheet.absoluteFill, { backgroundColor: box ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.12)' }]}>
            {box ? (
                <View pointerEvents="none" style={[s.liftBox, { left: box.x * w, top: box.y * h, width: box.w * w, height: box.h * h }]}>
                    {busy ? <ActivityIndicator color="#FFFFFF" /> : null}
                </View>
            ) : null}
        </View>
    );
}

// ── Edit what's picked ────────────────────────────────────────────────

const TEXT_COLOURS = ['#FFFFFF', '#000000', '#FFD54A', '#F26B1D', '#FF4D8D', '#7C5CFF', '#2F80ED', '#22C55E'];

/** The picked button, line or added text: its words, and for a text its colour and size. */
function EditPanel({ selected, profile, design, onProfile, onEdit, onDone }: {
    selected: string; profile: CreatorProfile; design: EndCardDesign;
    onProfile: (p: CreatorProfile) => void; onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void; onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const extra = selected.startsWith('x:') ? design.extras.find((x) => x.id === selected.slice(2)) : undefined;
    const field = selected === 'el:cta' ? 'cta' : selected === 'el:line' ? 'platforms' : null;
    const saved = extra ? extra.text ?? '' : field ? profile[field] : '';
    // Kept here while typing, so a sentence is one undo step, not one per letter.
    const [text, setText] = useState(saved);
    const keep = () => {
        const words = text.trim();
        if (words === saved || (!words && extra)) return;
        if (extra) onEdit((d) => ({ ...d, extras: d.extras.map((x) => (x.id === extra.id ? { ...x, text: words } : x)) }));
        else if (field) onProfile({ ...profile, [field]: words });
    };
    const setExtra = (patch: Partial<CardExtra>) => {
        if (!extra) return;
        void Haptics.selectionAsync();
        onEdit((d) => ({ ...d, extras: d.extras.map((x) => (x.id === extra.id ? { ...x, ...patch } : x)) }));
    };
    const label = extra ? L().tabs.text : selected === 'el:cta' ? L().elements.cta : L().elements.line;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    return (
        <Panel tabs={[{ key: 'edit', label }]} tab="edit" onTab={() => {}} onDone={() => { keep(); onDone(); }}>
            <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
                <View style={[s.field, { backgroundColor: e.chip }]}>
                    <TextInput value={text} onChangeText={setText} onEndEditing={keep} onSubmitEditing={keep} returnKeyType="done" maxLength={60}
                        placeholder={extra ? L().textPlaceholder : label} placeholderTextColor={e.faint} style={[s.input, { color: e.fg }]} autoFocus={!!field} />
                </View>
                {extra ? (
                    <>
                        <View style={{ gap: 7 }}>
                            <Text style={[s.label, { color: e.muted }]}>{L().colour}</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
                                {TEXT_COLOURS.map((hex) => {
                                    const on = (extra.color ?? '#FFFFFF').toUpperCase() === hex;
                                    return (
                                        <Pressable key={hex} onPress={() => setExtra({ color: hex })} accessibilityRole="button" accessibilityLabel={hex}
                                            style={[s.swatch, { backgroundColor: hex, borderColor: on ? c.accentInk : e.line, borderWidth: on ? 3 : 1 }]} />
                                    );
                                })}
                            </ScrollView>
                        </View>
                        <SliderRow label={L().size}>
                            <Slider value={extra.scale} min={0.3} max={3} step={0.05} format={pct} onChange={(v) => onEdit((d) => ({ ...d, extras: d.extras.map((x) => (x.id === extra.id ? { ...x, scale: v } : x)) }))} />
                        </SliderRow>
                    </>
                ) : null}
            </ScrollView>
        </Panel>
    );
}

// ── Text ──────────────────────────────────────────────────────────────

const POSITIONS = { top: 0.17, middle: 0.5, bottom: 0.8 } as const;

function TextPanel({ design, time, onEdit, onAnimate, onDone }: {
    design: EndCardDesign; time: number; onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void; onAnimate: (id: string) => void; onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const [text, setText] = useState('');
    const [where, setWhere] = useState<keyof typeof POSITIONS>('top');
    const add = () => {
        const words = text.trim();
        if (!words) return;
        void Haptics.selectionAsync();
        const at = time >= design.duration - 0.05 ? 0.3 : Math.round(time * 100) / 100;
        const x: CardExtra = { id: newLayerId(), kind: 'text', text: words, x: 0.5, y: POSITIONS[where], scale: 1, anim: { in: 'pop', out: 'none', loop: 'none', at, speed: 0.4 } };
        onEdit((d) => ({ ...d, extras: [...d.extras, x] }));
        setText('');
    };
    return (
        <Panel tabs={[{ key: 'text', label: L().tabs.text }]} tab="text" onTab={() => {}} onDone={onDone}>
            <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
                <View style={[s.field, { backgroundColor: e.chip }]}>
                    <TextInput value={text} onChangeText={setText} placeholder={L().textPlaceholder} placeholderTextColor={e.faint} style={[s.input, { color: e.fg }]} onSubmitEditing={add} returnKeyType="done" maxLength={60} />
                    <Pressable onPress={add} disabled={!text.trim()} style={[s.addBtn, { backgroundColor: c.accent, opacity: text.trim() ? 1 : 0.4 }]} accessibilityRole="button">
                        <Icon name="plus" size={16} color={c.onAccent} />
                    </Pressable>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(Object.keys(POSITIONS) as (keyof typeof POSITIONS)[]).map((p) => (
                        <Pressable key={p} onPress={() => setWhere(p)} style={[s.chip, { backgroundColor: where === p ? c.accent : e.chip }]} accessibilityRole="button">
                            <Text style={[s.chipText, { color: where === p ? c.onAccent : e.fg }]}>{L().positions[p]}</Text>
                        </Pressable>
                    ))}
                </View>
                {design.extras.map((x) => (
                    <View key={x.id} style={[s.added, { backgroundColor: e.chip }]}>
                        <Icon name={x.kind === 'image' ? 'image' : 'type'} size={14} color={e.fg} />
                        <Text style={[s.addedText, { color: e.fg }]} numberOfLines={1}>{x.text ?? x.label}</Text>
                        <Pressable onPress={() => onAnimate(x.id)} hitSlop={8} accessibilityLabel={L().tools.animate}><Icon name="wand" size={16} color={c.accentInk} /></Pressable>
                        <Pressable onPress={() => onEdit((d) => ({ ...d, extras: d.extras.filter((y) => y.id !== x.id) }))} hitSlop={8} accessibilityLabel={tr.common.remove}><Icon name="trash" size={16} color={c.negative} /></Pressable>
                    </View>
                ))}
            </ScrollView>
        </Panel>
    );
}

/** A slider under its label; the slider shows its own value. */
function SliderRow({ label, children }: { label: string; children: React.ReactNode }) {
    const e = useEditorColors();
    return (
        <View style={{ gap: 2 }}>
            <Text style={[s.label, { color: e.muted }]}>{label}</Text>
            {children}
        </View>
    );
}

const s = StyleSheet.create({
    screen: { flex: 1 },
    stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    lengthChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: radius.full },
    mono: { fontFamily: font.monoMedium, fontSize: 12 },
    ruler: { height: 28, marginTop: 2, justifyContent: 'center' },
    rulerText: { position: 'absolute', top: 8, fontFamily: font.monoMedium, fontSize: 10 },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.full },
    chipText: { fontFamily: font.sansMedium, fontSize: 13 },
    liftBox: { position: 'absolute', borderWidth: 2, borderColor: '#7C5CFF', borderStyle: 'dashed', borderRadius: 6, backgroundColor: 'rgba(124,92,255,0.12)', alignItems: 'center', justifyContent: 'center' },
    lifeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: radius.full },
    lifeText: { fontFamily: font.sansSemiBold, fontSize: 14 },
    fxChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 11, paddingRight: 5, paddingVertical: 5, borderRadius: radius.full, borderWidth: 1 },
    fxAdd: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: { width: '31.5%', height: 58, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', gap: 4 },
    tileText: { fontFamily: font.sansMedium, fontSize: 12 },
    link: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    linkText: { fontFamily: font.sansSemiBold, fontSize: 13 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12 },
    rowIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    rowTitle: { fontFamily: font.sansSemiBold, fontSize: 14 },
    rowSub: { fontFamily: font.sans, fontSize: 12 },
    hint: { fontFamily: font.sans, fontSize: 12 },
    label: { fontFamily: font.sansMedium, fontSize: 11, letterSpacing: 0.3 },
    added: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10 },
    addedText: { flex: 1, fontFamily: font.sansMedium, fontSize: 13 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    swatch: { width: 32, height: 32, borderRadius: 16 },
    kitTile: { width: 76, height: 112, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    pieceTile: { height: 62, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    pieceAdd: { position: 'absolute', right: 4, bottom: 4, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
    field: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, paddingLeft: 14, borderRadius: 23 },
    input: { flex: 1, fontFamily: font.sans, fontSize: 15, paddingVertical: 6 },
    addBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
