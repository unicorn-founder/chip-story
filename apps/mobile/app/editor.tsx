// app/editor.tsx
//
// The one editor, laid out like CapCut (components/editor/chrome.tsx): a black
// stage with the canvas, a playback row with undo/redo and fullscreen, a
// multi-track timeline (the template as the main clip, one bar per layer) and a
// white icon toolbar. Selecting a layer — on the canvas or its bar — swaps in the
// clip toolbar: Edit, Style, Duplicate, Forward, Delete. Templates, Stats and
// Format open as panels; Stickers, GIF and Media as sheets.
//
// The canvas holds a template — the stack story, the stack chart poster or the
// recap collage — with text, stickers and GIFs on top. Export renders an image
// (or a 6-second video when a GIF is on it), saves it to Photos and opens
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
import { radius } from '@/constants/design';
import { DarkTheme, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { StatePanel } from '@/components/cs/layout';
import { analytics } from '@/services/mixpanel';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import type { EventResult } from '@/services/events';
import {
    ASPECT, BASE_W, CHART_THEMES, FORMATS, FORMAT_RATIO, OUTPUT, STICKER_THEMES, TEXT_COLORS, TEXT_FONTS, newId, sticker,
    type Doc, type El, type Format, type StatKey, type StickerEl, type StickerTheme, type Template, type TextEl,
} from '@/components/editor/model';
import { bigBlinds, averageStack, loadEditorData, type EditorData, type EditorSnap } from '@/components/editor/data';
import { EditorCanvas, type DragState } from '@/components/editor/canvas';
import { CHART_SWATCH } from '@/components/editor/templates';
import { SKINS, TEXT_FAMILY } from '@/components/editor/stickers';
import { GifSheet, MediaSheet, ReadySheet, RenderingOverlay, StickersSheet } from '@/components/editor/sheets';
import { Panel, PlaybackRow, RatioTool, RoundTool, STAGE, Timeline, Toolbar, TopBar, type ToolItem } from '@/components/editor/chrome';
import { HAND_REEL_ROUTE } from '@/lib/hand/routes';
import { VIDEO_SECONDS, cancelRender, renderImage, renderVideo, saveToPhotos, shareTo, type Rendered, type ShareTarget } from '@/components/editor/export';

const { width: SW, height: SH } = Dimensions.get('window');
const TOP_H = 52;
const PLAYBACK_H = 40;
/** Timeline plus toolbar, or a panel: the same height, so the canvas never jumps. */
const BOTTOM_H = 236;
const HISTORY = 50;

const TITLE: Record<Template, string> = { story: 'Stack story', chart: 'Stack chart', recap: 'Recap' };
const TEMPLATE_ICON = { story: 'image', chart: 'trending-up', recap: 'trophy' } as const;
const STATS: { key: StatKey; label: string; icon: 'layers' | 'zap' | 'users' | 'trending-up' | 'chart-line' }[] = [
    { key: 'stack', label: 'Stack', icon: 'layers' },
    { key: 'bb', label: 'Big blinds', icon: 'zap' },
    { key: 'players', label: 'Players', icon: 'users' },
    { key: 'avg', label: 'Average', icon: 'trending-up' },
    { key: 'chart', label: 'Chart', icon: 'chart-line' },
];
const RESULTS: { key: EventResult; label: string }[] = [
    { key: 'cashed', label: 'Cashed' }, { key: 'busted', label: 'Busted' }, { key: 'won', label: 'Won' },
];
const PHOTO_COUNTS = [1, 2, 4, 6];
const FORMAT_NAME: Record<Format, string> = { story: 'Story', post: 'Post', square: 'Square' };

type PanelKey = 'templates' | 'stats' | 'format';
type PanelTab = 'template' | 'look' | 'stats' | 'style' | 'ratio';

const storageKey = (eventId: string, template: Template) => `editor_doc_v2_${eventId}_${template}`;

export default function EditorScreen() {
    return (
        <DarkTheme screen>
            <Editor />
        </DarkTheme>
    );
}

type TextDraft = { id: string | null; text: string; font: TextEl['font']; color: string; bg: boolean; cx: number; cy: number; scale: number; rotation: number };

function Editor() {
    const params = useLocalSearchParams<{ snapshotId?: string; eventId?: string; template?: Template; sheet?: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();

    const [data, setData] = useState<EditorData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [template, setTemplate] = useState<Template>(params.template ?? 'story');
    const [docs, setDocs] = useState<Partial<Record<Template, Doc>>>({});
    const [panel, setPanel] = useState<PanelKey | null>(null);
    const [panelTab, setPanelTab] = useState<PanelTab>('template');
    const [sheet, setSheet] = useState<'stickers' | 'gif' | 'media' | null>(null);
    const [stickerTheme, setStickerTheme] = useState<StickerTheme>('ink');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [drag, setDrag] = useState<DragState>({ dragging: false, overTrash: false, centered: false });
    const [draft, setDraft] = useState<TextDraft | null>(null);
    const [kb, setKb] = useState(0);
    const [preview, setPreview] = useState(false);
    const [rendering, setRendering] = useState<number | null>(null);
    const [ready, setReady] = useState<{ file: Rendered; saved: boolean } | null>(null);
    const [busy, setBusy] = useState(false);
    // Undo/redo per template; a counter re-renders the buttons when the stacks change.
    const history = useRef<Record<Template, { past: Doc[]; future: Doc[] }>>({ story: { past: [], future: [] }, chart: { past: [], future: [] }, recap: { past: [], future: [] } });
    const [, setHistoryTick] = useState(0);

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

    const persist = useCallback((tpl: Template, d: Doc) => {
        if (SCREENSHOT_MODE || !data) return;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
            void AsyncStorage.setItem(storageKey(data.event.id, tpl), JSON.stringify(d)).catch(() => {});
        }, 400);
    }, [data]);

    const update = useCallback((patch: Partial<Doc> | ((d: Doc) => Partial<Doc>)) => {
        setDocs((all) => {
            const cur = all[template];
            if (!cur || !data) return all;
            const nextDoc = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
            const h = history.current[template];
            h.past = [...h.past.slice(-(HISTORY - 1)), cur];
            h.future = [];
            setHistoryTick((n) => n + 1);
            persist(template, nextDoc);
            return { ...all, [template]: nextDoc };
        });
    }, [template, data, persist]);

    function travel(dir: 'undo' | 'redo') {
        const h = history.current[template];
        const from = dir === 'undo' ? h.past : h.future;
        const to = dir === 'undo' ? h.future : h.past;
        const cur = docs[template];
        const target = from[from.length - 1];
        if (!cur || !target) return;
        from.pop();
        to.push(cur);
        void Haptics.selectionAsync();
        setSelectedId(null);
        setDocs((all) => ({ ...all, [template]: target }));
        persist(template, target);
        setHistoryTick((n) => n + 1);
    }

    const setElements = (fn: (els: El[]) => El[]) => update((d) => ({ elements: fn(d.elements) }));

    // ── Canvas size ────────────────────────────────────────────────────
    const aspect = ASPECT[doc?.format ?? 'story'];
    const bottomSafe = Math.max(insets.bottom, 8);
    const stageH = preview
        ? SH - insets.top - bottomSafe
        : SH - insets.top - TOP_H - PLAYBACK_H - BOTTOM_H - bottomSafe;
    const canvasW = Math.min(SW, stageH / aspect);
    const canvasH = canvasW * aspect;
    const bottomTop = SH - bottomSafe - BOTTOM_H;

    // ── Text tool ──────────────────────────────────────────────────────
    function startText(el?: TextEl) {
        setSelectedId(null);
        setPanel(null);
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
    }

    // ── Stats: toggles on the main stack sticker ────────────────────────
    const mainStack = doc?.elements.find((e): e is StickerEl => e.type === 'sticker' && e.kind === 'stack') ?? null;
    const statsOn: StatKey[] = mainStack?.stats ?? [];
    const availableStats = STATS.filter((p) => {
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
            : els.map((e) => e.id === mainStack.id ? { ...e, stats: STATS.map((p) => p.key).filter((k) => next.includes(k)) } : e));
    }

    // ── Tools and panels ───────────────────────────────────────────────
    function openPanel(key: PanelKey) {
        setSelectedId(null);
        setPanel(key);
        setPanelTab(key === 'templates' ? 'template' : key === 'stats' ? 'stats' : 'ratio');
    }

    function pickTool(key: string) {
        void Haptics.selectionAsync();
        setSelectedId(null);
        if (key === 'text') return startText();
        if (key === 'stickers') return setSheet('stickers');
        if (key === 'gif') return setSheet('gif');
        if (key === 'media') return setSheet('media');
        if (key === 'templates' || key === 'stats' || key === 'format') openPanel(key);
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
            const el: El = { id: newId(), type: 'gif', uri: local, cx: 0.5, cy: 0.45, scale: 1, rotation: 0 };
            setElements((els) => [...els, el]);
            setSelectedId(el.id);
        } catch {
            Alert.alert('Could not add that GIF', 'Check your connection and try again.');
        }
    }

    function selectLayer(id: string) {
        void Haptics.selectionAsync();
        setPanel(null);
        setSelectedId((cur) => (cur === id ? null : id));
    }

    function tapLayer(el: El) {
        // Tapping a selected text layer edits it, like double-tapping a caption in CapCut.
        if (el.type === 'text' && selectedId === el.id) return startText(el);
        selectLayer(el.id);
    }

    const selected = doc?.elements.find((e) => e.id === selectedId) ?? null;

    function clipAction(key: string) {
        if (!selected) return;
        void Haptics.selectionAsync();
        if (key === 'edit' && selected.type === 'text') return startText(selected);
        if (key === 'style' && selected.type === 'sticker') {
            const order = STICKER_THEMES;
            const nextTheme = order[(Math.max(0, order.indexOf(selected.theme)) + 1) % order.length];
            setStickerTheme(nextTheme);
            return setElements((els) => els.map((e) => e.id === selected.id && e.type === 'sticker' ? { ...e, theme: nextTheme } : e));
        }
        if (key === 'duplicate') {
            const copy = { ...selected, id: newId(), cx: Math.min(0.95, selected.cx + 0.04), cy: Math.min(0.95, selected.cy + 0.04) } as El;
            setElements((els) => [...els, copy]);
            return setSelectedId(copy.id);
        }
        if (key === 'forward') {
            return setElements((els) => [...els.filter((e) => e.id !== selected.id), selected]);
        }
        if (key === 'delete') {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setElements((els) => els.filter((e) => e.id !== selected.id));
            setSelectedId(null);
        }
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
        setPanel(null);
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
            setDraft({ id: null, text: 'Doubled up.', font: 'serif', color: '#7C5CFF', bg: false, cx: 0.5, cy: 0.32, scale: 1, rotation: 0 });
        } else if (which === 'export') setRendering(0.62);
        else if (which === 'share') setTimeout(() => void exportNow(), 600);
    }

    // ── Render ─────────────────────────────────────────────────────────
    if (error) {
        return (
            <View style={[styles.screen, { paddingTop: insets.top, justifyContent: 'center' }]}>
                <StatePanel kind="error" title="Something went wrong" body={error} actionLabel="Close" onAction={() => router.back()} />
            </View>
        );
    }
    if (!data || !doc) {
        return <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    const textOpen = draft != null;
    const k = canvasW / BASE_W;
    const isVideo = doc.elements.some((e) => e.type === 'gif');
    const out = OUTPUT[doc.format];
    const thumb = template === 'story' ? (doc.photoUri ?? snap?.photo_url ?? null) : null;
    const h = history.current[template];

    const tools: ToolItem[] = [
        { key: 'templates', label: 'Templates', icon: 'layers', active: panel === 'templates' },
        { key: 'text', label: 'Text', icon: 'type' },
        { key: 'stats', label: 'Stats', icon: 'trending-up', active: panel === 'stats' },
        { key: 'stickers', label: 'Stickers', icon: 'star' },
        { key: 'gif', label: 'GIF', icon: 'sparkles' },
        { key: 'media', label: 'Media', icon: 'image' },
        { key: 'format', label: 'Format', icon: 'ratio', active: panel === 'format' },
    ];
    const clipTools: ToolItem[] = selected ? [
        { key: 'edit', label: 'Edit', icon: 'type', disabled: selected.type !== 'text' },
        { key: 'style', label: 'Style', icon: 'palette', disabled: selected.type !== 'sticker' },
        { key: 'duplicate', label: 'Duplicate', icon: 'copy' },
        { key: 'forward', label: 'Forward', icon: 'layers', disabled: doc.elements[doc.elements.length - 1]?.id === selected.id },
        { key: 'delete', label: 'Delete', icon: 'trash', danger: true },
    ] : [];

    const canvas = (
        <View style={{ width: canvasW, height: canvasH }} pointerEvents={preview ? 'none' : 'auto'}>
            <EditorCanvas
                ref={canvasRef}
                doc={doc}
                data={data}
                snap={snap}
                width={canvasW}
                height={canvasH}
                selectedId={preview ? null : selectedId}
                hiddenId={draft?.id ?? null}
                isOverTrash={(y) => y > bottomTop}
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
    );

    if (preview) {
        return (
            <Pressable style={[styles.screen, { paddingTop: insets.top, alignItems: 'center', justifyContent: 'center' }]} onPress={() => setPreview(false)} accessibilityLabel="Close preview">
                {canvas}
            </Pressable>
        );
    }

    return (
        <View style={[styles.screen, { paddingTop: insets.top }]}>
            <TopBar
                format={doc.format}
                textOpen={textOpen}
                onClose={() => (textOpen ? finishText() : router.back())}
                onFormat={() => openPanel('format')}
                onExport={textOpen ? finishText : exportNow}
            />

            <Pressable style={styles.stage} onPress={() => { setSelectedId(null); }}>
                {canvas}
            </Pressable>

            {!textOpen ? (
                <>
                    <PlaybackRow
                        label={isVideo ? `00:00 / 00:0${VIDEO_SECONDS}` : `${out.w} × ${out.h}`}
                        canUndo={h.past.length > 0}
                        canRedo={h.future.length > 0}
                        onUndo={() => travel('undo')}
                        onRedo={() => travel('redo')}
                        onFullscreen={() => { setSelectedId(null); setPreview(true); }}
                    />
                    <View style={{ height: BOTTOM_H, marginBottom: bottomSafe }}>
                        {drag.dragging ? (
                            <View style={styles.trash}>
                                <View style={[styles.trashCircle, { borderColor: c.negative, backgroundColor: drag.overTrash ? c.negative : c.negativeSoft }, drag.overTrash && { transform: [{ scale: 1.12 }] }]}>
                                    <Icon name="trash" size={24} color={drag.overTrash ? '#FFFFFF' : c.negative} />
                                </View>
                                <Text style={[t.labelS, { color: c.textSecondary }]}>Drag here to remove</Text>
                            </View>
                        ) : panel ? (
                            <EditorPanel
                                panel={panel}
                                tab={panelTab}
                                onTab={setPanelTab}
                                onDone={() => setPanel(null)}
                                doc={doc}
                                template={template}
                                onTemplate={switchTemplate}
                                update={update}
                                stats={availableStats}
                                statsOn={statsOn}
                                onStat={toggleStat}
                                mainStack={mainStack}
                                onStackTheme={(x) => { setStickerTheme(x); if (mainStack) setElements((els) => els.map((e) => e.id === mainStack.id ? { ...e, theme: x } : e)); }}
                            />
                        ) : (
                            <>
                                <Timeline
                                    template={template}
                                    thumb={thumb}
                                    elements={doc.elements}
                                    selectedId={selectedId}
                                    seconds={isVideo ? VIDEO_SECONDS : null}
                                    onSelect={selectLayer}
                                    onCover={() => openPanel('templates')}
                                    onAdd={() => setSheet('stickers')}
                                />
                                {selected
                                    ? <Toolbar items={clipTools} onPress={clipAction} onBack={() => setSelectedId(null)} />
                                    : <Toolbar items={tools} onPress={pickTool} />}
                            </>
                        )}
                    </View>
                </>
            ) : null}

            {/* Text tool options, above the keyboard */}
            {textOpen && draft ? (
                <View style={[styles.textTools, { bottom: kb + 10 }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.row}>
                        {TEXT_FONTS.map((f) => (
                            <Pressable key={f.key} onPress={() => setDraft({ ...draft, font: f.key })}
                                style={[styles.fontPill, { backgroundColor: draft.font === f.key ? c.accent : c.raised }]}>
                                <Text style={[{ fontSize: 14, color: '#FFFFFF' }, TEXT_FAMILY[f.key]]}>{f.label}</Text>
                            </Pressable>
                        ))}
                    </ScrollView>
                    <View style={[styles.row, { paddingHorizontal: 20 }]}>
                        {TEXT_COLORS.map((col) => (
                            <Pressable key={col} onPress={() => setDraft({ ...draft, color: col })} accessibilityLabel={`Colour ${col}`}
                                style={[styles.colorDot, { backgroundColor: col, borderColor: draft.color === col ? c.accentInk : c.borderStrong, borderWidth: draft.color === col ? 3 : 1 }]} />
                        ))}
                        <View style={{ flex: 1 }} />
                        <Pressable onPress={() => setDraft({ ...draft, bg: !draft.bg })} style={[styles.fontPill, { backgroundColor: draft.bg ? c.accent : c.raised }]}>
                            <Text style={[t.labelS, { color: '#FFFFFF' }]}>Label</Text>
                        </Pressable>
                    </View>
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
                    onFormat={() => void reRender({ format: FORMATS[(FORMATS.indexOf(doc.format) + 1) % FORMATS.length] })}
                    onShare={share}
                    onClose={() => setReady(null)}
                />
            ) : null}
        </View>
    );
}

/** Templates, Stats and Format, each a CapCut-style drawer in the bottom area. */
function EditorPanel({ panel, tab, onTab, onDone, doc, template, onTemplate, update, stats, statsOn, onStat, mainStack, onStackTheme }: {
    panel: PanelKey; tab: PanelTab; onTab: (t: PanelTab) => void; onDone: () => void;
    doc: Doc; template: Template; onTemplate: (t: Template) => void;
    update: (patch: Partial<Doc>) => void;
    stats: typeof STATS; statsOn: StatKey[]; onStat: (k: StatKey) => void;
    mainStack: StickerEl | null; onStackTheme: (t: StickerTheme) => void;
}) {
    const tabs: { key: PanelTab; label: string }[] = panel === 'templates'
        ? [{ key: 'template', label: 'Templates' }, ...(template === 'story' ? [] : [{ key: 'look' as const, label: template === 'chart' ? 'Theme' : 'Result' }])]
        : panel === 'stats' ? [{ key: 'stats', label: 'Stats' }, { key: 'style', label: 'Style' }]
        : [{ key: 'ratio', label: 'Aspect ratio' }];
    const row = { flexDirection: 'row' as const, gap: 4, paddingTop: 18, paddingRight: 8 };
    // The tab can be left over from another panel or template.
    const active = tabs.some((x) => x.key === tab) ? tab : tabs[0].key;

    return (
        <Panel tabs={tabs} tab={active} onTab={onTab} onDone={onDone}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={row}>
                {active === 'template' ? (['story', 'chart', 'recap'] as Template[]).map((x) => (
                    <RoundTool key={x} icon={TEMPLATE_ICON[x]} label={TITLE[x]} on={template === x} onPress={() => onTemplate(x)} />
                )) : null}
                {panel === 'templates' && active === 'look' && template === 'chart' ? CHART_THEMES.map((x) => (
                    <RoundTool key={x.key} label={x.label} on={doc.chartTheme === x.key} swatch={CHART_SWATCH[x.key]} onPress={() => update({ chartTheme: x.key })} />
                )) : null}
                {panel === 'templates' && active === 'look' && template === 'recap' ? (
                    <>
                        {RESULTS.map((x) => <RoundTool key={x.key} icon={x.key === 'busted' ? 'skull' : 'trophy'} label={x.label} on={doc.recapResult === x.key} onPress={() => update({ recapResult: x.key })} />)}
                        {PHOTO_COUNTS.map((n) => <RoundTool key={n} icon="image" label={`${n} photo${n > 1 ? 's' : ''}`} on={doc.recapPhotos === n} onPress={() => update({ recapPhotos: n })} />)}
                    </>
                ) : null}
                {panel === 'stats' && active === 'stats' ? stats.map((x) => (
                    <RoundTool key={x.key} icon={x.icon} label={x.label} on={statsOn.includes(x.key)} onPress={() => onStat(x.key)} />
                )) : null}
                {panel === 'stats' && active === 'style' ? STICKER_THEMES.map((x) => (
                    <RoundTool key={x} label={x[0].toUpperCase() + x.slice(1)} on={(mainStack?.theme ?? 'ink') === x}
                        swatch={x === 'ink' ? '#0C0C16' : SKINS[x].bg} onPress={() => onStackTheme(x)} />
                )) : null}
                {panel === 'format' ? FORMATS.map((f) => (
                    <RatioTool key={f} ratio={ASPECT[f]} label={`${FORMAT_NAME[f]} ${FORMAT_RATIO[f]}`} on={doc.format === f} onPress={() => update({ format: f })} />
                )) : null}
            </ScrollView>
        </Panel>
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

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: STAGE },
    stage: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: STAGE },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
    trash: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#0E0E12' },
    trashCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
    textTools: { position: 'absolute', left: 0, right: 0, gap: 10 },
    fontPill: { height: 34, paddingHorizontal: 14, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
    colorDot: { width: 28, height: 28, borderRadius: 14 },
});
