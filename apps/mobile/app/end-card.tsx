// app/end-card.tsx
//
// The end card editor (Figma "End card editor", EC 2–6): the creator's end card
// as a short reel of its own, opened from Profile → Your brand and from a hand
// reel's End card tool. The card plays on the stage; the timeline has a lane
// per element (avatar, @handle, button, line) and per added text, with its
// animation, and lanes for the music and each sound. Tools: Layout (the
// templates as starting points, the background, the length), Animate (how each
// element comes in, goes and loops), Music & sounds, Text, and Chat, which does
// any of it from a sentence. Every change is one undo step; Save keeps it on
// the profile (lib/hand/creator) and every reel ends on it.

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { Panel, Slider, Toolbar, useEditorColors, type ToolItem } from '@/components/editor/chrome';
import { END_CARDS, EndCard, endCardOf } from '@/components/hand/end-card';
import { Preview } from '@/components/hand/creator-form';
import { BrandChatSheet } from '@/components/hand/brand-chat-sheet';
import { LibraryPanel, type PickedAsset } from '@/components/hand/library-panel';
import { CANVAS_H, CANVAS_W } from '@/components/hand/reel-overlay';
import { frameAt } from '@/components/hand/reel-preview';
import { cleanHandle, getCreator, newCreator, setCreator, type CreatorProfile, type OutroTemplate } from '@/lib/hand/creator';
import {
    ANIM_INS, CARD_ELEMENTS, MAX_LENGTH, MIN_LENGTH, normalizeDesign,
    type Anim, type AnimIn, type CardElement, type CardExtra, type EndCardDesign,
} from '@/lib/hand/end-card-design';
import { MUSIC_BEDS, moodOf, musicBed, useEndCardSounds } from '@/lib/hand/end-card-music';
import { SOUND_EFFECTS } from '@/lib/hand/sfx';
import { useLayerSounds } from '@/lib/hand/layer-sounds';
import { extractSound } from '@/lib/hand/video';
import { allDrafts, newLayerId, styleOf } from '@/lib/hand/store';
import { SWATCHES } from '@/lib/hand/style';
import { formatNumber, t as tr } from '@/lib/i18n';

const L = () => tr.hand.endCard;
type PanelKey = 'layout' | 'animate' | 'music' | 'text' | 'own-music';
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
    const { c } = useTheme();
    const e = useEditorColors();
    const { chat } = useLocalSearchParams<{ chat?: string }>();
    const { width: SW } = useWindowDimensions();

    // The profile being edited, with an undo history; Save keeps it.
    const [profile, setProfile] = useState<CreatorProfile>(() => getCreator() ?? newCreator());
    const past = useRef<CreatorProfile[]>([]);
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

    // Playback: the card's own clock, with its music and sounds.
    const [time, setTime] = useState(design.duration);
    const [playing, setPlaying] = useState(false);
    useEffect(() => {
        if (!playing) return;
        let last = Date.now();
        const timer = setInterval(() => {
            const now = Date.now();
            setTime((x) => {
                const next = x + (now - last) / 1000;
                if (next >= design.duration) { setPlaying(false); return design.duration; }
                return next;
            });
            last = now;
        }, 1000 / 30);
        return () => clearInterval(timer);
    }, [playing, design.duration]);
    const play = () => {
        void Haptics.selectionAsync();
        if (playing) { setPlaying(false); return; }
        if (time >= design.duration - 0.05) setTime(0);
        setPlaying(true);
    };
    useLayerSounds(useEndCardSounds(design, 0), time, playing, false);

    const [panel, setPanel] = useState<PanelKey | null>(null);
    const [layoutTab, setLayoutTab] = useState<LayoutTab>('layouts');
    const [target, setTarget] = useState<Target>({ kind: 'element', el: 'handle' });
    const [chatOpen, setChatOpen] = useState(chat === '1');
    const [stageH, setStageH] = useState(0);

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

    const elements = CARD_ELEMENTS.filter((k) => (k === 'cta' ? !!profile.cta : k === 'line' ? !!profile.platforms : true));
    const openAnimate = (tg: Target) => { setTarget(tg); setPanel('animate'); void Haptics.selectionAsync(); };
    const tools: ToolItem[] = [
        { key: 'layout', label: L().tools.layout, icon: 'layers', active: panel === 'layout' },
        { key: 'animate', label: L().tools.animate, icon: 'wand', active: panel === 'animate' },
        { key: 'music', label: L().tools.music, icon: 'music', active: panel === 'music' },
        { key: 'text', label: L().tools.text, icon: 'type', active: panel === 'text' },
    ];

    const cardH = Math.max(120, stageH - 24);
    const cardW = (cardH * CANVAS_W) / CANVAS_H;
    const k = cardW / CANVAS_W;
    const blur = endCardOf(profile.outro).blur;

    return (
        <View style={[s.screen, { backgroundColor: e.deck, paddingTop: insets.top }]}>
            <View style={s.top}>
                <Pressable onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel={tr.common.close}><Icon name="close" size={24} color={e.fg} /></Pressable>
                <Text style={[s.title, { color: e.fg }]}>{L().title}</Text>
                <Pressable onPress={save} style={[s.save, { backgroundColor: c.accent }]} accessibilityRole="button"><Text style={s.saveText}>{tr.common.save}</Text></Pressable>
            </View>

            <View style={[s.stage, { backgroundColor: e.stage }]} onLayout={(ev) => setStageH(ev.nativeEvent.layout.height)}>
                {stageH ? (
                    <Pressable onPress={play} style={{ width: cardW, height: cardH, borderRadius: 10, overflow: 'hidden' }} accessibilityRole="button" accessibilityLabel={playing ? tr.editor.chrome.pause : tr.editor.chrome.play}>
                        {background
                            ? <Image source={{ uri: background }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={blur ? 16 : 0} transition={0} />
                            : <LinearGradient colors={['#1F5C45', '#0B241B']} style={StyleSheet.absoluteFill} />}
                        <View style={{ width: CANVAS_W, height: CANVAS_H, transform: [{ scale: k }], transformOrigin: 'top left' }}>
                            <EndCard creator={shown} reelStyle={reelStyle} t={time} />
                        </View>
                    </Pressable>
                ) : null}
                <Pressable onPress={() => { setPanel('layout'); setLayoutTab('length'); }} style={[s.lengthChip, { backgroundColor: e.chip }]} accessibilityRole="button">
                    <Icon name="clock" size={13} color={e.muted} />
                    <Text style={[s.mono, { color: e.fg }]}>{secs(design.duration)}</Text>
                </Pressable>
            </View>

            <View style={s.playback}>
                <Text style={[s.mono, { color: e.fg, width: 110 }]}>{`${secs(Math.min(time, design.duration))} / ${secs(design.duration)}`}</Text>
                <Pressable onPress={play} hitSlop={10} accessibilityRole="button" accessibilityLabel={playing ? tr.editor.chrome.pause : tr.editor.chrome.play}>
                    <Icon name={playing ? 'pause' : 'play'} size={24} color={e.fg} />
                </Pressable>
                <View style={{ flexDirection: 'row', gap: 18, width: 110, justifyContent: 'flex-end' }}>
                    <Pressable onPress={() => travel('undo')} disabled={!past.current.length} hitSlop={8} accessibilityLabel={tr.editor.chrome.undo}><Icon name="undo" size={20} color={past.current.length ? e.fg : e.faint} /></Pressable>
                    <Pressable onPress={() => travel('redo')} disabled={!future.current.length} hitSlop={8} accessibilityLabel={tr.editor.chrome.redo}><Icon name="redo" size={20} color={future.current.length ? e.fg : e.faint} /></Pressable>
                </View>
            </View>

            <View style={{ height: 356 + insets.bottom }}>
                {panel === 'animate' ? (
                    <AnimatePanel design={design} target={target} elements={elements} onTarget={setTarget} onEdit={edit} profile={profile} onDone={() => setPanel(null)} />
                ) : panel === 'music' ? (
                    <MusicPanel design={design} time={time} onEdit={edit} onOwn={() => setPanel('own-music')} onDone={() => setPanel(null)} />
                ) : panel === 'own-music' ? (
                    <LibraryPanel kind="video" title={L().ownSound} hint={L().ownSoundHint} onPick={(a) => addOwnMusic(a, edit).then(() => setPanel('music'))} onDone={() => setPanel('music')} />
                ) : panel === 'layout' ? (
                    <LayoutPanel tab={layoutTab} onTab={setLayoutTab} profile={profile} shown={shown} design={design} background={background} reelStyle={reelStyle} onProfile={commit} onEdit={edit} onDone={() => setPanel(null)} />
                ) : panel === 'text' ? (
                    <TextPanel design={design} time={time} onEdit={edit} onAnimate={(id) => openAnimate({ kind: 'extra', id })} onDone={() => setPanel(null)} />
                ) : (
                    <>
                        <Timeline design={design} profile={profile} elements={elements} time={time} width={SW - 32}
                            onSeek={(x) => { setPlaying(false); setTime(x); }}
                            onElement={(el) => openAnimate({ kind: 'element', el })} onExtra={(id) => openAnimate({ kind: 'extra', id })} onAudio={() => setPanel('music')} />
                        <Toolbar items={tools} onPress={(key) => setPanel(key as PanelKey)} more
                            pinned={{ label: tr.hand.chat.tool, icon: 'sparkles', onPress: () => { setPlaying(false); setChatOpen(true); } }} />
                    </>
                )}
            </View>

            <BrandChatSheet visible={chatOpen} value={profile} onChange={commit} background={background} reelStyle={reelStyle} onClose={() => setChatOpen(false)} editor />
        </View>
    );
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

function Timeline({ design, profile, elements, time, width, onSeek, onElement, onExtra, onAudio }: {
    design: EndCardDesign; profile: CreatorProfile; elements: CardElement[]; time: number; width: number;
    onSeek: (t: number) => void; onElement: (el: CardElement) => void; onExtra: (id: string) => void; onAudio: () => void;
}) {
    const e = useEditorColors();
    const { c } = useTheme();
    const px = width / design.duration;
    const elLabel = (el: CardElement) => (el === 'handle' ? `@${cleanHandle(profile.handle) || tr.hand.creator.sampleHandle}` : L().elements[el]);
    const bar = (key: string, from: number, to: number, color: string, icon: IconName, label: string, badge: string | null, onPress: () => void) => (
        <View key={key} style={s.lane}>
            <Pressable onPress={onPress} style={[s.bar, { left: from * px, width: Math.max(44, (to - from) * px), backgroundColor: color }]} accessibilityRole="button" accessibilityLabel={label}>
                <Icon name={icon} size={13} color="#FFFFFF" />
                <Text style={s.barText} numberOfLines={1}>{label}</Text>
                {badge ? <View style={s.badge}><Icon name="wand" size={10} color="#FFFFFF" /><Text style={s.badgeText}>{badge}</Text></View> : null}
            </Pressable>
        </View>
    );
    const animName = (a: Anim) => (a.in === 'none' ? null : L().anims[a.in]);
    return (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 6 }}>
            <Pressable onPress={(ev) => onSeek(Math.max(0, Math.min(design.duration, ev.nativeEvent.locationX / px)))} style={s.ruler}>
                {Array.from({ length: Math.floor(design.duration) + 1 }, (_, i) => (
                    <Text key={i} style={[s.rulerText, { color: e.muted, left: Math.min(width - 16, i * px) }]}>{`${i}s`}</Text>
                ))}
            </Pressable>
            {elements.map((el) => bar(el, design.anims[el].at, design.duration, LANE_COLORS[el], ELEMENT_ICON[el], elLabel(el), animName(design.anims[el]), () => onElement(el)))}
            {design.extras.map((x) => bar(x.id, x.anim.at, design.duration, '#F26B1D', x.kind === 'image' ? 'image' : 'type', x.text ?? x.label ?? '', animName(x.anim), () => onExtra(x.id)))}
            {design.music ? bar('music', 0, design.duration, '#16A34A', 'music', design.music.name, design.music.fadeOut ? L().fadeOut : null, onAudio) : null}
            {design.sounds.map((sd) => bar(sd.id, sd.at, Math.min(design.duration, sd.at + 0.8), '#2F80ED', 'zap', sd.name, null, onAudio))}
            <View pointerEvents="none" style={[s.playhead, { left: 16 + Math.min(time, design.duration) * px, backgroundColor: c.text }]} />
        </ScrollView>
    );
}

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
            : (['none', 'pulse'] as const).map((a) => ({ key: a, label: a === 'none' ? L().anims.none : L().anims.pulse, icon: a === 'none' ? 'close' : 'heart', on: anim.loop === a, apply: () => set({ loop: a }) }));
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
                <SliderRow label={L().speed} value={secs(anim.speed)}>
                    <Slider value={anim.speed} min={0.15} max={1.2} step={0.05} format={secs} onChange={(v) => set({ speed: v })} />
                </SliderRow>
                <SliderRow label={L().startsAt} value={secs(anim.at)}>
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

function MusicPanel({ design, time, onEdit, onOwn, onDone }: {
    design: EndCardDesign; time: number; onEdit: (fn: (d: EndCardDesign) => EndCardDesign) => void; onOwn: () => void; onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const [tab, setTab] = useState<'music' | 'sounds'>('music');
    const music = design.music;
    const pick = (id: string | null) => {
        void Haptics.selectionAsync();
        const bed = id ? musicBed(id) : undefined;
        onEdit((d) => ({ ...d, music: bed ? { id: bed.id, name: bed.name, volume: d.music?.volume ?? 0.8, fadeOut: d.music?.fadeOut ?? true } : null }));
    };
    const addFx = (id: string, name: string) => {
        void Haptics.selectionAsync();
        const at = time >= design.duration - 0.05 ? 0 : Math.round(time * 100) / 100;
        onEdit((d) => ({ ...d, sounds: [...d.sounds, { id: newLayerId(), fx: id, name, at, volume: 1 }] }));
    };
    return (
        <Panel tabs={[{ key: 'music', label: L().tabs.music }, { key: 'sounds', label: L().tabs.sounds }]} tab={tab} onTab={setTab} onDone={onDone}>
            {tab === 'music' ? (
                <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 6 }} showsVerticalScrollIndicator={false}>
                    <Row on={!music} icon="close" title={L().noMusic} onPress={() => pick(null)} />
                    {MUSIC_BEDS.map((m) => (
                        <Row key={m.id} on={music?.id === m.id} icon="play" title={m.name} sub={moodOf(m.id)} onPress={() => pick(m.id)} />
                    ))}
                    {music && !musicBed(music.id) ? <Row on icon="music" title={music.name} sub={L().ownSound} onPress={() => {}} /> : null}
                    <Row on={false} icon="film" title={L().ownSound} sub={L().ownSoundHint} onPress={onOwn} dashed />
                    {music ? (
                        <>
                            <SliderRow label={L().volume} value={`${Math.round(music.volume * 100)}%`}>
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
                        {SOUND_EFFECTS.filter((fx) => !fx.variant).map((fx) => (
                            <Pressable key={fx.id} onPress={() => addFx(fx.id, fx.name)} style={[s.chip, { backgroundColor: e.chip }]} accessibilityRole="button">
                                <Text style={[s.chipText, { color: e.fg }]}>{fx.name}</Text>
                            </Pressable>
                        ))}
                    </View>
                </ScrollView>
            )}
        </Panel>
    );
}

function Row({ on, icon, title, sub, onPress, dashed = false }: { on: boolean; icon: IconName; title: string; sub?: string; onPress: () => void; dashed?: boolean }) {
    const { c } = useTheme();
    const e = useEditorColors();
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={[s.row, { backgroundColor: on ? c.accentSoft : dashed ? 'transparent' : e.chip }, dashed && { borderWidth: 1, borderStyle: 'dashed', borderColor: e.ring }]}>
            <View style={[s.rowIcon, { backgroundColor: on ? c.accent : e.panel }]}><Icon name={icon} size={14} color={on ? c.onAccent : e.fg} /></View>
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
                </ScrollView>
            ) : (
                <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 16, gap: 12 }}>
                    <SliderRow label={L().length} value={secs(design.duration)}>
                        <Slider value={design.duration} min={MIN_LENGTH} max={MAX_LENGTH} step={0.5} format={secs} onChange={(v) => onEdit((d) => ({ ...d, duration: v }))} />
                    </SliderRow>
                    <Text style={[s.hint, { color: e.muted }]}>{L().lengthHint}</Text>
                </ScrollView>
            )}
        </Panel>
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

function SliderRow({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
    const e = useEditorColors();
    return (
        <View style={{ gap: 2 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={[s.label, { color: e.muted }]}>{label}</Text>
                <Text style={[s.mono, { color: e.fg }]}>{value}</Text>
            </View>
            {children}
        </View>
    );
}

const s = StyleSheet.create({
    screen: { flex: 1 },
    top: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
    title: { fontFamily: font.sansSemiBold, fontSize: 17, position: 'absolute', left: 0, right: 0, textAlign: 'center' },
    save: { paddingHorizontal: 16, height: 35, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
    saveText: { fontFamily: font.sansSemiBold, fontSize: 15, color: '#FFFFFF' },
    stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    lengthChip: { position: 'absolute', top: 10, right: 16, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: radius.full },
    mono: { fontFamily: font.monoMedium, fontSize: 12 },
    playback: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
    ruler: { height: 16 },
    rulerText: { position: 'absolute', top: 0, fontFamily: font.monoMedium, fontSize: 10 },
    lane: { height: 26 },
    bar: { position: 'absolute', top: 0, height: 26, borderRadius: 7, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, overflow: 'hidden' },
    barText: { fontFamily: font.sansSemiBold, fontSize: 11, color: '#FFFFFF', flexShrink: 1 },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.full, backgroundColor: 'rgba(255,255,255,0.22)' },
    badgeText: { fontFamily: font.sansSemiBold, fontSize: 9, color: '#FFFFFF' },
    playhead: { position: 'absolute', top: 6, bottom: 0, width: 2 },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.full },
    chipText: { fontFamily: font.sansMedium, fontSize: 13 },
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
    field: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, paddingLeft: 14, borderRadius: 23 },
    input: { flex: 1, fontFamily: font.sans, fontSize: 15, paddingVertical: 6 },
    addBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
