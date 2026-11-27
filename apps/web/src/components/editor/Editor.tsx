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
//
// Sound and look: the reel's audio layers play in step with the playhead
// (reel-audio.ts useReelAudio) at the reel's Sounds level, and the clip at its
// clip volume. The clip's loudness is measured once (lib/reel/loudness.ts) and
// kept on the doc; the auto sounds (lib/reel/autosound.ts) are laid out again
// whenever what they're timed to changes — the read, the hook, the stamp, the
// end card, the loudness, the kit, the clip's length — as an amendment to the
// edit that caused it, never an undo step of their own (history.ts amend). A
// reel drawn in a style kit gets that kit's pieces in the profile it's drawn
// with (RenderProfile.reelKit), so the stage, the preview and the export draw
// it while the end card keeps the brand's kit.
//
// Ask also makes the brand's pieces from here (AskPanel.tsx useAsk): a new
// style kit, followed here every 5 s until it's drawn and then put on this
// reel, and the end card's design, shown at once and saved — to the brand
// (end-card/actions.ts saveEndCard), or onto this reel's own card when it has
// one, with the layout, button, line and colours still the brand's.
//
// The Free plan (`pro` false): everything here works, but the reel is drawn
// with the watermark whatever the doc says (the backend forces it on a Free
// export, so the stage, the preview and the export dialog show what comes out),
// Ask can't turn it off, new style kits are Pro, and the export dialog spends
// the one free export or offers Pro.
//
// On a phone (below 900px) the same parts stack instead (phone.tsx): the reel,
// a strip with play and undo, then the tabs Ask, Tools (the rail and its
// panel), Timeline and Layer. Selecting something opens Layer, unless the
// timeline is showing, where a tap on a bar selects it to drag; with nothing
// selected Layer lists every layer to pick one.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type SetStateAction } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/client';
import { Icon, type IconName } from '@/components/ui/Icon';
import { clockTenths, firstDoc, hookIdeas, layerId, seats, unsure } from '@/lib/reel/hand';
import { cardDesign, clipLength, reelLength, type RenderProfile } from '@/lib/reel/render';
import { withEquity, type ChatProfile, type ReelLooks } from '@/lib/reel/chat';
import type { CardCode, ReadResult, ReelDoc, ReelDraft, ReelLayer, ReelStatus, SafeArea } from '@/lib/reel/types';
import type { Kit } from '@/lib/data/profile';
import type { KitDef } from '@/lib/reel/kit';
import { applyKit, kitPieceLayer, type KitPieceChoice } from '@/lib/reel/kit-layout';
import { autoSounds, sameSounds, soundLevelOf, withSounds } from '@/lib/reel/autosound';
import { densityOf } from '@/lib/reel/density';
import { measureLoudness } from '@/lib/reel/loudness';
import { saveReel, pollReel } from '@/app/(editor)/actions';
import { saveEndCard } from '@/app/(editor)/end-card/actions';
import { saveProfile } from '@/app/(studio)/brand/actions';
import { createClient } from '@/lib/supabase/browser';
import { KIT_COLUMNS, kitWithDef } from '@/components/brand/brand';
import type { CardState } from '@/components/endcard/model';
import { Player, usePlaying, useTime } from './player';
import { useHistory } from './history';
import { layerName, safeIssues, type SafeIssue } from './safe';
import { TopBar } from './TopBar';
import { ToolRail, type Tool } from './ToolRail';
import { HandPanel, type CardTarget } from './HandPanel';
import { ReadingPanel } from './ReadingPanel';
import { TellHand } from './TellHand';
import { ReplayPanel } from './ReplayPanel';
import { ReplayLookPanel } from './ReplayLookPanel';
import { withReplay } from '@/lib/reel/replay-doc';
import { storyOf } from '@/lib/reel/voice';
import type { ReplayDoc } from '@/lib/reel/replay';
import { AutoPanel, EndCardPanel, OverlayPanel, SafePanel, StampPanel, TextPanel } from './ToolPanels';
import { AudioPanel } from './AudioPanel';
import { StylePanel } from './StylePanel';
import { useMyStyles } from './my-styles';
import { useReelAudio } from './reel-audio';
import { ActionPanel, PlayersPanel } from './HandTools';
import { MediaPanel } from './MediaPanel';
import { SIZE_VAR, Splitter, usePanelSizes } from './Splitter';
import { Stage } from './Stage';
import { Inspector } from './Inspector';
import { AskPanel, useAsk } from './AskPanel';
import { RightSplit } from './RightSplit';
import { stopAfter, stopBefore, streetStops, Timeline } from './Timeline';
import { PhoneLayerBack, PhoneLayerList, PhoneStrip, PhoneTabs, useCompact, type PhoneTab } from './phone';
import { CardPicker } from './CardPicker';
import { ExportDialog } from './ExportDialog';
import { Tour } from './Tour';
import { Preview } from './Preview';
import styles from './editor.module.css';

const KIND_ICON: Record<ReelLayer['kind'], IconName> = { text: 'type', players: 'users', runout: 'layers', stamp: 'trophy', action: 'zap', image: 'image', audio: 'music' };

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
const NO_KITS: Kit[] = [];

/** A kit as the reel is drawn in it; one made in this visit (no def yet) as an empty one. */
const defOf = (k: Kit): KitDef => k.def ?? { id: k.id, name: k.name, palette: [], pieces: {} };

/** An audio layer as the creator's own: no longer re-laid out with the auto sounds. */
function ownSound(l: ReelLayer): ReelLayer {
    if (l.kind !== 'audio' || !l.sound?.auto) return l;
    const sound = { ...l.sound };
    delete sound.auto;
    const out = { ...l, sound };
    delete out.priority;
    return out;
}

const KIT_POLL_MS = 5000;

export function Editor({ draft, profile: brandProfile, kits: initialKits = NO_KITS, clipUrl: initialClipUrl, viewerId, demo, pro, tour = false }: {
    draft: ReelDraft;
    profile: EditorProfile;
    /** The creator's style kits, for the Style panel and the kit the reel is drawn in. */
    kits?: Kit[];
    clipUrl: string | null;
    viewerId: string;
    demo: boolean;
    /** Pro (paid); false is the Free plan. */
    pro: boolean;
    /** Run the first reel's walkthrough (a copy of the sample hand, not yet walked through on this account). */
    tour?: boolean;
}) {
    const router = useRouter();
    const toast = useToast();
    const mounted = useMounted();
    const reelId = draft.id;
    /** The creator's kits, with any Ask started in this visit. */
    const [kits, setKits] = useState<Kit[]>(initialKits);
    /** The end card's look and design as Ask left them; null until Ask changes the card. */
    const [cardEdit, setCardEdit] = useState<CardState | null>(null);

    // ── The reel ──────────────────────────────────────────────────
    const history = useHistory<ReelState>({ doc: draft.doc, read: draft.read });
    const { doc, read } = history.present;
    const { set: setReel, amend: amendReel, reset: resetReel, begin, end, undo, redo } = history;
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
    // ── The end card, as Ask changes it ───────────────────────────
    /** This reel has a card of its own (the end card editor's "just this reel"): its design lives in the doc. */
    const ownCard = !!doc.endCardDesign;
    const card = useMemo<CardState>(() => ({
        look: cardEdit?.look ?? { endCard: brandProfile.endCard, cta: brandProfile.cta, platforms: brandProfile.platforms, primary: brandProfile.primary, secondary: brandProfile.secondary },
        design: !ownCard && cardEdit ? cardEdit.design : cardDesign(doc, brandProfile),
    }), [cardEdit, brandProfile, ownCard, doc]);
    /** The brand with Ask's changes to the card in: what everything here draws and tells Ask. */
    const profile = useMemo<EditorProfile>(() => {
        if (!cardEdit) return brandProfile;
        const k = card.design.kitId ? kits.find((x) => x.id === card.design.kitId) : undefined;
        return { ...brandProfile, ...cardEdit.look, ...(ownCard ? {} : { endCardDesign: cardEdit.design }), kit: k ? { id: k.id, pieces: k.pieces } : null };
    }, [brandProfile, cardEdit, card.design.kitId, kits, ownCard]);

    const clip = clipLength({ clipDuration, doc });
    const total = reelLength({ doc }, clip, profile);
    // Free reels always carry the watermark: drawn here as the backend's export will have it.
    const renderDraft = useMemo(() => ({ doc: pro || doc.watermark ? doc : { ...doc, watermark: true }, read, clipDuration: clip }), [doc, read, clip, pro]);

    // ── Kit, How busy, sound level ────────────────────────────────
    const kitEntry = kits.find((k) => k.id === doc.kitId && k.status !== 'failed');
    const docKit = useMemo(() => (kitEntry ? defOf(kitEntry) : null), [kitEntry]);
    /** What the stage, the preview and the export draw with: the profile and the kit the doc is in. */
    const renderProfile = useMemo<EditorProfile>(() => ({ ...profile, reelKit: docKit }), [profile, docKit]);
    const density = densityOf(doc, profile.density);
    const soundLevel = soundLevelOf(doc, profile.sounds);
    const myStyles = useMyStyles();
    const looks = useMemo<ReelLooks>(() => ({
        kits: kits.filter((k) => k.status === 'ready').map(defOf), styles: myStyles, density: profile.density, sounds: profile.sounds, watermarkLocked: !pro,
    }), [kits, myStyles, profile.density, profile.sounds, pro]);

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

    // ── On a phone ────────────────────────────────────────────────
    const compact = useCompact();
    // A reel still being read, or with a card to check, opens on the Hand panel; a ready one on Ask.
    const [phoneTab, setPhoneTab] = useState<PhoneTab>(() => (status === 'needs_check' || status === 'uploading' || status === 'reading' || (status === 'failed' && !draft.read) ? 'tools' : 'ask'));
    /** Opens a tool's panel, and on a phone the Tools tab it's in. */
    const openTool = (t: Tool) => { setTool(t); setPhoneTab('tools'); };
    // Something newly selected opens the Layer tab with its settings — but not over the timeline, where a tap selects a bar to drag it.
    const selectionKey = group.length > 1 ? group.join() : selected;
    const [seenSelection, setSeenSelection] = useState(selectionKey);
    if (seenSelection !== selectionKey) {
        setSeenSelection(selectionKey);
        if (selectionKey && compact && phoneTab !== 'timeline') setPhoneTab('layer');
    }

    // ── Panel sizes ───────────────────────────────────────────────
    const bodyRef = useRef<HTMLDivElement>(null);
    const sizes = usePanelSizes();
    const bodyStyle = { [SIZE_VAR.left]: `${sizes.left}px`, [SIZE_VAR.right]: `${sizes.right}px`, [SIZE_VAR.timeline]: `${sizes.timeline}px` } as CSSProperties;

    // ── Playback ──────────────────────────────────────────────────
    const [player] = useState(() => new Player());
    const [video, setVideo] = useState<HTMLVideoElement | null>(null);

    useEffect(() => {
        const v = video;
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
    }, [player, video, clipUrl, clipDuration]);

    useEffect(() => { player.setLengths(clip, total); }, [player, clip, total]);
    useEffect(() => () => player.destroy(), [player]);
    useReelAudio(player, doc, soundLevel, video);

    // ── Autosave ──────────────────────────────────────────────────
    // A reel made on the phone becomes the web's on its first save (`adopt`), its corrected hand as the read
    // (lib/reel/from-mobile.ts). `since`: a save is refused if the phone changed the reel after it was opened here.
    const phone = draft.origin === 'phone';
    const since = draft.updatedAt;
    const payload = useMemo(() => JSON.stringify(
        mode !== 'edit' ? { title, since } : { title, doc, since, ...(readEdited || phone ? { read, status: effStatus, readError: null } : {}), ...(phone ? { adopt: true } : {}) },
    ), [mode, title, doc, read, readEdited, effStatus, phone, since]);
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

    // ── Loudness and auto sounds ──────────────────────────────────
    // The clip's loudness, once per clip: what the auto sounds keep clear of and
    // fit their level to. [] when it has no sound this browser can decode, so
    // it isn't measured again; kept here too, for an undo back past it.
    const loudKnown = doc.loudness !== undefined;
    const measured = useRef<number[] | null>(null);
    useEffect(() => {
        if (mode !== 'edit' || !clipUrl || loudKnown) return;
        const put = (levels: number[]) => amendReel((s) => (s.doc.loudness !== undefined ? s : { ...s, doc: { ...s.doc, loudness: levels } }));
        if (measured.current) { put(measured.current); return; }
        const ac = new AbortController();
        void measureLoudness(clipUrl, ac.signal).then((levels) => {
            if (ac.signal.aborted) return;
            measured.current = levels ?? [];
            put(levels ?? []);
        });
        return () => ac.abort();
    }, [mode, clipUrl, loudKnown, amendReel]);

    // The auto sounds follow the hand: laid out again when what they're timed to
    // changes, and only when that changes them (sameSounds). An auto sound the
    // creator deleted stays gone until then.
    const hookLayer = doc.layers.find((l) => l.id === doc.hookId);
    const stampLayer = doc.layers.find((l) => l.kind === 'stamp' && l.text?.trim());
    const soundKey = mode === 'edit' && read ? JSON.stringify([
        read.reveals, read.shown, read.equity, read.near, read.far, read.hero,
        hookLayer?.kind === 'text' && hookLayer.from < 0.1 && !!hookLayer.text?.trim(), stampLayer?.text, stampLayer?.from,
        doc.endCard, doc.loudness?.length ?? -1, docKit?.id ?? null, Object.keys(docKit?.pieces.sounds ?? {}).join(), clip,
    ]) : '';
    useEffect(() => {
        if (!soundKey) return;
        amendReel((s) => {
            const next = autoSounds({ doc: s.doc, read: s.read, clip, kit: docKit, seed: reelId });
            return sameSounds(s.doc.layers, next) ? s : { ...s, doc: withSounds(s.doc, next) };
        });
    }, [soundKey, clip, docKit, reelId, amendReel]);

    // ── Edits ─────────────────────────────────────────────────────
    const setDoc = useCallback((fn: (d: ReelDoc) => ReelDoc) => setReel((s) => ({ ...s, doc: fn(s.doc) })), [setReel]);
    /** A table replay changed (an assumption, the text read again): its sounds and the layers that ran to its end follow. */
    const setReplay = useCallback((next: ReplayDoc) => setDoc((d) => withReplay(d, next)), [setDoc]);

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
        const copy: ReelLayer = { ...ownSound(l), id: layerId(), from: round1(from), until: round1(Math.min(clip, from + len)) };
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
        // A sound's second half plays on from where the first stopped; both are the creator's now.
        const base = ownSound(l);
        const second: ReelLayer = { ...base, id: layerId(), from: t, ...(base.sound ? { sound: { ...base.sound, offset: round1(base.sound.offset + t - l.from) } } : {}) };
        setDoc((d) => {
            const i = d.layers.findIndex((x) => x.id === id);
            const layers = [...d.layers];
            // An auto sound's id is its moment's (`auto-river`): the creator's halves get their own.
            layers.splice(i, 1, { ...base, id: base === l ? l.id : layerId(), until: t }, second);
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

    /** Draws the reel in a kit (or its style, with null): laid out for it in one undo step. */
    const pickKit = useCallback((id: string | null) => {
        const k = id ? kits.find((x) => x.id === id) : undefined;
        if (id && (!k || k.status !== 'ready')) return;
        setDoc((d) => applyKit(d, k ? defOf(k) : null, read, clip));
        setSelected(null);
        toast({ kind: 'success', message: k ? `Drawn in ${k.name} — ⌘Z puts it back` : 'Back to the style — ⌘Z puts the kit back' });
    }, [kits, read, clip, setDoc, setSelected, toast]);

    const addKitPiece = useCallback((choice: KitPieceChoice) => {
        if (!docKit) return;
        const layer = kitPieceLayer(docKit, choice, round1(player.t), clip, read);
        setDoc((d) => ({ ...d, layers: [...d.layers, layer] }));
        setSelected(layer.id);
    }, [docKit, player, clip, read, setDoc, setSelected]);

    /** A sound trimmed at its start: the file starts later too. */
    const trimSound = useCallback((id: string, from: number, offset: number) => {
        setDoc((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id && l.sound ? { ...l, from, sound: { ...l.sound, offset } } : l)) }));
    }, [setDoc]);

    /** Saves end card changes one after another, so the last one wins. */
    const cardSaves = useRef<Promise<void>>(Promise.resolve());
    const onCard = useCallback((next: CardState) => {
        setCardEdit(next);
        if (ownCard) setReel((s) => ({ ...s, doc: { ...s.doc, endCardDesign: next.design } }));
        if (demo) return;
        cardSaves.current = cardSaves.current.then(async () => {
            const res = await (ownCard ? saveProfile(next.look) : saveEndCard({ scope: 'every', design: next.design, look: next.look }))
                .catch(() => ({ ok: false as const, error: 'Check your connection and try again.' }));
            if (!res.ok) toast({ kind: 'error', message: `Your end card didn’t save: ${res.error}` });
        });
    }, [ownCard, demo, setReel, toast]);

    const onKitStarted = useCallback((kitId: string, prompt: string) => {
        setKits((all) => [{ id: kitId, name: 'New style', prompt, status: 'drawing', progress: { done: 0, total: 10 }, pieces: {}, error: null, createdAt: new Date().toISOString() }, ...all]);
    }, []);

    const ask = useAsk({
        state: history.present, duration: clip, profile, looks, card, kits,
        onApply: (next, readChanged) => { setReel(next); if (readChanged) setReadEdited(true); },
        onUndo: (fn) => { setReel(fn); setReadEdited(true); },
        onCard, onKitStarted,
    });
    const { send: sendAsk, kitDone } = ask;

    // Follows kits being drawn (one Ask started) until each is ready or failed; Ask puts its own on the reel.
    const drawingKits = kits.filter((k) => k.status === 'drawing').map((k) => k.id).join(',');
    useEffect(() => {
        if (!drawingKits || demo) return;
        let stopped = false;
        const supabase = createClient();
        const tick = async () => {
            const { data, error } = await supabase.from('reel_kits').select(KIT_COLUMNS).in('id', drawingKits.split(','));
            if (stopped || error || !data) return;
            const fresh = data.map(kitWithDef);
            setKits((all) => all.map((k) => fresh.find((f) => f.id === k.id) ?? k));
            for (const f of fresh) {
                if (f.status === 'drawing') continue;
                const onReel = kitDone(f);
                if (f.status === 'ready') toast({ kind: 'success', message: onReel ? `${f.name} is on this reel now — ⌘Z puts it back` : `${f.name} is ready` });
                else toast({ kind: 'error', message: `${f.name === 'New style' ? 'Your new style' : f.name} couldn’t be drawn` });
            }
        };
        void tick();
        const timer = setInterval(() => void tick(), KIT_POLL_MS);
        return () => { stopped = true; clearInterval(timer); };
    }, [drawingKits, demo, kitDone, toast]);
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
    if (tool === 'hand' && doc.replay) {
        left = <ReplayPanel replay={doc.replay} demo={demo} onChange={setReplay} />;
    } else if ((tool === 'style' || tool === 'players') && doc.replay) {
        // A replay's look and seats live on the table itself: the Table tool, opened on the matching tab.
        left = <ReplayLookPanel key={tool} replay={doc.replay} tab={tool === 'players' ? 'players' : 'table'} kits={kits} demo={demo} onChange={setReplay} />;
    } else if (tool === 'hand') {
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
        left = (
            <AudioPanel
                doc={doc} clip={clip} kit={docKit} level={soundLevel} player={player} clipUrl={clipUrl} reelId={reelId} viewerId={viewerId} demo={demo} story={storyOf(doc, read)}
                selected={selected} disabled={!editable} onDoc={setDoc} onBegin={begin} onEnd={end} onSelect={setSelected}
            />
        );
    } else if (tool === 'endcard') {
        left = <EndCardPanel doc={doc} profile={profile} onDoc={setDoc} onShow={() => { player.pause(); player.seek(clip + 0.9); }} />;
    } else if (tool === 'style') {
        left = (
            <StylePanel
                doc={doc} kits={kits} kit={docKit} density={density} profile={profile} disabled={!editable} pro={pro}
                onDoc={setDoc} onBegin={begin} onEnd={end} onPickKit={pickKit} onAddPiece={addKitPiece}
            />
        );
    } else {
        left = <SafePanel safeArea={doc.safeArea} onSafeArea={setSafeArea} issues={issues} onFix={fixIssue} onSelect={(id) => { setSelected(id); }} />;
    }

    // The right column is Ask; what's selected gets its top half (on a phone, the Layer tab).
    const inspecting = !!selectedLayer || group.length > 1;
    const inspectLabel = group.length > 1 ? `${group.length} layers` : selectedLayer ? (selectedLayer.id === doc.hookId ? 'Hook' : layerName(selectedLayer)) : '';
    const stops = [...new Set([0, ...streetStops(read, doc.endCard, clip, doc.replay).map((m) => m.t)])].sort((a, b) => a - b);
    /** A layer picked from the Layer tab's list: selected, and the playhead moved to where it shows. */
    const pickLayer = (id: string) => {
        const l = doc.layers.find((x) => x.id === id);
        if (!l) return;
        setSelected(id);
        if (player.t < l.from || player.t > l.until) player.seek(Math.min(l.until, l.from + 0.05));
    };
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
            <video ref={setVideo} src={clipUrl ?? undefined} crossOrigin="anonymous" preload="auto" playsInline className={styles.hiddenVideo} />
            <TopBar
                title={title} onTitle={setTitle} save={saveLabel}
                onAsk={openAsk} askDisabled={!editable}
                onPreview={() => { setPreviewOpen(true); player.seek(0); player.play(); }}
                onExport={() => setExportOpen(true)} exportDisabled={!editable} rendering={rendering}
                sample={!!draft.doc?.sample}
            />
            <div ref={bodyRef} className={styles.body} style={bodyStyle} data-tab={phoneTab}>
                <div className={styles.toolsPane}>
                    <ToolRail tool={tool} onTool={setTool} safeCount={issues.length} />
                    <aside className={styles.left}>{left}</aside>
                </div>
                <Stage
                    player={player} draft={renderDraft} profile={renderProfile} safeArea={doc.safeArea} onSafeArea={setSafeArea}
                    mode={mode} selected={selected} onSelect={setSelected} group={group} onGroup={selectGroup}
                    onBegin={begin} onEnd={end} onMove={(id, at) => updateLayer(id, at)} onMoveGroup={moveGroup}
                    banner={banner && (
                        <StageBanner banner={banner} onRetry={() => void flush()} onRestore={restoreBackup} onDismiss={() => setBackupDismissed(true)} />
                    )}
                />
                <aside className={styles.right}>
                    <RightSplit
                        top={inspecting && !compact ? right : null}
                        topLabel={inspectLabel}
                        bottom={<AskPanel ask={ask} disabled={!editable ? (mode === 'failed' ? 'Ask opens once the hand is read' : 'Ask opens once the cards are in') : !online ? 'Ask waits until you’re back online' : null} />}
                    />
                </aside>
                <Timeline
                    player={player} doc={doc} read={read} clip={clip} total={total} clipUrl={clipUrl} mode={mode}
                    selected={selected} group={group} onSelect={setSelected} soundLevel={soundLevel}
                    onTiming={(id, from, until) => updateLayer(id, { from, until })}
                    onSoundTrim={trimSound} onClipSound={() => openTool('audio')}
                    onBegin={begin} onEnd={end}
                    onSplit={() => selected && splitLayer(selected)}
                    onDuplicate={() => selected && duplicateLayer(selected)}
                    onDelete={() => selected && deleteLayer(selected)}
                    onUndo={undo} onRedo={redo} canUndo={history.canUndo} canRedo={history.canRedo}
                />
                <Splitter edge="left" sizes={sizes} body={bodyRef} />
                <Splitter edge="right" sizes={sizes} body={bodyRef} />
                <Splitter edge="timeline" sizes={sizes} body={bodyRef} />
                {/* A phone's strip, tabs and Layer tab; hidden on a desktop (editor.module.css). */}
                <ReelStrip
                    player={player} total={total} stops={stops}
                    onUndo={undo} onRedo={redo} canUndo={history.canUndo} canRedo={history.canRedo}
                />
                <PhoneTabs tab={phoneTab} onTab={setPhoneTab} marked={inspecting} badge={issues.length} />
                {compact ? (
                    <aside className={styles.layerPane} aria-label="Layer">
                        {inspecting ? (
                            <>
                                <PhoneLayerBack label={inspectLabel} onBack={() => setSelected(null)} />
                                {right}
                            </>
                        ) : (
                            <PhoneLayerList
                                layers={editable ? [...doc.layers].sort((a, b) => a.from - b.from).map((l) => ({ id: l.id, icon: KIND_ICON[l.kind], name: l.id === doc.hookId ? `Hook · ${layerName(l)}` : layerName(l), meta: clockTenths(l.from) })) : []}
                                empty={editable ? 'Nothing on the reel yet. Add text, a stamp or a sound under Tools, or ask for one.' : 'The layers appear once the hand is in.'}
                                onPick={pickLayer}
                            />
                        )}
                    </aside>
                ) : null}
            </div>
            <CardPicker target={picker} read={read} clipUrl={clipUrl} onClose={() => setPicker(null)} onUse={(card) => { if (picker) setCard(picker, card); setPicker(null); }} />
            <ExportDialog
                open={exportOpen} onClose={() => setExportOpen(false)}
                reelId={reelId} viewerId={viewerId} title={title} demo={demo} pro={pro} online={online}
                draft={renderDraft} profile={renderProfile} player={player} clipUrl={clipUrl} issues={issues} unsure={unsureCards}
                onFix={fixIssue} onCheckCard={(t) => { setExportOpen(false); setPicker(t); }}
                onProgress={setRendering}
            />
            <Preview open={previewOpen} onClose={() => { setPreviewOpen(false); player.pause(); }} player={player} draft={renderDraft} profile={renderProfile} />
            {tour ? <Tour onOwnHand={() => router.push('/?upload=1')} /> : null}
        </div>
    );
}

/** The phone's strip, reading the playhead itself so only it re-renders while the reel plays. */
function ReelStrip({ player, total, stops, onUndo, onRedo, canUndo, canRedo }: {
    player: Player; total: number; stops: number[];
    onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
}) {
    const t = useTime(player);
    const playing = usePlaying(player);
    return (
        <PhoneStrip
            t={t} total={total} playing={playing} onToggle={() => player.toggle()}
            onPrev={() => player.seek(stopBefore(stops, player.t))}
            onNext={() => { const s = stopAfter(stops, player.t); if (s != null) player.seek(s); }}
            onUndo={onUndo} onRedo={onRedo} canUndo={canUndo} canRedo={canRedo}
        />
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
