'use client';

// src/components/editor/Timeline.tsx
//
// The timeline (Figma 231:360): split, duplicate, delete, undo and redo; the
// transport (previous street, play, next street, the time); zoom. Under it a
// ruler, the street markers from the read's reveals, a filmstrip drawn from
// the clip, the end card, and one track per layer — texts packed onto as few
// rows as they fit, the plates, runout and stamp on their own, the clip's own
// sound, and the Sound lane's audio layers (the auto sounds dashed, dimmed
// when the Sounds level leaves them out) — with drag to move, the ends to trim,
// and the playhead to scrub. A sound trimmed at its start starts later in its
// file too, and can't be stretched past its file's end. Times snap to a tenth
// of a second.
//
// The playhead moves by itself every frame without re-rendering the timeline:
// it subscribes to the player and sets its own position.
//
// On a phone (phone.tsx) the timeline is a tab of its own and the transport
// and undo move to the strip under the reel. Rows and handles grow for a
// finger, the labels shrink, and it opens zoomed in. Touch is told apart from
// a mouse: a finger on the tracks scrolls them (a tap seeks and clears the
// selection), a tap on a bar selects it, and only the selected bar drags or
// trims — so the timeline can still be scrolled through its bars. The ruler
// stays on top and scrubs.

import { drawReplay, timelineOf, type ReplayDoc } from '@/lib/reel/replay';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { actionLabel, clockTenths, seats } from '@/lib/reel/hand';
import { presentSounds } from '@/lib/reel/autosound';
import type { ReadResult, ReelDoc, ReelLayer } from '@/lib/reel/types';
import { drawCover, drawPlaceholder, grabStills, type Still } from './frames';
import { usePlaying, useTime, type Player } from './player';
import { useCompact } from './phone';
import styles from './editor.module.css';

const LABEL_W = 108;
const END_PAD = 40;
const ROW = { ruler: 22, streets: 20, clip: 44, track: 26 };
/** On a phone: narrower labels, rows a finger can hit, and zoomed in to start. */
const PHONE = { label: 72, track: 36, zoom: 2.5 };
/** A finger that moves less than this between down and up tapped. */
const TAP_PX = 10;
const snap = (v: number) => Math.round(v * 10) / 10;
const NO_LAYERS: ReelLayer[] = [];

/** Layers packed onto rows, first-fit by start time, so ones that don't overlap share a row. */
function pack(layers: ReelLayer[]): ReelLayer[][] {
    const rows: { end: number; items: ReelLayer[] }[] = [];
    for (const l of [...layers].sort((a, b) => a.from - b.from)) {
        const row = rows.find((r) => r.end <= l.from + 0.001);
        if (row) { row.items.push(l); row.end = l.until; } else rows.push({ end: l.until, items: [l] });
    }
    return rows.map((r) => r.items);
}

/** Where Back and On in the transport stop: the start, each street the read found, the end card. */
export function streetStops(read: ReadResult | null, endCard: boolean, clip: number, replay?: ReplayDoc): { t: number; label: string }[] {
    const out: { t: number; label: string }[] = [];
    if (replay) {
        // A table replay's streets start where its own timeline says.
        for (const st of timelineOf(replay).streets) out.push({ t: Math.round(st.t * 10) / 10, label: st.street === 'preflop' ? 'Preflop' : st.street });
    } else if (read) {
        if (read.startStreet === 'preflop') out.push({ t: 0, label: 'Preflop' });
        for (const st of ['flop', 'turn', 'river'] as const) { const r = read.reveals[st]; if (r) out.push({ t: r.t, label: st }); }
    }
    if (endCard) out.push({ t: clip, label: 'End card' });
    return out;
}

/** Back from `t` to the stop before it, and on to the next; null when there's none after. */
export function stopBefore(stops: number[], t: number): number { return [...stops].reverse().find((s) => s < t - 0.15) ?? 0; }
export function stopAfter(stops: number[], t: number): number | null { const s = stops.find((v) => v > t + 0.05); return s != null ? s + 0.01 : null; }

/** A finger's tap, not a drag: `onTap` once it lifts where it went down; a scroll (pointercancel) forgets it. */
export function onTouchTap(e: React.PointerEvent<HTMLElement>, onTap: (ev: PointerEvent) => void) {
    const el = e.currentTarget, x0 = e.clientX, y0 = e.clientY;
    const done = () => { el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', done); };
    const up = (ev: PointerEvent) => { done(); if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < TAP_PX) onTap(ev); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', done);
}

const BAR_LABEL: Record<ReelLayer['kind'], string> = { text: 'Text', players: 'Players · plates', runout: 'Runout · board', stamp: 'Stamp', action: 'Action', image: 'Picture', audio: 'Sound' };

export function Timeline({ player, doc, read, clip, total, clipUrl, mode, selected, group = [], soundLevel = 1, onSelect, onTiming, onSoundTrim, onClipSound, onBegin, onEnd, onSplit, onDuplicate, onDelete, onUndo, onRedo, canUndo, canRedo }: {
    player: Player;
    doc: ReelDoc;
    read: ReadResult | null;
    clip: number;
    total: number;
    clipUrl: string | null;
    mode: 'reading' | 'failed' | 'edit';
    selected: string | null;
    /** Several layers selected on the stage: their bars light up too. */
    group?: string[];
    /** The reel's Sounds level: the auto sounds it leaves out are dimmed. */
    soundLevel?: number;
    onSelect: (id: string | null) => void;
    onTiming: (id: string, from: number, until: number) => void;
    /** A sound trimmed at its start: where it starts on the reel and in its file. */
    onSoundTrim?: (id: string, from: number, offset: number) => void;
    /** The clip's sound bar, clicked: its settings (the Audio tool). */
    onClipSound?: () => void;
    onBegin: () => void;
    onEnd: () => void;
    onSplit: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    onUndo: () => void;
    onRedo: () => void;
    canUndo: boolean;
    canRedo: boolean;
}) {
    const scroll = useRef<HTMLDivElement>(null);
    const playhead = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(1000);
    const compact = useCompact();
    const labelW = compact ? PHONE.label : LABEL_W;
    const trackH = compact ? PHONE.track : ROW.track;
    /** Null until the creator zooms: then the phone's or the desktop's starting zoom. */
    const [zoomSet, setZoom] = useState<number | null>(null);
    const zoom = zoomSet ?? (compact ? PHONE.zoom : 1);
    const editable = mode === 'edit';

    useEffect(() => {
        const el = scroll.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setWidth(el.clientWidth));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const pps = Math.max(8, ((width - labelW - END_PAD) / Math.max(1, total)) * zoom);
    const x = useCallback((t: number) => labelW + t * pps, [pps, labelW]);

    // The playhead follows the player, and the view follows the playhead while it plays.
    useEffect(() => {
        const place = () => {
            const el = playhead.current, sc = scroll.current;
            if (!el || !sc) return;
            const px = x(player.t);
            el.style.transform = `translateX(${px}px)`;
            if (player.playing && (px > sc.scrollLeft + sc.clientWidth - 40 || px < sc.scrollLeft + labelW)) sc.scrollLeft = px - labelW - 20;
        };
        place();
        return player.subscribe(place);
    }, [player, x, labelW]);

    const live = editable ? doc.layers : NO_LAYERS;
    const textRows = useMemo(() => pack(live.filter((l) => l.kind === 'text')), [live]);
    const overlayRows = useMemo(() => (['players', 'runout', 'stamp', 'action', 'image'] as const).flatMap((k) => pack(live.filter((l) => l.kind === k))), [live]);
    const soundRows = useMemo(() => pack(live.filter((l) => l.kind === 'audio')), [live]);
    const heard = useMemo(() => new Set(presentSounds(live, soundLevel).filter((l) => l.kind === 'audio').map((l) => l.id)), [live, soundLevel]);
    const names = useMemo(() => (read ? seats(read, doc.players).map((s) => s.label) : []), [read, doc.players]);
    const barText = (l: ReelLayer) => (l.kind === 'action' ? actionLabel(l, names) : l.kind === 'text' || l.kind === 'stamp' ? l.text || BAR_LABEL[l.kind]
        : l.kind === 'audio' ? `${l.sound?.auto ? 'Auto · ' : ''}${l.sound?.name ?? BAR_LABEL.audio}` : l.kind === 'runout' && l.variant === 'strip' ? 'Strip · board and hands' : BAR_LABEL[l.kind]);

    const markers = useMemo(() => streetStops(read, doc.endCard, clip, doc.replay), [read, doc.endCard, clip, doc.replay]);

    const stops = useMemo(() => [...new Set([0, ...markers.map((m) => m.t)])].sort((a, b) => a - b), [markers]);
    const prevStop = () => player.seek(stopBefore(stops, player.t));
    const nextStop = () => { const s = stopAfter(stops, player.t); if (s != null) player.seek(s); };

    // Scrub: press anywhere that isn't a bar and drag.
    const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
        if ((e.target as HTMLElement).closest('[data-bar]') || e.button !== 0) return;
        const sc = scroll.current!;
        const seekAt = (clientX: number) => {
            const r = sc.getBoundingClientRect();
            player.seek(snap((clientX - r.left + sc.scrollLeft - labelW) / pps));
        };
        if (e.clientX - sc.getBoundingClientRect().left < labelW) return;
        // A finger on the tracks scrolls them; only a tap there seeks (and clears the selection, as a click does).
        if (e.pointerType === 'touch' && !(e.target as HTMLElement).closest('[data-ruler]')) {
            onTouchTap(e, (ev) => { seekAt(ev.clientX); onSelect(null); });
            return;
        }
        seekAt(e.clientX);
        // Scrubbing on the ruler keeps the selection; a click on an empty track clears it.
        if (!(e.target as HTMLElement).closest('[data-ruler]')) onSelect(null);
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => seekAt(ev.clientX);
        const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
    };

    // Move or trim a bar.
    const drag = (e: React.PointerEvent<HTMLElement>, l: ReelLayer, edge: 'move' | 'start' | 'end') => {
        e.stopPropagation();
        // A finger on a bar that isn't selected may be scrolling: it selects on a tap, and drags once selected.
        if (e.pointerType === 'touch' && selected !== l.id) { onTouchTap(e, () => onSelect(l.id)); return; }
        onSelect(l.id);
        if (!editable) return;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const x0 = e.clientX, from0 = l.from, until0 = l.until, len = until0 - from0;
        // A sound may run on into the end card when it already does (the outro whoosh), and no further than its file.
        const s = l.kind === 'audio' ? l.sound : undefined;
        const limit = s ? Math.max(clip, until0) : clip;
        const minLen = s ? 0.1 : 0.3;
        let began = false;
        const move = (ev: PointerEvent) => {
            const dt = (ev.clientX - x0) / pps;
            if (!began) { if (Math.abs(ev.clientX - x0) < 3) return; began = true; onBegin(); }
            if (edge === 'move') { const from = snap(Math.max(0, Math.min(limit - len, from0 + dt))); onTiming(l.id, from, snap(from + len)); }
            else if (edge === 'start' && s && onSoundTrim) {
                // Trimming a sound's start starts it later in its file; dragged back, no earlier than the file's start.
                const from = snap(Math.max(0, from0 - s.offset, Math.min(until0 - minLen, from0 + dt)));
                onSoundTrim(l.id, from, Math.max(0, Math.round((s.offset + from - from0) * 100) / 100));
            }
            else if (edge === 'start') onTiming(l.id, snap(Math.max(0, Math.min(until0 - minLen, from0 + dt))), until0);
            else onTiming(l.id, from0, snap(Math.min(s ? Math.min(limit, from0 + s.length - s.offset) : limit, Math.max(from0 + minLen, until0 + dt))));
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (began) onEnd();
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    const step = [0.5, 1, 2, 5, 10, 15, 30].find((s) => s * pps >= 56) ?? 60;
    const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
    const contentW = x(total) + END_PAD;

    const bar = (l: ReelLayer) => {
        const tone = l.kind === 'text' ? styles.barText : l.kind === 'audio' ? `${styles.barSound} ${l.sound?.auto ? styles.barAuto : ''}` : styles.barOverlay;
        const off = l.kind === 'audio' && !heard.has(l.id);
        return (
            <div
                key={l.id} data-bar className={`${styles.bar} ${tone}`} aria-pressed={selected === l.id || group.includes(l.id)} role="button" tabIndex={0}
                data-off={off || undefined}
                style={{ left: x(l.from), width: Math.max(10, (l.until - l.from) * pps) }}
                onPointerDown={(e) => drag(e, l, 'move')}
                onKeyDown={(e) => { if (e.key === 'Enter') onSelect(l.id); }}
                title={`${barText(l)} · ${clockTenths(l.from)}–${clockTenths(l.until)}${off ? ' · off at this Sounds level' : ''}`}
            >
                <span className={styles.handle} data-edge="start" onPointerDown={(e) => drag(e, l, 'start')} />
                <span className={styles.barLabel}>{barText(l)}</span>
                <span className={styles.handle} data-edge="end" onPointerDown={(e) => drag(e, l, 'end')} />
            </div>
        );
    };

    return (
        <section className={styles.timeline} aria-label="Timeline">
            <div className={styles.tlBar}>
                <div className={`row gap-4 ${styles.tlEdit}`}>
                    <button type="button" className="icon-btn" aria-label="Split at the playhead" title="Split at the playhead" onClick={onSplit} disabled={!editable || !selected}><Icon name="scissors" /></button>
                    <button type="button" className="icon-btn" aria-label="Duplicate" title="Duplicate" onClick={onDuplicate} disabled={!editable || !selected}><Icon name="copy" /></button>
                    <button type="button" className="icon-btn" aria-label="Delete" title="Delete" onClick={onDelete} disabled={!editable || !selected}><Icon name="trash" /></button>
                    <span className={`${styles.tlSep} ${styles.tlHistory}`} />
                    <button type="button" className={`icon-btn ${styles.tlHistory}`} aria-label="Undo" title="Undo (⌘Z)" onClick={onUndo} disabled={!canUndo}><Icon name="undo" /></button>
                    <button type="button" className={`icon-btn ${styles.tlHistory}`} aria-label="Redo" title="Redo (⇧⌘Z)" onClick={onRedo} disabled={!canRedo}><Icon name="redo" /></button>
                </div>
                <Transport player={player} total={total} onPrev={prevStop} onNext={nextStop} />
                <div className={`row gap-6 ${styles.tlZoom}`}>
                    <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => setZoom(Math.max(1, zoom / 1.5))}><Icon name="zoom-out" /></button>
                    <input type="range" min={1} max={8} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className={styles.zoom} aria-label="Zoom" />
                    <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => setZoom(Math.min(8, zoom * 1.5))}><Icon name="zoom-in" /></button>
                </div>
            </div>
            <div ref={scroll} className={styles.tlScroll} onPointerDown={scrub}>
                <div className={styles.tlContent} style={{ width: contentW }}>
                    <div className={styles.tlRow} style={{ height: ROW.ruler }} data-ruler>
                        <span className={styles.tlLabel} />
                        {ticks.map((t) => <span key={t} className={`num ${styles.tick}`} style={{ left: x(t) }}>{clockTenths(t).replace(/\.\d$/, '')}</span>)}
                    </div>
                    <div className={styles.tlRow} style={{ height: ROW.streets }} data-ruler>
                        <span className={styles.tlLabel}>Streets</span>
                        {markers.map((m) => <span key={`${m.label}-${m.t}`} className={`num ${styles.marker}`} data-end={m.label === 'End card' || undefined} style={{ left: x(m.t) }}>{m.label.toUpperCase()}</span>)}
                    </div>
                    <div className={styles.tlRow} style={{ height: ROW.clip + 6 }}>
                        <span className={styles.tlLabel}>{doc.replay ? 'Table' : 'Clip'}</span>
                        <Filmstrip src={clipUrl} replay={doc.replay} clip={clip} pps={pps} left={x(0)} />
                        {doc.endCard ? (
                            <button type="button" data-bar className={styles.endBlock} style={{ left: x(clip) + 2, width: Math.max(20, (total - clip) * pps - 2) }} onClick={() => player.seek(clip + 0.5)}>
                                <Icon name="user" />End card
                            </button>
                        ) : null}
                    </div>
                    {(textRows.length ? textRows : [[]]).map((row, i) => (
                        <div key={`t${i}`} className={styles.tlRow} style={{ height: trackH + 4 }}>
                            <span className={styles.tlLabel}>{i === 0 ? 'Text' : ''}</span>
                            {row.map(bar)}
                            {!editable && i === 0 ? <span className={styles.tlHint} style={{ left: x(0) + 8 }}>Text, overlays and sound fill in when the {mode === 'failed' ? 'hand is in' : 'read is done'}</span> : null}
                        </div>
                    ))}
                    {(overlayRows.length ? overlayRows : [[]]).map((row, i) => (
                        <div key={`o${i}`} className={styles.tlRow} style={{ height: trackH + 4 }}>
                            <span className={styles.tlLabel}>{i === 0 ? 'Overlay' : ''}</span>
                            {row.map(bar)}
                        </div>
                    ))}
                    <div className={styles.tlRow} style={{ height: trackH + 4 }}>
                        <span className={styles.tlLabel}>Audio</span>
                        {editable && clipUrl ? (
                            <div
                                data-bar className={`${styles.bar} ${styles.barAudio}`} style={{ left: x(0), width: clip * pps }}
                                role={onClipSound ? 'button' : undefined} tabIndex={onClipSound ? 0 : undefined} title="Clip sound · set it under Audio"
                                onClick={onClipSound} onKeyDown={(e) => { if (e.key === 'Enter') onClipSound?.(); }}
                            >
                                <span className={styles.barLabel}>Clip sound · {doc.loudness?.length === 0 ? 'none' : (doc.clipVolume ?? 1) === 0 ? 'muted' : (doc.clipVolume ?? 1) === 1 ? 'as filmed' : `${Math.round((doc.clipVolume ?? 1) * 100)}%`}</span>
                            </div>
                        ) : null}
                    </div>
                    {(soundRows.length ? soundRows : [[]]).map((row, i) => (
                        <div key={`s${i}`} className={styles.tlRow} style={{ height: trackH + 4 }}>
                            <span className={styles.tlLabel}>{i === 0 ? 'Sound' : ''}</span>
                            {row.map(bar)}
                        </div>
                    ))}
                    <div ref={playhead} className={styles.playhead} aria-hidden><i /></div>
                </div>
            </div>
        </section>
    );
}

function Transport({ player, total, onPrev, onNext }: { player: Player; total: number; onPrev: () => void; onNext: () => void }) {
    const t = useTime(player);
    const playing = usePlaying(player);
    return (
        <div className={`row gap-8 ${styles.tlTransport}`}>
            <button type="button" className="icon-btn" aria-label="Previous street" title="Previous street" onClick={onPrev}><Icon name="skip-back" /></button>
            <button type="button" className={`icon-btn filled round ${styles.playBtn}`} aria-label={playing ? 'Pause' : 'Play'} onClick={() => player.toggle()}><Icon name={playing ? 'pause' : 'play'} /></button>
            <button type="button" className="icon-btn" aria-label="Next street" title="Next street" onClick={onNext}><Icon name="skip-forward" /></button>
            <span className={`num ${styles.timeRead}`}><b>{clockTenths(t)}</b> / {clockTenths(total)}</span>
        </div>
    );
}

/** The clip as a strip of stills, one every tile's width at this zoom. */
function Filmstrip({ src, replay, clip, pps, left }: { src: string | null; replay?: ReplayDoc; clip: number; pps: number; left: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [stills, setStills] = useState<Still[]>([]);
    const width = Math.max(1, Math.round(clip * pps));

    // A replay has no clip: its stills are the table itself, drawn small (in the browser only).
    const drawn = useMemo<Still[] | null>(() => {
        if (!replay || typeof document === 'undefined') return null;
        const n = Math.max(12, Math.min(48, Math.ceil(clip)));
        const got: Still[] = [];
        for (let i = 0; i < n; i++) {
            const t = ((i + 0.5) / n) * clip;
            const cv = document.createElement('canvas');
            cv.width = 72; cv.height = 128;
            const ctx = cv.getContext('2d');
            if (!ctx) continue;
            ctx.setTransform(72 / 1080, 0, 0, 128 / 1920, 0, 0);
            drawReplay(ctx, replay, t, { sans: 'system-ui, sans-serif', mono: 'ui-monospace, monospace' });
            got.push({ t, canvas: cv });
        }
        return got;
    }, [replay, clip]);

    useEffect(() => {
        if (!src || replay) return;
        let cancelled = false;
        const n = Math.max(12, Math.min(48, Math.ceil(clip)));
        const times = Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * clip);
        const got: Still[] = [];
        grabStills(src, times, 64, 88, (s) => { got.push(s); setStills([...got]); }, () => cancelled).catch(() => { /* the strip stays a gradient */ });
        return () => { cancelled = true; };
    }, [src, clip, replay]);

    useEffect(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const h = ROW.clip;
        c.width = Math.min(30000, Math.round(width * dpr));
        c.height = Math.round(h * dpr);
        ctx.setTransform(c.width / width, 0, 0, dpr, 0, 0);
        const tile = 32;
        for (let i = 0; i * tile < width; i++) {
            const t = ((i + 0.5) * tile) / pps;
            const pool = drawn ?? stills;
            const near = pool.length ? pool.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)) : null;
            if (near) drawCover(ctx, near.canvas, near.canvas.width, near.canvas.height, i * tile, 0, tile, h);
            else drawPlaceholder(ctx, i * tile, 0, tile, h, (i % 3) / 3);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
            ctx.fillRect(i * tile + tile - 1, 0, 1, h);
        }
    }, [stills, drawn, width, pps]);

    return <canvas ref={canvas} className={styles.filmstrip} style={{ left, width, height: ROW.clip }} aria-hidden />;
}
