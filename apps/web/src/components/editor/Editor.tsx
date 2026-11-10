'use client';

// src/components/editor/Editor.tsx
//
// The reel editor (Figma 231:360 and its states): top bar, tool rail, the
// tool's panel, the stage, the inspector (or Ask), and the timeline. This file
// holds the state they share — the reel (doc and read, with undo), the
// playhead, the selection, autosave — and lays them out; each part is its own
// component next to it. The panel, inspector and timeline resize from their
// inner edges (Splitter.tsx).
//
// The read decides the layout: while it runs (status uploading/reading) the
// Hand panel shows its progress and the row is polled every 4 s; when it
// failed, "Tell us the hand" builds a read from a chat; otherwise the editor
// is live, with a check callout while a card is unsure (needs_check).
//
// Autosave sends only what the editor owns at the moment (actions.ts
// saveReel): the title while the read runs — the read pipeline writes the rest
// — then the doc, and the read and status once the editor has changed them.
// A failed save retries every 5 s and keeps a copy in localStorage until it
// goes through. Demo mode never saves.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type SetStateAction } from 'react';
import { useToast } from '@/components/ui/client';
import { Icon, type IconName } from '@/components/ui/Icon';
import { firstDoc, hookIdeas, layerId, seats, unsure } from '@/lib/reel/hand';
import { clipLength, reelLength, type RenderProfile } from '@/lib/reel/render';
import { withEquity, type ChatProfile } from '@/lib/reel/chat';
import type { CardCode, ReadResult, ReelDoc, ReelDraft, ReelLayer, ReelStatus, SafeArea } from '@/lib/reel/types';
import { saveReel, pollReel } from '@/app/(editor)/actions';
import { Player } from './player';
import { useHistory } from './history';
import { layerName, safeIssues, type SafeIssue } from './safe';
import { TopBar } from './TopBar';
import { ToolRail, type Tool } from './ToolRail';
import { HandPanel, type CardTarget } from './HandPanel';
import { ReadingPanel } from './ReadingPanel';
import { TellHand } from './TellHand';
import { AudioPanel, AutoPanel, EndCardPanel, OverlayPanel, SafePanel, StampPanel, StylePanel, TextPanel } from './ToolPanels';
import { ActionPanel, PlayersPanel } from './HandTools';
import { MediaPanel } from './MediaPanel';
import { SIZE_VAR, Splitter, usePanelSizes } from './Splitter';
import { Stage } from './Stage';
import { Inspector } from './Inspector';
import { AskPanel, useAsk } from './AskPanel';
import { RightSplit } from './RightSplit';
import { Timeline } from './Timeline';
import { CardPicker } from './CardPicker';
import { ExportDialog } from './ExportDialog';
import { Preview } from './Preview';
import styles from './editor.module.css';

const KIND_ICON: Record<ReelLayer['kind'], IconName> = { text: 'type', players: 'users', runout: 'layers', stamp: 'trophy', action: 'zap', image: 'image' };

export interface EditorProfile extends RenderProfile, ChatProfile {
    endCardOn: boolean;
    /** False until the creator saved their brand kit. */
    saved: boolean;
}

export interface ReelState { doc: ReelDoc; read: ReadResult | null }

const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

function onlineSubscribe(fn: () => void) {
    window.addEventListener('online', fn);
    window.addEventListener('offline', fn);
    return () => { window.removeEventListener('online', fn); window.removeEventListener('offline', fn); };
}

const backupKey = (id: string) => `reel-backup:${id}`;

function readBackup(id: string): string | null {
    try { return localStorage.getItem(backupKey(id)); } catch { return null; }
}

function storageSubscribe(fn: () => void) {
    window.addEventListener('storage', fn);
    return () => window.removeEventListener('storage', fn);
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export function Editor({ draft, profile, clipUrl: initialClipUrl, viewerId, demo }: {
    draft: ReelDraft;
    profile: EditorProfile;
    clipUrl: string | null;
    viewerId: string;
    demo: boolean;
}) {
    const toast = useToast();
    const mounted = useMounted();
    const reelId = draft.id;

    // ── The reel ──────────────────────────────────────────────────
    const history = useHistory<ReelState>({ doc: draft.doc, read: draft.read });
    const { doc, read } = history.present;
    const { set: setReel, reset: resetReel, begin, end, undo, redo } = history;
    const [status, setStatus] = useState<ReelStatus>(draft.status);
    const [readError, setReadError] = useState(draft.readError);
    const [readEdited, setReadEdited] = useState(false);
    const [title, setTitle] = useState(draft.title);
    const [clipUrl, setClipUrl] = useState(initialClipUrl);
    const [clipDuration, setClipDuration] = useState(draft.clipDuration);
    const [note, setNote] = useState('');

    const unsureCards = useMemo(() => (read ? unsure(read) : []), [read]);
    const mode: 'reading' | 'failed' | 'edit' = status === 'uploading' || status === 'reading' ? 'reading' : status === 'failed' && !read ? 'failed' : 'edit';
    const effStatus: ReelStatus = status === 'needs_check' && read && unsureCards.length === 0 ? 'ready' : status;
    const clip = clipLength({ clipDuration });
    const total = reelLength({ doc }, clip, profile);
    const renderDraft = useMemo(() => ({ doc, read, clipDuration: clip }), [doc, read, clip]);

    // ── Selection and tools ───────────────────────────────────────
    const [tool, setTool] = useState<Tool>('hand');
    const [selected, setSelectedOnly] = useState<string | null>(null);
    /** Several layers selected on the stage at once (marquee.ts); empty when one or none is. */
    const [group, setGroup] = useState<string[]>([]);
    /** Selecting one layer, from anywhere, ends a group selection. */
    const setSelected = useCallback((v: SetStateAction<string | null>) => { setSelectedOnly(v); setGroup([]); }, []);
    const selectGroup = useCallback((ids: string[]) => { setSelectedOnly(null); setGroup(ids); }, []);
    const selectedLayer = doc.layers.find((l) => l.id === selected) ?? null;
    const [picker, setPicker] = useState<CardTarget | null>(null);
    const [exportOpen, setExportOpen] = useState(false);
    const [rendering, setRendering] = useState<number | null>(null);
    const [previewOpen, setPreviewOpen] = useState(false);

    // ── Panel sizes ───────────────────────────────────────────────
    const bodyRef = useRef<HTMLDivElement>(null);
    const sizes = usePanelSizes();
    const bodyStyle = { [SIZE_VAR.left]: `${sizes.left}px`, [SIZE_VAR.right]: `${sizes.right}px`, [SIZE_VAR.timeline]: `${sizes.timeline}px` } as CSSProperties;

    // ── Playback ──────────────────────────────────────────────────
    const [player] = useState(() => new Player());
    const videoRef = useRef<HTMLVideoElement>(null);

    useEffect(() => {
        const v = videoRef.current;
        player.attach(v);
        if (!v) return;
        const frame = () => player.emit();
        const loaded = () => player.sync();
        const meta = () => { if (!clipDuration && Number.isFinite(v.duration) && v.duration > 0) setClipDuration(round1(v.duration)); };
        v.addEventListener('loadeddata', loaded);
        v.addEventListener('seeked', frame);
        v.addEventListener('loadedmetadata', meta);
        return () => {
            v.removeEventListener('loadeddata', loaded);
            v.removeEventListener('seeked', frame);
            v.removeEventListener('loadedmetadata', meta);
        };
    }, [player, clipUrl, clipDuration]);

    useEffect(() => { player.setLengths(clip, total); }, [player, clip, total]);
    useEffect(() => () => player.destroy(), [player]);

    // ── Autosave ──────────────────────────────────────────────────
    const payload = useMemo(() => JSON.stringify(
        mode !== 'edit' ? { title } : { title, doc, ...(readEdited ? { read, status: effStatus, readError: null } : {}) },
    ), [mode, title, doc, read, readEdited, effStatus]);
    const [savedJson, setSavedJson] = useState(payload);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [retryAt, setRetryAt] = useState<number | null>(null);
    const [retryIn, setRetryIn] = useState(0);
    const latest = useRef(payload);
    useEffect(() => { latest.current = payload; }, [payload]);
    const online = useSyncExternalStore(onlineSubscribe, () => navigator.onLine, () => true);
    const dirty = payload !== savedJson;

    const keepBackup = useCallback((json: string) => {
        try { localStorage.setItem(backupKey(reelId), JSON.stringify({ json, at: new Date().toISOString() })); } catch { /* private mode: memory only */ }
    }, [reelId]);

    const flush = useCallback(async () => {
        const json = latest.current;
        if (!navigator.onLine) { keepBackup(json); return; }
        setSaving(true);
        setRetryAt(null);
        const res = await saveReel(reelId, JSON.parse(json)).catch(() => ({ ok: false as const, error: 'Couldn’t save.' }));
        setSaving(false);
        if (res.ok) {
            setSavedJson(json);
            setSaveError(null);
            try { localStorage.removeItem(backupKey(reelId)); } catch { /* nothing kept */ }
        } else {
            setSaveError(res.error);
            keepBackup(json);
            setRetryAt(Date.now() + 5000);
        }
    }, [reelId, keepBackup]);

    useEffect(() => {
        if (demo || !dirty || saving) return;
        const timer = setTimeout(() => { void flush(); }, retryAt ? Math.max(0, retryAt - Date.now()) : 800);
        return () => clearTimeout(timer);
    }, [demo, dirty, saving, retryAt, payload, flush]);

    useEffect(() => {
        if (!retryAt) return;
        const tick = () => setRetryIn(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
        const id = setInterval(tick, 250);
        const first = setTimeout(tick, 0);
        return () => { clearInterval(id); clearTimeout(first); };
    }, [retryAt]);

    useEffect(() => {
        const back = () => { if (!demo) void flush(); };
        window.addEventListener('online', back);
        return () => window.removeEventListener('online', back);
    }, [demo, flush]);

    // Edits that never reached the server, from an earlier visit on this device.
    const backup = useSyncExternalStore(storageSubscribe, () => readBackup(reelId), () => null);
    const [backupDismissed, setBackupDismissed] = useState(false);
    const pendingBackup = useMemo(() => {
        if (!backup || backupDismissed || demo) return null;
        try {
            const b = JSON.parse(backup) as { json: string; at: string };
            return b.at > draft.updatedAt && b.json !== savedJson ? b : null;
        } catch { return null; }
    }, [backup, backupDismissed, demo, draft.updatedAt, savedJson]);

    const restoreBackup = () => {
        if (!pendingBackup) return;
        const p = JSON.parse(pendingBackup.json) as Partial<{ title: string; doc: ReelDoc; read: ReadResult | null; status: ReelStatus }>;
        if (p.title) setTitle(p.title);
        if (p.doc) setReel((s) => ({ doc: p.doc!, read: p.read !== undefined ? p.read : s.read }));
        if (p.read !== undefined) setReadEdited(true);
        if (p.status) setStatus(p.status);
        setBackupDismissed(true);
    };

    // ── While the read runs ───────────────────────────────────────
    useEffect(() => {
        if (mode !== 'reading') return;
        let stopped = false;
        const id = setInterval(async () => {
            const res = await pollReel(reelId).catch(() => null);
            if (stopped || !res) return;
            const d = res.draft;
            if (res.clipUrl && !clipUrl) setClipUrl(res.clipUrl);
            if (d.clipDuration) setClipDuration(d.clipDuration);
            if (d.status === 'needs_check' || d.status === 'ready') {
                resetReel({ doc: d.doc, read: d.read });
                setStatus(d.status);
                // The doc the read came with isn't saved yet when the pipeline left it to us: save it.
                setSavedJson('');
                toast({ kind: 'success', message: d.status === 'ready' ? 'The hand is read' : 'The hand is read — check one card' });
            } else if (d.status === 'failed') {
                setStatus('failed');
                setReadError(d.readError);
            } else if (d.status !== status) {
                setStatus(d.status);
            }
        }, 4000);
        return () => { stopped = true; clearInterval(id); };
    }, [mode, reelId, clipUrl, status, resetReel, toast]);

    // ── Edits ─────────────────────────────────────────────────────
    const setDoc = useCallback((fn: (d: ReelDoc) => ReelDoc) => setReel((s) => ({ ...s, doc: fn(s.doc) })), [setReel]);

    const updateLayer = useCallback((id: string, patch: Partial<ReelLayer>) => {
        setDoc((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
    }, [setDoc]);

    const deleteLayer = useCallback((id: string) => {
        setDoc((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== id), hookId: d.hookId === id ? null : d.hookId }));
        setSelected((s) => (s === id ? null : s));
    }, [setDoc, setSelected]);

    const deleteLayers = useCallback((ids: string[]) => {
        setDoc((d) => ({ ...d, layers: d.layers.filter((l) => !ids.includes(l.id)), hookId: d.hookId && ids.includes(d.hookId) ? null : d.hookId }));
        setSelected(null);
    }, [setDoc, setSelected]);

    /** The group dragged on the stage together: each layer to its new centre, in one edit. */
    const moveGroup = useCallback((moves: { id: string; x: number; y: number }[]) => {
        setDoc((d) => ({ ...d, layers: d.layers.map((l) => { const m = moves.find((x) => x.id === l.id); return m ? { ...l, x: m.x, y: m.y } : l; }) }));
    }, [setDoc]);

    const duplicateLayer = useCallback((id: string) => {
        const l = doc.layers.find((x) => x.id === id);
        if (!l) return;
        const len = l.until - l.from;
        const from = l.until + len <= clip ? l.until : Math.max(0, clip - len);
        const copy: ReelLayer = { ...l, id: layerId(), from: round1(from), until: round1(Math.min(clip, from + len)) };
        setDoc((d) => ({ ...d, layers: [...d.layers, copy] }));
        setSelected(copy.id);
    }, [doc.layers, clip, setDoc, setSelected]);

    const splitLayer = useCallback((id: string) => {
        const t = round1(player.t);
        const l = doc.layers.find((x) => x.id === id);
        if (!l || t <= l.from + 0.2 || t >= l.until - 0.2) {
            toast({ kind: 'error', message: 'Move the playhead inside the selected layer to split it' });
            return;
        }
        const second: ReelLayer = { ...l, id: layerId(), from: t };
        setDoc((d) => {
            const i = d.layers.findIndex((x) => x.id === id);
            const layers = [...d.layers];
            layers.splice(i, 1, { ...l, until: t }, second);
            return { ...d, layers };
        });
        setSelected(second.id);
    }, [doc.layers, player, setDoc, toast, setSelected]);

    const addText = useCallback((text = 'Your text') => {
        const t = Math.min(round1(player.t), Math.max(0, clip - 0.5));
        const layer: ReelLayer = { id: layerId(), kind: 'text', text, from: t, until: round1(Math.min(clip, t + 2.5)), y: 0.5, animation: 'pop' };
        setDoc((d) => ({ ...d, layers: [...d.layers, layer], hookId: d.hookId ?? (t < 0.5 ? layer.id : null) }));
        setSelected(layer.id);
    }, [clip, player, setDoc, setSelected]);

    const setSafeArea = useCallback((safeArea: SafeArea) => setDoc((d) => ({ ...d, safeArea })), [setDoc]);

    /** A card the read wasn't sure of, set (or left face down with null), and the equity worked out again. */
    const setCard = useCallback((target: CardTarget, card: CardCode | null) => {
        setReel((s) => {
            if (!s.read) return s;
            const r = s.read;
            const list = [...r[target.where]];
            const sure = [...r.sure[target.where]];
            list[target.index] = card;
            sure[target.index] = true;
            return { ...s, read: withEquity({ ...r, [target.where]: list, sure: { ...r.sure, [target.where]: sure } }) };
        });
        setReadEdited(true);
    }, [setReel]);

    const startFromRead = useCallback((r: ReadResult) => {
        resetReel({ doc: firstDoc(r, clip), read: r });
        setStatus('ready');
        setReadError(null);
        setReadEdited(true);
        toast({ kind: 'success', message: 'Your hand is on the reel' });
    }, [resetReel, clip, toast]);

    const fixIssue = useCallback((issue: SafeIssue) => {
        if (issue.y == null) {
            toast({ kind: 'error', message: 'There’s no clear spot for it — make it shorter or smaller' });
            return;
        }
        updateLayer(issue.layer.id, { y: Math.round(issue.y * 1000) / 1000, ...(issue.centre ? { x: undefined } : {}) });
    }, [updateLayer, toast]);

    const issues = useMemo(() => (mounted && mode === 'edit' ? safeIssues(renderDraft) : []), [mounted, mode, renderDraft]);
    const ideas = useMemo(() => hookIdeas(read), [read]);
    const names = useMemo(() => (read ? seats(read, doc.players).map((s) => s.label) : []), [read, doc.players]);

    /** Auto: the first layout again (lib/reel/hand.ts firstDoc), keeping what the creator added when asked. One undo step. */
    const autoLayout = useCallback((keepOwn: boolean) => {
        if (!read) return;
        const fresh = firstDoc(read, clip);
        setDoc((d) => {
            const own = keepOwn ? d.layers.filter((l) => l.kind === 'image' || l.kind === 'action' || (l.kind === 'text' && l.id !== d.hookId)) : [];
            // A line auto layout writes that's already kept isn't added twice.
            const placed = fresh.layers.filter((l) => !(l.kind === 'text' && l.id !== fresh.hookId && own.some((o) => o.kind === 'text' && o.text === l.text)));
            return { ...d, hookId: fresh.hookId, layers: [...placed, ...own] };
        });
        setSelected(null);
        toast({ kind: 'success', message: 'Laid out again — ⌘Z puts it back' });
    }, [read, clip, setDoc, toast, setSelected]);

    const ask = useAsk({
        state: history.present, duration: clip, profile,
        onApply: (next, readChanged) => { setReel(next); if (readChanged) setReadEdited(true); },
        onUndo: (fn) => { setReel(fn); setReadEdited(true); },
    });
    const { send: sendAsk } = ask;
    // Ask is always open on the right: the top bar's Ask bar sends into the same thread.
    const openAsk = useCallback((text: string) => { if (text.trim()) void sendAsk(text); }, [sendAsk]);

    // ── Keyboard ──────────────────────────────────────────────────
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
            if (document.querySelector('[role="dialog"]')) return;
            const mod = e.metaKey || e.ctrlKey;
            if (e.code === 'Space') { e.preventDefault(); player.toggle(); }
            else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
            else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
            else if ((e.key === 'Backspace' || e.key === 'Delete') && group.length > 1 && mode === 'edit') { e.preventDefault(); deleteLayers(group); }
            else if ((e.key === 'Backspace' || e.key === 'Delete') && selected && mode === 'edit') { e.preventDefault(); deleteLayer(selected); }
            else if (e.key === 'Escape') setSelected(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [player, undo, redo, selected, group, mode, deleteLayer, deleteLayers, setSelected]);

    // ── Layout ────────────────────────────────────────────────────
    const saveLabel = demo ? { kind: 'demo' as const, text: 'Demo · not saved' }
        : !online ? { kind: 'offline' as const, text: 'Offline' }
            : saveError && !saving ? { kind: 'failed' as const, text: 'Couldn’t save' }
                : dirty || saving ? { kind: 'saving' as const, text: 'Saving…' }
                    : { kind: 'saved' as const, text: 'Saved' };

    const banner = !online
        ? { kind: 'offline' as const }
        : saveError && !saving && !demo ? { kind: 'failed' as const, retryIn, error: saveError }
            : pendingBackup ? { kind: 'backup' as const } : null;

    const editable = mode === 'edit';
    let left;
    if (tool === 'hand') {
        if (mode === 'reading') left = <ReadingPanel status={status} startedAt={draft.updatedAt} note={note} onNote={setNote} />;
        else if (mode === 'failed') left = <TellHand duration={clip} readError={readError} note={note} onDone={startFromRead} />;
        else left = <HandPanel read={read!} names={doc.players} status={effStatus} unsure={unsureCards} player={player} onPick={setPicker} onConfirm={(t, c) => setCard(t, c)} />;
    } else if (tool === 'action') {
        left = <ActionPanel read={editable ? read : null} doc={doc} player={player} clip={clip} selected={selected} disabled={!editable} onDoc={setDoc} onSelect={setSelected} />;
    } else if (tool === 'players') {
        left = <PlayersPanel read={editable ? read : null} doc={doc} disabled={!editable} onDoc={setDoc} onBegin={begin} onEnd={end} />;
    } else if (tool === 'media') {
        left = <MediaPanel doc={doc} player={player} clip={clip} reelId={reelId} viewerId={viewerId} demo={demo} selected={selected} disabled={!editable} onDoc={setDoc} onSelect={setSelected} />;
    } else if (tool === 'stamp') {
        left = <StampPanel doc={doc} read={read} clip={clip} disabled={!editable} onDoc={setDoc} onSelect={setSelected} />;
    } else if (tool === 'auto') {
        left = <AutoPanel read={editable ? read : null} doc={doc} disabled={!editable} onLayout={autoLayout} />;
    } else if (tool === 'text') {
        left = <TextPanel doc={doc} selected={selected} disabled={!editable} onSelect={setSelected} onAdd={() => addText()} />;
    } else if (tool === 'overlay') {
        left = <OverlayPanel doc={doc} read={read} clip={clip} disabled={!editable} onDoc={setDoc} onSelect={setSelected} />;
    } else if (tool === 'audio') {
        left = <AudioPanel hasClip={!!clipUrl} />;
    } else if (tool === 'endcard') {
        left = <EndCardPanel doc={doc} profile={profile} onDoc={setDoc} onShow={() => { player.pause(); player.seek(clip + 0.9); }} />;
    } else if (tool === 'style') {
        left = <StylePanel />;
    } else {
        left = <SafePanel safeArea={doc.safeArea} onSafeArea={setSafeArea} issues={issues} onFix={fixIssue} onSelect={(id) => { setSelected(id); }} />;
    }

    // The right column is Ask; what's selected gets its top half.
    const inspecting = !!selectedLayer || group.length > 1;
    let right = null;
    if (group.length > 1) {
        right = (
            <div className={styles.panel}>
                <div className={styles.panelHead}>
                    <span className="overline">Selected · {group.length} layers</span>
                    <h2 className={`h-3 ${styles.panelTitle}`}>{group.length} layers</h2>
                    <span className="body-s">Drag any of them on the reel to move them together. Shift-click one to add it or take it out.</span>
                </div>
                <div className={styles.groupList}>
                    {doc.layers.filter((l) => group.includes(l.id)).map((l) => (
                        <div key={l.id} className={styles.groupItem}><Icon name={KIND_ICON[l.kind]} /><span className="grow">{layerName(l)}</span></div>
                    ))}
                </div>
                <div className="row gap-8">
                    <button type="button" className="btn btn-secondary btn-s" onClick={() => deleteLayers(group)}><Icon name="trash" />Delete them</button>
                    <button type="button" className="btn btn-ghost btn-s" onClick={() => setSelected(null)}>Clear</button>
                </div>
            </div>
        );
    } else if (selectedLayer) {
        right = (
            <Inspector
                layer={selectedLayer} isHook={!!selectedLayer && selectedLayer.id === doc.hookId} ideas={ideas} clip={clip} mode={mode} profile={profile} names={names}
                onChange={(patch) => selectedLayer && updateLayer(selectedLayer.id, patch)}
                onBegin={begin} onEnd={end}
                onDuplicate={() => selectedLayer && duplicateLayer(selectedLayer.id)}
                onDelete={() => selectedLayer && deleteLayer(selectedLayer.id)}
                onUseIdea={(text) => {
                    const hook = doc.layers.find((l) => l.id === doc.hookId);
                    if (selectedLayer?.kind === 'text') updateLayer(selectedLayer.id, { text });
                    else if (hook) { updateLayer(hook.id, { text }); setSelected(hook.id); }
                    else addText(text);
                }}
            />
        );
    }

    return (
        <div className={styles.shell}>
            {/* The clip plays here, unseen: the stage draws its frames onto a canvas with everything else. */}
            <video ref={videoRef} src={clipUrl ?? undefined} crossOrigin="anonymous" preload="auto" playsInline className={styles.hiddenVideo} />
            <TopBar
                title={title} onTitle={setTitle} save={saveLabel}
                onAsk={openAsk} askDisabled={!editable}
                onPreview={() => { setPreviewOpen(true); player.seek(0); player.play(); }}
                onExport={() => setExportOpen(true)} exportDisabled={!editable} rendering={rendering}
            />
            <div ref={bodyRef} className={styles.body} style={bodyStyle}>
                <ToolRail tool={tool} onTool={setTool} safeCount={issues.length} />
                <aside className={styles.left}>{left}</aside>
                <Stage
                    player={player} draft={renderDraft} profile={profile} safeArea={doc.safeArea} onSafeArea={setSafeArea}
                    mode={mode} selected={selected} onSelect={setSelected} group={group} onGroup={selectGroup}
                    onBegin={begin} onEnd={end} onMove={(id, at) => updateLayer(id, at)} onMoveGroup={moveGroup}
                    banner={banner && (
                        <StageBanner banner={banner} onRetry={() => void flush()} onRestore={restoreBackup} onDismiss={() => setBackupDismissed(true)} />
                    )}
                />
                <aside className={styles.right}>
                    <RightSplit
                        top={inspecting ? right : null}
                        topLabel={group.length > 1 ? `${group.length} layers` : selectedLayer ? (selectedLayer.id === doc.hookId ? 'Hook' : layerName(selectedLayer)) : ''}
                        bottom={<AskPanel ask={ask} disabled={!editable ? (mode === 'failed' ? 'Ask opens once the hand is read' : 'Ask opens once the cards are in') : !online ? 'Ask waits until you’re back online' : null} />}
                    />
                </aside>
                <Timeline
                    player={player} doc={doc} read={read} clip={clip} total={total} clipUrl={clipUrl} mode={mode}
                    selected={selected} group={group} onSelect={setSelected}
                    onTiming={(id, from, until) => updateLayer(id, { from, until })}
                    onBegin={begin} onEnd={end}
                    onSplit={() => selected && splitLayer(selected)}
                    onDuplicate={() => selected && duplicateLayer(selected)}
                    onDelete={() => selected && deleteLayer(selected)}
                    onUndo={undo} onRedo={redo} canUndo={history.canUndo} canRedo={history.canRedo}
                />
                <Splitter edge="left" sizes={sizes} body={bodyRef} />
                <Splitter edge="right" sizes={sizes} body={bodyRef} />
                <Splitter edge="timeline" sizes={sizes} body={bodyRef} />
            </div>
            <CardPicker target={picker} read={read} clipUrl={clipUrl} onClose={() => setPicker(null)} onUse={(card) => { if (picker) setCard(picker, card); setPicker(null); }} />
            <ExportDialog
                open={exportOpen} onClose={() => setExportOpen(false)}
                reelId={reelId} viewerId={viewerId} title={title} demo={demo} online={online}
                draft={renderDraft} profile={profile} player={player} clipUrl={clipUrl} issues={issues} unsure={unsureCards}
                onFix={fixIssue} onCheckCard={(t) => { setExportOpen(false); setPicker(t); }}
                onProgress={setRendering}
            />
            <Preview open={previewOpen} onClose={() => { setPreviewOpen(false); player.pause(); }} player={player} draft={renderDraft} profile={profile} />
        </div>
    );
}

function StageBanner({ banner, onRetry, onRestore, onDismiss }: {
    banner: { kind: 'offline' } | { kind: 'failed'; retryIn: number; error: string } | { kind: 'backup' };
    onRetry: () => void;
    onRestore: () => void;
    onDismiss: () => void;
}) {
    if (banner.kind === 'offline') {
        return (
            <div className={`${styles.stageBanner} ${styles.bannerInfo}`} role="status">
                <Icon name="wifi-off" />
                <div className="grow"><b>You’re offline</b><span>Keep editing. Reads, exports and Ask wait until you’re back.</span></div>
            </div>
        );
    }
    if (banner.kind === 'backup') {
        return (
            <div className={`${styles.stageBanner} ${styles.bannerInfo}`} role="status">
                <Icon name="info" />
                <div className="grow"><b>Edits from last time didn’t save</b><span>They’re kept on this device. Put them back?</span></div>
                <button type="button" className="btn btn-ghost btn-s" onClick={onDismiss}>Discard</button>
                <button type="button" className="btn btn-secondary btn-s" onClick={onRestore}>Restore</button>
            </div>
        );
    }
    return (
        <div className={`${styles.stageBanner} ${styles.bannerWarn}`} role="alert">
            <Icon name="alert" />
            <div className="grow">
                <b>{banner.error.replace(/\.$/, '')}{banner.retryIn > 0 ? ` · retrying in ${banner.retryIn} s` : ' · retrying'}</b>
                <span>Your edits are kept on this device until it goes through.</span>
            </div>
            <button type="button" className="btn btn-secondary btn-s" onClick={onRetry}>Retry now</button>
        </div>
    );
}
