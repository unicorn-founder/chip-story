'use client';

// src/components/endcard/EndCardEditor.tsx
//
// The end card editor (Figma "Web app — Studio (draft)" → End card editor:
// Layout 272:5058, Animate 275:5215, Music & sounds 275:5620, Style 276:5437,
// Ask 276:5833, opening it and the notes 277:5702): the card every reel ends
// on as a short reel of its own, in the reel editor's shell — top bar, tool
// rail, the tool's panel, the stage, Ask on the right (with the inspector over
// it while something is selected) and the timeline,
// the panels resizing from their inner edges (components/editor/Splitter.tsx).
// The behaviour follows the phone's (apps/mobile/app/end-card.tsx).
//
// This file holds what they share: the card (the design and the brand's look,
// with undo — model.ts), the card's own clock and sound, the selection, the
// reel's last frame when it was opened from a reel, and Save. Save is a
// button, not autosave: for every reel it writes the brand (the design and
// its look), for just this reel the reel's own copy (../../app/(editor)/end-card/actions.ts).
// Leaving with unsaved changes asks first. Demo mode never saves.
//
// On a phone (below 900px) it stacks as the reel editor does (components/
// editor/phone.tsx): the card, a strip with play and undo, then the tabs Ask,
// Tools, Timeline and Layer. Selecting something opens Layer, except over the
// timeline; with nothing selected Layer lists everything on the card.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import type { Kit } from '@/lib/data/profile';
import type { CardElement, CardPlace, EndCardDesign } from '@/lib/reel/end-card';
import type { SafeArea } from '@/lib/reel/types';
import { saveEndCard } from '@/app/(editor)/end-card/actions';
import { useHistory } from '@/components/editor/history';
import { SIZE_VAR, Splitter, usePanelSizes } from '@/components/editor/Splitter';
import { RightSplit } from '@/components/editor/RightSplit';
import { PhoneLayerBack, PhoneLayerList, PhoneStrip, PhoneTabs, useCompact, type PhoneTab } from '@/components/editor/phone';
import { CardSound } from './audio';
import { CardClock, useClockPlaying, useClockTime } from './clock';
import { CardRail, type CardTool } from './CardRail';
import { CardTopBar, type SaveState } from './CardTopBar';
import { CardStage, type LayerTools } from './CardStage';
import { CardInspector } from './CardInspector';
import { CardAskPanel, useCardAsk } from './CardAsk';
import { cardStops, CardTimeline, lanesOf, type Lane } from './CardTimeline';
import { CardPreview } from './CardPreview';
import { LayoutPanel, type LayoutTab } from './LayoutPanel';
import { AnimatePanel } from './AnimatePanel';
import { SoundPanel, type SoundTab } from './SoundPanel';
import { MediaPanel, SafePanel, StylePanel, TextPanel } from './CardPanels';
import {
    backgroundLabel, duplicate, isExtra, isPart, isSound, partLabel, remove, renderProfileOf, restTime, setAnim, setExtra, shownParts, startAt,
    type CardLook, type CardState, type Scope, type Selection,
} from './model';
import { measure } from './upload';
import editor from '@/components/editor/editor.module.css';

const SIZES_KEY = 'pc.endcard.panels';

function onlineSubscribe(fn: () => void) {
    window.addEventListener('online', fn);
    window.addEventListener('offline', fn);
    return () => { window.removeEventListener('online', fn); window.removeEventListener('offline', fn); };
}

export function EndCardEditor({ brand, look, brandDesign, reelDesign, reel, initialScope, kits, viewerId, demo }: {
    brand: { handle: string; avatarUrl: string | null; kitId: string | null };
    look: CardLook;
    /** The brand's card: what every reel ends on. */
    brandDesign: EndCardDesign;
    /** From a reel, its own copy (or the brand's card to copy). */
    reelDesign: EndCardDesign | null;
    reel: { id: string; title: string; clipUrl: string | null; clipDuration: number | null } | null;
    initialScope: Scope;
    kits: Kit[];
    viewerId: string;
    demo: boolean;
}) {
    const toast = useToast();
    const router = useRouter();

    // ── The card ──────────────────────────────────────────────────
    const [initial] = useState<CardState>(() => ({ design: initialScope === 'reel' && reelDesign ? reelDesign : brandDesign, look }));
    const history = useHistory<CardState>(initial);
    const state = history.present;
    const d = state.design;
    const { set, begin, end, undo, redo } = history;
    const [scope, setScope] = useState<Scope>(initialScope);
    const handle = brand.handle || 'yourhandle';
    const hasClip = !!reel?.clipUrl;
    const edit = useCallback((fn: (s: CardState) => CardState) => set(fn), [set]);
    const editDesign = useCallback((fn: (x: EndCardDesign) => EndCardDesign) => set((s) => ({ ...s, design: fn(s.design) })), [set]);

    // ── Saving ────────────────────────────────────────────────────
    const json = useMemo(() => JSON.stringify(state), [state]);
    const [saved, setSaved] = useState(() => ({ json: JSON.stringify(initial), scope: initialScope, look: JSON.stringify(initial.look) }));
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const dirty = json !== saved.json || scope !== saved.scope;
    const online = useSyncExternalStore(onlineSubscribe, () => navigator.onLine, () => true);

    const save = useCallback(async () => {
        if (demo) { toast({ kind: 'error', message: 'Demo mode doesn’t save changes.' }); return; }
        if (saving) return;
        const at = { json, scope, look: JSON.stringify(state.look) };
        setSaving(true);
        setSaveError(null);
        // For just this reel the look goes to the brand only when it changed.
        const lookChanged = at.look !== saved.look;
        const res = await saveEndCard({ scope, reelId: reel?.id ?? null, design: state.design, look: scope === 'every' || lookChanged ? state.look : null })
            .catch(() => ({ ok: false as const, error: 'Couldn’t save. Check your connection and try again.' }));
        setSaving(false);
        if (res.ok) {
            setSaved(at);
            toast({
                kind: 'success', message: scope === 'reel' ? 'Saved on this reel' : 'Saved · every reel ends on it',
                ...(reel ? { action: { label: 'Back to the reel', run: () => router.push(`/reels/${reel.id}/edit`) } } : {}),
            });
        } else {
            setSaveError(res.error);
            toast({ kind: 'error', message: res.error });
        }
    }, [demo, saving, json, scope, state, saved.look, reel, toast, router]);

    useEffect(() => {
        if (!dirty || demo) return;
        const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty, demo]);

    const saveState: SaveState = demo ? { kind: 'demo', text: 'Demo · not saved' }
        : saving ? { kind: 'saving', text: 'Saving…' }
            : saveError && dirty ? { kind: 'failed', text: 'Couldn’t save' }
                : dirty ? { kind: 'dirty', text: 'Unsaved changes' }
                    : { kind: 'saved', text: 'Saved' };

    // ── Tools and selection ───────────────────────────────────────
    const [tool, setTool] = useState<CardTool>('layout');
    const [layoutTab, setLayoutTab] = useState<LayoutTab>('layouts');
    const [soundTab, setSoundTab] = useState<SoundTab>('music');
    const [selected, setSelectedOnly] = useState<Selection>(null);
    /** Several parts and extras selected on the stage at once (components/editor/marquee.ts); empty when one or none is. */
    const [group, setGroup] = useState<string[]>([]);
    /** Selecting one thing, from anywhere, ends a group selection. */
    const setSelected = useCallback((s: Selection) => { setSelectedOnly(s); setGroup([]); }, []);
    const selectGroup = useCallback((ids: string[]) => { setSelectedOnly(null); setGroup(ids); }, []);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [safeArea, setSafeArea] = useState<SafeArea>('tiktok');
    const [focusText, setFocusText] = useState(0);
    const parts = useMemo(() => shownParts(state), [state]);
    // ── On a phone ────────────────────────────────────────────────
    const compact = useCompact();
    const [phoneTab, setPhoneTab] = useState<PhoneTab>('tools');
    /** Opens a tool's panel, and on a phone the Tools tab it's in. */
    const openTool = (t: CardTool) => { setTool(t); setPhoneTab('tools'); };
    // Something newly selected opens the Layer tab with its settings — but not over the timeline, where a tap selects a bar to drag it.
    const selectionKey = group.length > 1 ? group.join() : selected;
    const [seenSelection, setSeenSelection] = useState(selectionKey);
    if (seenSelection !== selectionKey) {
        setSeenSelection(selectionKey);
        if (selectionKey && compact && phoneTab !== 'timeline') setPhoneTab('layer');
    }
    const names = useMemo(() => Object.fromEntries((['avatar', 'handle', 'cta', 'line'] as CardElement[]).map((k) => [k, partLabel(k, state.look, handle)])) as Record<CardElement, string>, [state.look, handle]);

    // ── Panel sizes ───────────────────────────────────────────────
    const bodyRef = useRef<HTMLDivElement>(null);
    const sizes = usePanelSizes(SIZES_KEY);
    const bodyStyle = { [SIZE_VAR.left]: `${sizes.left}px`, [SIZE_VAR.right]: `${sizes.right}px`, [SIZE_VAR.timeline]: `${sizes.timeline}px` } as CSSProperties;

    // ── The clock and the sound ───────────────────────────────────
    const [clock] = useState(() => new CardClock(restTime(initial), initial.design.duration));
    const [sound] = useState(() => new CardSound(clock));
    useEffect(() => { clock.setDuration(d.duration); }, [clock, d.duration]);
    useEffect(() => sound.attach(), [sound]);
    useEffect(() => { sound.setDesign(d); }, [sound, d]);
    useEffect(() => () => { sound.destroy(); clock.destroy(); }, [clock, sound]);

    // ── The reel's last frame ─────────────────────────────────────
    const videoRef = useRef<HTMLVideoElement>(null);
    const [, setFrame] = useState(0);
    const video = useCallback(() => {
        const v = videoRef.current;
        return v && v.readyState >= 2 && v.videoWidth > 0 ? v : null;
    }, []);
    useEffect(() => {
        const v = videoRef.current;
        if (!v) return;
        const toEnd = () => { const len = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : reel?.clipDuration ?? 0; v.currentTime = Math.max(0, len - 0.05); };
        // Each new frame redraws the stage and the thumbnails.
        const shown = () => setFrame((n) => n + 1);
        v.addEventListener('loadedmetadata', toEnd);
        v.addEventListener('seeked', shown);
        v.addEventListener('loadeddata', shown);
        return () => { v.removeEventListener('loadedmetadata', toEnd); v.removeEventListener('seeked', shown); v.removeEventListener('loadeddata', shown); };
    }, [reel?.clipDuration]);

    // ── Style kits' pieces, measured for the layers they make ─────
    const [aspects, setAspects] = useState<Record<string, number>>({});
    useEffect(() => {
        let off = false;
        const urls = [...new Set(kits.flatMap((k) => Object.values(k.pieces)))];
        void Promise.all(urls.map(async (u) => [u, await measure(u)] as const)).then((list) => { if (!off) setAspects(Object.fromEntries(list)); });
        return () => { off = true; };
    }, [kits]);

    const profile = useMemo(() => renderProfileOf(state, { handle, avatarUrl: brand.avatarUrl }, kits), [state, handle, brand.avatarUrl, kits]);
    const at = useCallback(() => startAt(clock.t, d), [clock, d]);

    // ── Edits ─────────────────────────────────────────────────────
    const deleteSelected = useCallback(() => {
        if (group.length > 1) {
            editDesign((x) => group.reduce((acc, id) => remove(id as Selection)(acc), x));
            setSelected(null);
            return;
        }
        if (!selected || selected === 'bg') return;
        editDesign(remove(selected));
        setSelected(null);
    }, [selected, group, editDesign, setSelected]);

    /** The group dragged on the stage together, in one edit. */
    const moveGroup = useCallback((m: { places: Partial<Record<CardElement, CardPlace>>; extras: Record<string, { x: number; y: number }> }) => {
        editDesign((x) => ({ ...x, places: { ...x.places, ...m.places }, extras: x.extras.map((e) => (m.extras[e.id] ? { ...e, ...m.extras[e.id] } : e)) }));
    }, [editDesign]);

    const duplicateSelected = useCallback(() => {
        const r = duplicate(d, selected);
        if (!r) return;
        editDesign(() => r.design);
        setSelected(r.selected);
    }, [d, selected, editDesign, setSelected]);

    const onTiming = useCallback((id: Selection, t: number) => {
        if (isPart(id) || isExtra(id)) editDesign(setAnim(id, { at: t }));
        else if (isSound(id)) editDesign((x) => ({ ...x, sounds: x.sounds.map((s) => (`sound:${s.id}` === id ? { ...s, at: t } : s)) }));
    }, [editDesign]);

    const ask = useCardAsk({ state, handle, kits, aspects, onApply: (next) => set(next), onUndo: (fn) => set(fn) });
    const { send: sendAsk, pending: askPending } = ask;
    const askDisabled = online ? null : 'Ask waits until you’re back online';
    // Ask is always open on the right: the top bar's Ask bar sends into the same thread.
    const openAsk = useCallback((text: string) => {
        if (text.trim() && !askPending) void sendAsk(text);
    }, [sendAsk, askPending]);
    const describe = useCallback((text: string) => openAsk(`Draw a background for the card: ${text}`), [openAsk]);

    // ── Keyboard ──────────────────────────────────────────────────
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const mod = e.metaKey || e.ctrlKey;
            if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); return; }
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
            if (document.querySelector('[role="dialog"]')) return;
            if (e.code === 'Space') { e.preventDefault(); clock.toggle(); }
            else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
            else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
            else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
            else if ((e.key === 'Backspace' || e.key === 'Delete') && (selected || group.length > 1)) { e.preventDefault(); deleteSelected(); }
            else if (e.key === 'Escape') setSelected(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [clock, undo, redo, save, selected, group, deleteSelected, duplicateSelected, setSelected]);

    // ── Layout ────────────────────────────────────────────────────
    const select = setSelected;
    let left;
    if (tool === 'layout') {
        left = (
            <LayoutPanel
                tab={layoutTab} onTab={setLayoutTab} state={state} profile={profile} kits={kits} video={video} hasClip={hasClip}
                onEdit={edit} onBegin={begin} onEnd={end} onDescribe={describe} onStyleTool={() => openTool('style')}
            />
        );
    } else if (tool === 'animate') {
        left = <AnimatePanel state={state} parts={parts} names={names} selected={selected} onSelect={select} onEdit={edit} />;
    } else if (tool === 'music') {
        left = <SoundPanel tab={soundTab} onTab={setSoundTab} state={state} clock={clock} viewerId={viewerId} demo={demo} onEdit={edit} onSelect={select} />;
    } else if (tool === 'text') {
        left = <TextPanel state={state} at={at} selected={selected} onEdit={edit} onSelect={select} />;
    } else if (tool === 'media') {
        left = <MediaPanel state={state} at={at} selected={selected} viewerId={viewerId} demo={demo} onEdit={edit} onSelect={select} />;
    } else if (tool === 'style') {
        left = <StylePanel state={state} profile={profile} kits={kits} brandKitId={brand.kitId} aspects={aspects} at={at} onEdit={edit} onSelect={select} />;
    } else {
        left = <SafePanel safeArea={safeArea} onSafeArea={setSafeArea} />;
    }

    const groupName = (id: string) => (isPart(id as Selection) ? names[id as CardElement] : (() => { const x = d.extras.find((e) => `extra:${e.id}` === id); return x?.kind === 'text' ? `“${x.text ?? ''}”` : x?.label || 'Picture'; })());
    // The right column is Ask; what's selected gets its top half.
    const inspecting = !!selected || group.length > 1;
    const right = group.length > 1 ? (
        <div className={editor.panel}>
            <div className={editor.panelHead}>
                <span className="overline">Selected · {group.length} layers</span>
                <h2 className={`h-3 ${editor.panelTitle}`}>{group.length} layers</h2>
                <span className="body-s">Drag any of them on the card to move them together. Shift-click one to add it or take it out.</span>
            </div>
            <div className={editor.groupList}>
                {group.map((id) => <div key={id} className={editor.groupItem}><Icon name={isPart(id as Selection) ? 'user' : 'type'} /><span className="grow">{groupName(id)}</span></div>)}
            </div>
            <div className="row gap-8">
                <button type="button" className="btn btn-secondary btn-s" onClick={deleteSelected}><Icon name="trash" />Delete them</button>
                <button type="button" className="btn btn-ghost btn-s" onClick={() => setSelected(null)}>Clear</button>
            </div>
        </div>
    ) : (
        <CardInspector
            state={state} selected={selected} names={names} kits={kits} hasClip={hasClip} focusText={focusText}
            onEdit={edit} onBegin={begin} onEnd={end} onSelect={select}
            onDuplicate={duplicateSelected} onDelete={deleteSelected} onDescribe={describe} onStyleTool={() => openTool('style')}
        />
    );

    const extra = isExtra(selected) ? d.extras.find((x) => `extra:${x.id}` === selected) : undefined;
    const tools: LayerTools | null = isPart(selected) || extra ? {
        text: extra?.kind === 'text' || selected === 'cta' || selected === 'line' ? () => { setFocusText((n) => n + 1); setPhoneTab('layer'); } : undefined,
        style: () => openTool('style'),
        duplicate: extra ? duplicateSelected : undefined,
        remove: deleteSelected,
    } : null;
    const lanes = lanesOf(d, parts, names, backgroundLabel(state, kits, hasClip));
    const inspectLabel = group.length > 1 ? `${group.length} layers` : selected === 'bg' ? 'Background' : selected === 'music' ? 'Music' : isSound(selected) ? 'Sound' : selected ? groupName(selected) : '';
    /** Something picked from the Layer tab's list: selected, and the playhead moved to where it shows. */
    const pickLayer = (id: string) => {
        const b = lanes.flatMap((l) => l.bars).find((x) => x.id === id);
        if (!b) return;
        select(b.id);
        if (clock.t < b.from) clock.seek(Math.min(d.duration, b.from + 0.5));
    };
    const back = reel ? { href: `/reels/${reel.id}/edit`, label: 'Back to the reel' } : { href: '/brand', label: 'Back to Brand kit' };
    const crumbs = reel ? [{ label: reel.title || 'Your reel', href: back.href }, { label: 'End card' }] : [{ label: 'Brand kit', href: '/brand' }, { label: 'End card' }];

    return (
        <div className={editor.shell}>
            {/* The reel's clip, unseen: its last frame is drawn behind the card. */}
            {reel?.clipUrl ? <video ref={videoRef} src={reel.clipUrl} crossOrigin="anonymous" preload="auto" muted playsInline className={editor.hiddenVideo} /> : null}
            <CardTopBar
                back={back} crumbs={crumbs} save={saveState} dirty={dirty && !demo}
                onAsk={openAsk} askDisabled={askDisabled}
                scope={scope} onScope={setScope} fromReel={!!reel}
                onPreview={() => { setPreviewOpen(true); clock.seek(0); clock.play(); }}
                onSave={() => void save()}
            />
            <div ref={bodyRef} className={editor.body} style={bodyStyle} data-tab={phoneTab}>
                <div className={editor.toolsPane}>
                    <CardRail tool={tool} onTool={setTool} />
                    <aside className={editor.left}>{left}</aside>
                </div>
                <CardStage
                    clock={clock} profile={profile} design={d} video={video} safeArea={safeArea} onSafeArea={setSafeArea}
                    selected={selected} onSelect={select} group={group} onGroup={selectGroup} onBegin={begin} onEnd={end}
                    onPlace={(el, place) => editDesign((x) => ({ ...x, places: { ...x.places, [el]: place } }))}
                    onMoveExtra={(id, p) => editDesign(setExtra(id, p))}
                    onMoveGroup={moveGroup}
                    tools={tools}
                    banner={saveError && dirty && !saving ? (
                        <div className={`${editor.stageBanner} ${editor.bannerWarn}`} role="alert">
                            <Icon name="alert" />
                            <div className="grow"><b>{saveError}</b><span>Your changes are still here. Save again when it’s fixed.</span></div>
                            <button type="button" className="btn btn-secondary btn-s" onClick={() => void save()}>Try again</button>
                        </div>
                    ) : null}
                />
                <aside className={editor.right}>
                    <RightSplit
                        top={inspecting && !compact ? right : null}
                        topLabel={inspectLabel}
                        bottom={<CardAskPanel ask={ask} disabled={askDisabled} />}
                    />
                </aside>
                <CardTimeline
                    clock={clock} lanes={lanes} duration={d.duration} selected={selected} group={group} onSelect={select}
                    onTiming={onTiming} onBegin={begin} onEnd={end}
                    onDuplicate={duplicateSelected} onDelete={deleteSelected}
                    canDuplicate={isExtra(selected) || isSound(selected)} canDelete={(!!selected && selected !== 'bg') || group.length > 1}
                    onUndo={undo} onRedo={redo} canUndo={history.canUndo} canRedo={history.canRedo}
                />
                <Splitter edge="left" sizes={sizes} body={bodyRef} storageKey={SIZES_KEY} />
                <Splitter edge="right" sizes={sizes} body={bodyRef} storageKey={SIZES_KEY} />
                <Splitter edge="timeline" sizes={sizes} body={bodyRef} storageKey={SIZES_KEY} />
                {/* A phone's strip, tabs and Layer tab; hidden on a desktop (editor.module.css). */}
                <CardStrip clock={clock} duration={d.duration} lanes={lanes} onUndo={undo} onRedo={redo} canUndo={history.canUndo} canRedo={history.canRedo} />
                <PhoneTabs tab={phoneTab} onTab={setPhoneTab} marked={inspecting} />
                {compact ? (
                    <aside className={editor.layerPane} aria-label="Layer">
                        {inspecting ? (
                            <>
                                <PhoneLayerBack label={inspectLabel} onBack={() => setSelected(null)} />
                                {right}
                            </>
                        ) : (
                            <PhoneLayerList
                                layers={lanes.flatMap((l) => l.bars.map((b) => ({
                                    id: b.id as string, icon: b.tone === 'audio' ? 'music' as const : b.tone === 'bg' ? 'image' as const : l.label === 'Text' ? 'type' as const : 'user' as const,
                                    name: l.label, detail: b.label,
                                })))}
                                empty="Nothing on the card yet."
                                onPick={pickLayer}
                            />
                        )}
                    </aside>
                ) : null}
            </div>
            <CardPreview open={previewOpen} onClose={() => { setPreviewOpen(false); clock.pause(); }} clock={clock} profile={profile} design={d} video={video} />
        </div>
    );
}

/** The phone's strip, reading the card's clock itself so only it re-renders while the card plays. */
function CardStrip({ clock, duration, lanes, onUndo, onRedo, canUndo, canRedo }: {
    clock: CardClock; duration: number; lanes: Lane[];
    onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
}) {
    const t = useClockTime(clock);
    const playing = useClockPlaying(clock);
    const stops = cardStops(lanes, duration);
    return (
        <PhoneStrip
            t={t} total={duration} playing={playing} onToggle={() => clock.toggle()}
            onPrev={() => clock.seek([...stops].reverse().find((s) => s < clock.t - 0.1) ?? 0)}
            onNext={() => { const s = stops.find((v) => v > clock.t + 0.05); if (s != null) clock.seek(s); }}
            onUndo={onUndo} onRedo={onRedo} canUndo={canUndo} canRedo={canRedo}
        />
    );
}
