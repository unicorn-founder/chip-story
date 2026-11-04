// app/editor.tsx
//
// The one editor (Figma "v2 · Editor — story, stats tool" and the "Editor states
// & templates" row): a 9:16 canvas holding a template — the stack story, the
// stack chart poster or the recap collage — with text, stickers and GIFs on
// top, a context row for the active tool, and the tool tray. Export renders an
// image (or a 6-second video when a GIF is on it), saves it to Photos and opens
// "Ready to post". Layouts auto-save per event and template.
//
//   /editor?snapshotId=…            the story for that stack
//   /editor?eventId=…&template=chart|recap|story
//   &sheet=stickers|gifs|media|text|share|export   opens a state (Add a moment, screenshot builds)
//
// snapshot-detail, event-chart-share and busto-share redirect here.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import type { GiphyMedia } from '@giphy/react-native-sdk';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { Pill, StatePanel } from '@/components/cs/layout';
import { analytics } from '@/services/mixpanel';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import type { EventResult } from '@/services/events';
import {
    ASPECT, BASE_W, CHART_THEMES, OUTPUT, TEXT_COLORS, TEXT_FONTS, newId, sticker,
    type Doc, type El, type StatKey, type StickerEl, type StickerTheme, type Template, type TextEl, type Tool,
} from '@/components/editor/model';
import { bigBlinds, averageStack, loadEditorData, type EditorData, type EditorSnap } from '@/components/editor/data';
import { EditorCanvas, type DragState } from '@/components/editor/canvas';
import { CHART_SWATCH } from '@/components/editor/templates';
import { TEXT_FAMILY } from '@/components/editor/stickers';
import { GifSheet, MediaSheet, ReadySheet, RenderingOverlay, StickersSheet } from '@/components/editor/sheets';
import { HAND_REEL_ROUTE } from '@/lib/hand/routes';
import { cancelRender, renderImage, renderVideo, saveToPhotos, shareTo, type Rendered, type ShareTarget } from '@/components/editor/export';

const { width: SW, height: SH } = Dimensions.get('window');
const HEADER_H = 56;
const CONTEXT_H = 112;
const TRAY_H = 62;

const TITLE: Record<Template, string> = { story: 'Stack story', chart: 'Stack chart', recap: 'Recap' };
const TOOLS: { key: Tool; label: string; icon: IconName }[] = [
    { key: 'templates', label: 'Templates', icon: 'layers' },
    { key: 'text', label: 'Text', icon: 'type' },
    { key: 'stats', label: 'Stats', icon: 'trending-up' },
    { key: 'stickers', label: 'Stickers', icon: 'star' },
    { key: 'media', label: 'Media', icon: 'image' },
    { key: 'gif', label: 'GIF', icon: 'sparkles' },
];
const STAT_PILLS: { key: StatKey; label: string }[] = [
    { key: 'stack', label: 'Stack' }, { key: 'bb', label: 'BB' }, { key: 'players', label: 'Players' }, { key: 'avg', label: 'Avg' }, { key: 'chart', label: 'Chart' },
];
const RESULTS: { key: EventResult; label: string }[] = [
    { key: 'cashed', label: 'Cashed' }, { key: 'busted', label: 'Busted' }, { key: 'won', label: 'Won' },
];
const PHOTO_COUNTS = [1, 2, 4, 6];

const storageKey = (eventId: string, template: Template) => `editor_doc_v2_${eventId}_${template}`;

export default function EditorScreen() {
    return (
        <AppThemeProvider>
            <Editor />
        </AppThemeProvider>
    );
}

type TextDraft = { id: string | null; text: string; font: TextEl['font']; color: string; bg: boolean; cx: number; cy: number; scale: number; rotation: number };

function Editor() {
    const params = useLocalSearchParams<{ snapshotId?: string; eventId?: string; template?: Template; sheet?: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);

    const [data, setData] = useState<EditorData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [template, setTemplate] = useState<Template>(params.template ?? 'story');
    const [docs, setDocs] = useState<Partial<Record<Template, Doc>>>({});
    const [tool, setTool] = useState<Tool>(params.template && params.template !== 'story' ? 'templates' : 'stats');
    const [sheet, setSheet] = useState<'stickers' | 'gif' | 'media' | null>(null);
    const [stickerTheme, setStickerTheme] = useState<StickerTheme>('ink');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [drag, setDrag] = useState<DragState>({ dragging: false, overTrash: false, centered: false });
    const [draft, setDraft] = useState<TextDraft | null>(null);
    const [kb, setKb] = useState(0);
    const [rendering, setRendering] = useState<number | null>(null);
    const [ready, setReady] = useState<{ file: Rendered; saved: boolean } | null>(null);
    const [busy, setBusy] = useState(false);

    const canvasRef = useRef<View>(null);
    const cancelled = useRef(false);
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // ── Load ───────────────────────────────────────────────────────────
    useEffect(() => {
        loadEditorData({ snapshotId: params.snapshotId, eventId: params.eventId })
            .then(async (d) => {
                const stored = SCREENSHOT_MODE ? [] : await AsyncStorage.multiGet((['story', 'chart', 'recap'] as Template[]).map((x) => storageKey(d.event.id, x)));
                const next: Partial<Record<Template, Doc>> = {};
                (['story', 'chart', 'recap'] as Template[]).forEach((x, i) => {
                    const raw = stored[i]?.[1];
                    next[x] = raw ? { ...defaultDoc(x, d), ...(JSON.parse(raw) as Doc) } : defaultDoc(x, d);
                });
                if (params.snapshotId && next.story) next.story = { ...next.story, snapshotId: params.snapshotId, photoUri: null };
                setDocs(next);
                setData(d);
                openScreenshotState(params.sheet);
            })
            .catch((e) => setError(e instanceof Error ? e.message : 'Could not load this event.'));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // A link to /editor while it is open reuses this screen with new params.
    useEffect(() => {
        if (params.template) setTemplate(params.template);
    }, [params.template]);

    useEffect(() => {
        const a = Keyboard.addListener('keyboardWillShow', (e) => setKb(e.endCoordinates.height));
        const b = Keyboard.addListener('keyboardWillHide', () => setKb(0));
        return () => { a.remove(); b.remove(); };
    }, []);

    const doc = docs[template];
    const snap = useMemo<EditorSnap | null>(() => {
        if (!data) return null;
        const id = docs.story?.snapshotId;
        return data.snapshots.find((x) => x.id === id) ?? data.snapshots[data.snapshots.length - 1] ?? null;
    }, [data, docs.story?.snapshotId]);

    const update = useCallback((patch: Partial<Doc> | ((d: Doc) => Partial<Doc>)) => {
        setDocs((all) => {
            const cur = all[template];
            if (!cur || !data) return all;
            const nextDoc = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
            if (!SCREENSHOT_MODE) {
                if (saveTimer.current) clearTimeout(saveTimer.current);
                saveTimer.current = setTimeout(() => {
                    void AsyncStorage.setItem(storageKey(data.event.id, template), JSON.stringify(nextDoc)).catch(() => {});
                }, 400);
            }
            return { ...all, [template]: nextDoc };
        });
    }, [template, data]);

    const setElements = (fn: (els: El[]) => El[]) => update((d) => ({ elements: fn(d.elements) }));

    // ── Canvas size ────────────────────────────────────────────────────
    const aspect = ASPECT[doc?.format ?? 'story'];
    const avail = SH - insets.top - HEADER_H - 12 - CONTEXT_H - TRAY_H - Math.max(insets.bottom, 8) - 8;
    const canvasW = Math.min(SW - 48, avail / aspect);
    const canvasH = canvasW * aspect;

    // ── Text tool ──────────────────────────────────────────────────────
    function startText(el?: TextEl) {
        setSelectedId(null);
        setTool('text');
        setDraft(el
            ? { id: el.id, text: el.text, font: el.font, color: el.color, bg: el.bg, cx: el.cx, cy: el.cy, scale: el.scale, rotation: el.rotation }
            : { id: null, text: '', font: 'grotesk', color: '#FFFFFF', bg: false, cx: 0.5, cy: 0.38, scale: 1, rotation: 0 });
    }

    function finishText() {
        if (!draft) return;
        Keyboard.dismiss();
        const text = draft.text.trim();
        if (draft.id) {
            setElements((els) => text
                ? els.map((e) => e.id === draft.id ? { ...e, text, font: draft.font, color: draft.color, bg: draft.bg } as TextEl : e)
                : els.filter((e) => e.id !== draft.id));
        } else if (text) {
            setElements((els) => [...els, { id: newId(), type: 'text', text, font: draft.font, color: draft.color, bg: draft.bg, cx: draft.cx, cy: draft.cy, scale: 1, rotation: 0 }]);
        }
        setDraft(null);
        setTool(template === 'story' ? 'stats' : 'templates');
    }

    // ── Stats tool: toggles on the main stack sticker ───────────────────
    const mainStack = doc?.elements.find((e): e is StickerEl => e.type === 'sticker' && e.kind === 'stack') ?? null;
    const statsOn: StatKey[] = mainStack?.stats ?? [];
    const availableStats = STAT_PILLS.filter((p) => {
        if (!snap || !data) return p.key === 'stack';
        if (p.key === 'bb') return bigBlinds(snap) != null;
        if (p.key === 'players') return !!snap.players_remaining;
        if (p.key === 'avg') return averageStack(data, snap) != null;
        if (p.key === 'chart') return data.snapshots.length > 1;
        return true;
    });

    function toggleStat(key: StatKey) {
        void Haptics.selectionAsync();
        if (!mainStack) {
            setElements((els) => [...els, sticker('stack', { cx: 0.5, cy: 0.8 }, stickerTheme, { stats: ['stack', key].filter((v, i, a) => a.indexOf(v) === i) as StatKey[] })]);
            return;
        }
        const next = statsOn.includes(key) ? statsOn.filter((k) => k !== key) : [...statsOn, key];
        setElements((els) => next.length === 0
            ? els.filter((e) => e.id !== mainStack.id)
            : els.map((e) => e.id === mainStack.id ? { ...e, stats: STAT_PILLS.map((p) => p.key).filter((k) => next.includes(k)) } : e));
    }

    // ── Tray ───────────────────────────────────────────────────────────
    function pickTool(key: Tool) {
        void Haptics.selectionAsync();
        setSelectedId(null);
        if (key === 'text') return startText();
        if (key === 'stickers') return setSheet('stickers');
        if (key === 'gif') return setSheet('gif');
        if (key === 'media') return setSheet('media');
        setTool(key);
    }

    function switchTemplate(x: Template) {
        void Haptics.selectionAsync();
        setSelectedId(null);
        setTemplate(x);
    }

    async function addGif(media: GiphyMedia) {
        try {
            const local = `${FileSystem.cacheDirectory}giphy_${media.id}.gif`;
            const info = await FileSystem.getInfoAsync(local);
            if (!info.exists) await FileSystem.downloadAsync(media.data.images.fixed_width.url, local);
            setElements((els) => [...els, { id: newId(), type: 'gif', uri: local, cx: 0.5, cy: 0.45, scale: 1, rotation: 0 }]);
        } catch {
            Alert.alert('Could not add that GIF', 'Check your connection and try again.');
        }
    }

    function tapLayer(el: El) {
        if (el.type === 'text') return startText(el);
        if (el.type === 'sticker') {
            if (selectedId === el.id) {
                // A second tap cycles the sticker's look.
                const order: StickerTheme[] = ['ink', 'paper', 'violet', 'lavender'];
                setElements((els) => els.map((e) => e.id === el.id && e.type === 'sticker' ? { ...e, theme: order[(Math.max(0, order.indexOf(e.theme)) + 1) % order.length] } : e));
                void Haptics.selectionAsync();
            }
            setSelectedId(el.id);
            return;
        }
        setSelectedId(el.id);
    }

    // ── Export ─────────────────────────────────────────────────────────
    async function render(forDoc: Doc): Promise<Rendered | null> {
        if (!canvasRef.current) return null;
        const out = OUTPUT[forDoc.format];
        const video = forDoc.elements.some((e) => e.type === 'gif');
        if (!video) return renderImage(canvasRef.current, out);
        cancelled.current = false;
        setRendering(0);
        try {
            return await renderVideo(canvasRef.current, out, setRendering, () => cancelled.current);
        } finally {
            setRendering(null);
        }
    }

    async function exportNow() {
        if (!doc || !data) return;
        setSelectedId(null);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        // Let the selection outline disappear before the canvas is captured.
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        try {
            const file = await render(doc);
            if (!file) return;
            const saved = SCREENSHOT_MODE ? true : await saveToPhotos(file);
            analytics.track('editor_exported', { template, kind: file.kind, format: doc.format, saved });
            setReady({ file, saved });
        } catch (e) {
            Alert.alert('Export failed', e instanceof Error ? e.message : 'Something went wrong.');
        }
    }

    async function reRender(patch: Partial<Doc>) {
        if (!doc) return;
        update(patch);
        setBusy(true);
        // Wait for the canvas to lay out with the new watermark or format.
        await new Promise((r) => setTimeout(r, 120));
        try {
            const file = await render({ ...doc, ...patch });
            if (file) setReady({ file, saved: await saveToPhotos(file) });
        } catch (e) {
            Alert.alert('Export failed', e instanceof Error ? e.message : 'Something went wrong.');
        } finally {
            setBusy(false);
        }
    }

    async function share(target: ShareTarget) {
        if (!ready) return;
        try {
            analytics.track('snapshot_shared', { type: ready.file.kind, target, template });
            await shareTo(target, ready.file);
        } catch (e) {
            Alert.alert('Share failed', e instanceof Error ? e.message : 'Something went wrong.');
        }
    }

    /** Screenshot builds: `&sheet=` opens one of the editor's states. */
    function openScreenshotState(which?: string) {
        if (!which) return;
        if (which === 'stickers') setSheet('stickers');
        else if (which === 'gifs') setSheet('gif');
        else if (which === 'media') setSheet('media');
        else if (which === 'text') {
            setTool('text');
            setDraft({ id: null, text: 'Doubled up.', font: 'serif', color: '#7C5CFF', bg: false, cx: 0.5, cy: 0.32, scale: 1, rotation: 0 });
        } else if (which === 'export') setRendering(0.62);
        else if (which === 'share') setTimeout(() => void exportNow(), 600);
    }

    // ── Render ─────────────────────────────────────────────────────────
    if (error) {
        return (
            <View style={[s.screen, { paddingTop: insets.top, justifyContent: 'center' }]}>
                <StatePanel kind="error" title="Something went wrong" body={error} actionLabel="Close" onAction={() => router.back()} />
            </View>
        );
    }
    if (!data || !doc) {
        return <View style={[s.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    const textOpen = draft != null;
    const k = canvasW / BASE_W;

    return (
        <View style={s.screen}>
            {/* Header */}
            <View style={[s.header, { paddingTop: insets.top, height: insets.top + HEADER_H }]}>
                <Pressable onPress={() => (textOpen ? finishText() : router.back())} style={s.round} accessibilityLabel="Close">
                    <Icon name="close" size={20} color={c.text} />
                </Pressable>
                <View style={{ flex: 1, alignItems: 'center' }}>
                    <Text style={t.titleM}>{TITLE[template]}</Text>
                    <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{`${data.event.name} · auto-saved`}</Text>
                </View>
                <Pressable onPress={textOpen ? finishText : exportNow} style={s.export} accessibilityRole="button">
                    <Text style={[t.labelM, { color: c.onAccent }]}>{textOpen ? 'Done' : 'Export'}</Text>
                </Pressable>
            </View>

            {/* Canvas */}
            <View style={{ alignItems: 'center', marginTop: 12 }}>
                <View style={[s.canvasFrame, { width: canvasW, height: canvasH }]}>
                    <EditorCanvas
                        ref={canvasRef}
                        doc={doc}
                        data={data}
                        snap={snap}
                        width={canvasW}
                        height={canvasH}
                        selectedId={selectedId}
                        hiddenId={draft?.id ?? null}
                        isOverTrash={(y) => y > SH - TRAY_H - Math.max(insets.bottom, 8) - 16}
                        onDrag={setDrag}
                        onChange={(id, patch) => setElements((els) => els.map((e) => e.id === id ? { ...e, ...patch } as El : e))}
                        onDelete={(id) => { setElements((els) => els.filter((e) => e.id !== id)); setSelectedId(null); }}
                        onTap={tapLayer}
                        onTapEmpty={() => setSelectedId(null)}
                    />
                    {draft ? (
                        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]}>
                            <View style={{ position: 'absolute', left: 0, right: 0, top: draft.cy * canvasH - 30 * k, alignItems: 'center' }}>
                                <TextInput
                                    value={draft.text}
                                    onChangeText={(v) => setDraft({ ...draft, text: v })}
                                    autoFocus
                                    multiline
                                    placeholder="Type something"
                                    placeholderTextColor="rgba(255,255,255,0.45)"
                                    selectionColor="#7C5CFF"
                                    style={[
                                        { fontSize: 30 * k, lineHeight: 36 * k, color: draft.color, textAlign: 'center', minWidth: 120, maxWidth: canvasW - 24, padding: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: '#7C5CFF', borderRadius: 8 },
                                        TEXT_FAMILY[draft.font],
                                        draft.bg && { backgroundColor: draft.color === '#11142A' ? 'rgba(255,255,255,0.86)' : 'rgba(12,12,22,0.72)' },
                                    ]}
                                />
                            </View>
                        </View>
                    ) : null}
                </View>
            </View>

            {/* Context row */}
            {!textOpen ? (
                <View style={[s.context, { opacity: drag.dragging ? 0 : 1 }]}>
                    {tool === 'stats' ? (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
                            {availableStats.map((p) => <Pill key={p.key} label={p.label} selected={statsOn.includes(p.key)} onPress={() => toggleStat(p.key)} />)}
                        </ScrollView>
                    ) : null}
                    {tool === 'templates' ? (
                        <View style={{ gap: 10 }}>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
                                {(['story', 'chart', 'recap'] as Template[]).map((x) => <Pill key={x} label={TITLE[x]} selected={template === x} onPress={() => switchTemplate(x)} />)}
                            </ScrollView>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
                                {template === 'chart' ? CHART_THEMES.map((x) => (
                                    <Pressable key={x.key} onPress={() => update({ chartTheme: x.key })} style={s.swatchWrap} accessibilityLabel={`${x.label} theme`}>
                                        <View style={[s.swatch, { backgroundColor: CHART_SWATCH[x.key], borderColor: doc.chartTheme === x.key ? c.accentInk : c.borderStrong, borderWidth: doc.chartTheme === x.key ? 2 : 1 }]} />
                                        <Text style={[t.labelS, { color: doc.chartTheme === x.key ? c.text : c.textTertiary }]}>{x.label}</Text>
                                    </Pressable>
                                )) : null}
                                {template === 'recap' ? (
                                    <>
                                        {RESULTS.map((x) => <Pill key={x.key} label={x.label} selected={doc.recapResult === x.key} onPress={() => update({ recapResult: x.key })} />)}
                                        <Pill label={`Photos · ${doc.recapPhotos}`} icon="image" onPress={() => update({ recapPhotos: PHOTO_COUNTS[(PHOTO_COUNTS.indexOf(doc.recapPhotos) + 1) % PHOTO_COUNTS.length] })} />
                                    </>
                                ) : null}
                                {template === 'story' ? (
                                    <>
                                        <Pill label="Story 9:16" selected={doc.format === 'story'} onPress={() => update({ format: 'story' })} />
                                        <Pill label="Post 4:5" selected={doc.format === 'post'} onPress={() => update({ format: 'post' })} />
                                    </>
                                ) : null}
                            </ScrollView>
                        </View>
                    ) : null}
                </View>
            ) : null}

            {/* Text tool options, above the keyboard */}
            {textOpen && draft ? (
                <View style={[s.textTools, { bottom: kb + 10 }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={s.row}>
                        {TEXT_FONTS.map((f) => (
                            <Pressable key={f.key} onPress={() => setDraft({ ...draft, font: f.key })}
                                style={[s.fontPill, { backgroundColor: draft.font === f.key ? c.text : c.raised }]}>
                                <Text style={[{ fontSize: 14, color: draft.font === f.key ? c.canvas : c.text }, TEXT_FAMILY[f.key]]}>{f.label}</Text>
                            </Pressable>
                        ))}
                    </ScrollView>
                    <View style={[s.row, { paddingHorizontal: 20 }]}>
                        {TEXT_COLORS.map((col) => (
                            <Pressable key={col} onPress={() => setDraft({ ...draft, color: col })} accessibilityLabel={`Colour ${col}`}
                                style={[s.colorDot, { backgroundColor: col, borderColor: draft.color === col ? c.accentInk : c.borderStrong, borderWidth: draft.color === col ? 3 : 1 }]} />
                        ))}
                        <View style={{ flex: 1 }} />
                        <Pressable onPress={() => setDraft({ ...draft, bg: !draft.bg })} style={[s.fontPill, { backgroundColor: draft.bg ? c.text : c.raised }]}>
                            <Text style={[t.labelS, { color: draft.bg ? c.canvas : c.text }]}>Label</Text>
                        </Pressable>
                    </View>
                </View>
            ) : null}

            {/* Tray, or the trash target while dragging */}
            {!textOpen ? (
                <View style={[s.tray, { paddingBottom: Math.max(insets.bottom, 8), height: TRAY_H + Math.max(insets.bottom, 8) }]}>
                    {drag.dragging ? (
                        <View style={s.trash}>
                            <View style={[s.trashCircle, drag.overTrash && { backgroundColor: c.negative, transform: [{ scale: 1.12 }] }]}>
                                <Icon name="trash" size={22} color={drag.overTrash ? '#FFFFFF' : c.negative} />
                            </View>
                            <Text style={[t.labelS, { color: c.textSecondary }]}>Drag here to remove</Text>
                        </View>
                    ) : TOOLS.map((x) => {
                        const on = tool === x.key && (x.key === 'templates' || x.key === 'stats');
                        return (
                            <Pressable key={x.key} onPress={() => pickTool(x.key)} style={s.trayItem} accessibilityRole="button" accessibilityLabel={x.label}>
                                <Icon name={x.icon} size={22} color={on ? c.accentInk : c.textTertiary} />
                                <Text style={[t.labelS, { color: on ? c.text : c.textTertiary }]}>{x.label}</Text>
                            </Pressable>
                        );
                    })}
                </View>
            ) : null}

            {sheet === 'stickers' ? (
                <StickersSheet
                    data={data}
                    snap={snap}
                    theme={stickerTheme}
                    onTheme={setStickerTheme}
                    onAdd={(el) => { setElements((els) => [...els, el]); setSelectedId(el.id); }}
                    onHandReel={() => { setSheet(null); router.push(HAND_REEL_ROUTE); }}
                    onClose={() => setSheet(null)}
                />
            ) : null}
            {sheet === 'gif' ? <GifSheet onPick={addGif} onClose={() => setSheet(null)} /> : null}
            {sheet === 'media' ? (
                <MediaSheet
                    data={data}
                    currentId={snap?.id ?? null}
                    photoUri={docs.story?.photoUri ?? null}
                    onPickSnapshot={(x) => {
                        setDocs((all) => ({ ...all, story: all.story ? { ...all.story, snapshotId: x.id, photoUri: null } : all.story }));
                        if (template !== 'story') setTemplate('story');
                    }}
                    onPickPhoto={(uri) => {
                        setDocs((all) => ({ ...all, story: all.story ? { ...all.story, photoUri: uri } : all.story }));
                        if (template !== 'story') setTemplate('story');
                    }}
                    onClose={() => setSheet(null)}
                />
            ) : null}

            {rendering != null ? <RenderingOverlay progress={rendering} onCancel={() => { cancelled.current = true; cancelRender(); }} /> : null}

            {ready ? (
                <ReadySheet
                    file={ready.file}
                    saved={ready.saved}
                    watermark={doc.watermark}
                    format={doc.format}
                    busy={busy}
                    onWatermark={() => void reRender({ watermark: !doc.watermark })}
                    onFormat={() => void reRender({ format: doc.format === 'story' ? 'post' : 'story' })}
                    onShare={share}
                    onClose={() => setReady(null)}
                />
            ) : null}
        </View>
    );
}

function defaultDoc(template: Template, data: EditorData): Doc {
    const last = data.snapshots[data.snapshots.length - 1] ?? null;
    const stats: StatKey[] = ['stack'];
    if (last?.big_blind) stats.push('bb');
    if (last?.players_remaining) stats.push('players');
    const photos = data.snapshots.filter((x) => x.photo_url).length;
    return {
        template,
        format: 'story',
        elements: template === 'story'
            ? [sticker('event', { cx: 0.5, cy: 0.09 }), sticker('stack', { cx: 0.5, cy: 0.8 }, 'ink', { stats })]
            : [],
        snapshotId: last?.id ?? null,
        photoUri: null,
        chartTheme: 'ink',
        recapResult: data.event.result ?? (last?.total_value === 0 ? 'busted' : 'cashed'),
        recapPhotos: photos >= 4 ? 4 : Math.max(1, Math.min(2, photos)),
        watermark: true,
    };
}

const makeStyles = (c: Palette) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.canvas },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
    round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.borderStrong },
    export: { height: 40, paddingHorizontal: 18, borderRadius: radius.full, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    canvasFrame: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.raised },
    context: { height: CONTEXT_H, justifyContent: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
    swatchWrap: { alignItems: 'center', gap: 4 },
    swatch: { width: 42, height: 34, borderRadius: 8 },
    tray: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle, backgroundColor: c.canvas },
    trayItem: { alignItems: 'center', gap: 4, minWidth: 52 },
    trash: { flex: 1, alignItems: 'center', gap: 4 },
    trashCircle: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: c.negative, backgroundColor: c.negativeSoft },
    textTools: { position: 'absolute', left: 0, right: 0, gap: 10 },
    fontPill: { height: 34, paddingHorizontal: 14, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
    colorDot: { width: 28, height: 28, borderRadius: 14 },
});
