'use client';

// src/components/endcard/CardTimeline.tsx
//
// The end card's timeline (Figma 272:5058, Timeline): delete, duplicate, undo
// and redo; the transport (back to the previous start, play, on to the next,
// the time); zoom. Under it a ruler over the card's length and a lane per
// layer — the background, the avatar, the handle, the button, the line, each
// added text or picture, the music, and the sounds (several bars on one lane).
// A part's bar runs from when it starts coming in to the end of the card:
// drag it to start it sooner or later. Sound bars move the same way. Click a
// bar to select it; press anywhere else to scrub. Times snap to 0.05 s.
//
// The playhead moves by itself every frame without re-rendering the timeline:
// it subscribes to the clock and sets its own position.
//
// On a phone it's a tab of its own, as the reel editor's is (components/
// editor/Timeline.tsx): the transport and undo move to the strip under the
// card, lanes and labels fit a finger, a finger on the lanes scrolls them, a
// tap on a bar selects it and only the selected bar drags.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { clockTenths } from '@/lib/reel/hand';
import type { CardElement, EndCardDesign } from '@/lib/reel/end-card';
import { useClockPlaying, useClockTime, type CardClock } from './clock';
import { extraLabel, musicLabel, soundLength, withAnim, type Selection } from './model';
import { useCompact } from '@/components/editor/phone';
import { onTouchTap } from '@/components/editor/Timeline';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

const LABEL_W = 112;
const END_PAD = 28;
const ROW = { ruler: 22, lane: 26 };
/** On a phone: narrower labels, lanes a finger can hit, and zoomed in a little to start. */
const PHONE = { label: 72, lane: 40, zoom: 1.5 };
const snap = (v: number) => Math.round(v * 20) / 20;

/** Where Back and On in the transport stop: the card's start, each bar's start, its end. */
export function cardStops(lanes: Lane[], duration: number): number[] {
    return [...new Set([0, ...lanes.flatMap((l) => l.bars.map((b) => snap(b.from))), duration])].sort((a, b) => a - b);
}

export interface Lane {
    key: string;
    label: string;
    bars: { id: Selection; from: number; until: number; label: string; tone: 'part' | 'bg' | 'audio'; movable: boolean }[];
}

/** The lanes, top to bottom: background, the card's parts, what's added, the music, the sounds. */
export function lanesOf(design: EndCardDesign, parts: CardElement[], names: Record<CardElement, string>, bgLabel: string): Lane[] {
    const d = design;
    const lane = (key: string, label: string, bars: Lane['bars']): Lane => ({ key, label, bars });
    return [
        lane('bg', 'Background', [{ id: 'bg', from: 0, until: d.duration, label: bgLabel, tone: 'bg', movable: false }]),
        ...parts.map((el) => lane(el, el === 'cta' ? 'Button' : el.charAt(0).toUpperCase() + el.slice(1), [
            { id: el, from: d.anims[el].at, until: d.duration, label: withAnim(names[el], d.anims[el]), tone: 'part', movable: true },
        ])),
        ...d.extras.map((x) => lane(`x:${x.id}`, x.kind === 'text' ? 'Text' : x.kitPiece ? 'Sticker' : 'Picture', [
            { id: `extra:${x.id}`, from: x.anim.at, until: d.duration, label: withAnim(extraLabel(x), x.anim), tone: 'part', movable: true },
        ])),
        lane('music', 'Music', d.music ? [{ id: 'music', from: 0, until: d.duration, label: musicLabel(d), tone: 'audio', movable: false }] : []),
        lane('sounds', 'Sounds', d.sounds.map((s) => ({ id: `sound:${s.id}` as Selection, from: s.at, until: Math.min(d.duration, s.at + Math.max(0.3, soundLength(s))), label: s.name, tone: 'audio' as const, movable: true }))),
    ];
}

export function CardTimeline({ clock, lanes, duration, selected, group = [], onSelect, onTiming, onBegin, onEnd, onDuplicate, onDelete, canDuplicate, canDelete, onUndo, onRedo, canUndo, canRedo }: {
    clock: CardClock;
    lanes: Lane[];
    duration: number;
    selected: Selection;
    /** Several layers selected on the stage: their bars light up too. */
    group?: string[];
    onSelect: (s: Selection) => void;
    /** A bar dragged: when it starts now. */
    onTiming: (id: Selection, at: number) => void;
    onBegin: () => void;
    onEnd: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    canDuplicate: boolean;
    canDelete: boolean;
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
    /** Null until the creator zooms: then the phone's or the desktop's starting zoom. */
    const [zoomSet, setZoom] = useState<number | null>(null);
    const zoom = zoomSet ?? (compact ? PHONE.zoom : 1);

    useEffect(() => {
        const el = scroll.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setWidth(el.clientWidth));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const pps = Math.max(40, ((width - labelW - END_PAD) / duration) * zoom);
    const x = useCallback((t: number) => labelW + t * pps, [pps, labelW]);

    useEffect(() => {
        const place = () => {
            const el = playhead.current, sc = scroll.current;
            if (!el || !sc) return;
            const px = x(clock.t);
            el.style.transform = `translateX(${px}px)`;
            if (clock.playing && (px > sc.scrollLeft + sc.clientWidth - 40 || px < sc.scrollLeft + labelW)) sc.scrollLeft = px - labelW - 20;
        };
        place();
        return clock.subscribe(place);
    }, [clock, x, labelW]);

    // Back and on: the card's start, each bar's start, its end.
    const stops = useMemo(() => cardStops(lanes, duration), [lanes, duration]);
    const prevStop = () => clock.seek([...stops].reverse().find((s) => s < clock.t - 0.1) ?? 0);
    const nextStop = () => { const s = stops.find((v) => v > clock.t + 0.05); if (s != null) clock.seek(s); };

    const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
        if ((e.target as HTMLElement).closest('[data-bar]') || e.button !== 0) return;
        const sc = scroll.current!;
        if (e.clientX - sc.getBoundingClientRect().left < labelW) return;
        const seekAt = (clientX: number) => {
            const r = sc.getBoundingClientRect();
            clock.seek(snap((clientX - r.left + sc.scrollLeft - labelW) / pps));
        };
        // A finger on the lanes scrolls them; only a tap there seeks (and clears the selection, as a click does).
        if (e.pointerType === 'touch' && !(e.target as HTMLElement).closest('[data-ruler]')) {
            onTouchTap(e, (ev) => { seekAt(ev.clientX); onSelect(null); });
            return;
        }
        seekAt(e.clientX);
        // Scrubbing on the ruler keeps the selection; a press on an empty lane clears it.
        if (!(e.target as HTMLElement).closest('[data-ruler]')) onSelect(null);
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => seekAt(ev.clientX);
        const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
    };

    const drag = (e: React.PointerEvent<HTMLElement>, b: Lane['bars'][number]) => {
        e.stopPropagation();
        // A finger on a bar that isn't selected may be scrolling: it selects on a tap, and drags once selected.
        if (e.pointerType === 'touch' && selected !== b.id) { onTouchTap(e, () => onSelect(b.id)); return; }
        onSelect(b.id);
        if (!b.movable || e.button !== 0) return;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const x0 = e.clientX, from0 = b.from;
        // A part keeps a moment to come in; a sound can start until a tenth before the end.
        const last = b.tone === 'audio' ? duration - 0.1 : duration - 0.3;
        let began = false;
        const move = (ev: PointerEvent) => {
            if (!began) { if (Math.abs(ev.clientX - x0) < 3) return; began = true; onBegin(); }
            onTiming(b.id, snap(Math.max(0, Math.min(last, from0 + (ev.clientX - x0) / pps))));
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

    const step = [0.25, 0.5, 1].find((s) => s * pps >= 48) ?? 1;
    const ticks = Array.from({ length: Math.floor(duration / step + 1e-6) + 1 }, (_, i) => Math.round(i * step * 100) / 100);
    const contentW = x(duration) + END_PAD;
    const tone = { part: editor.barText, bg: editor.barOverlay, audio: styles.barAudio };

    return (
        <section className={editor.timeline} aria-label="Timeline">
            <div className={editor.tlBar}>
                <div className={`row gap-4 ${editor.tlEdit}`}>
                    <button type="button" className="icon-btn" aria-label="Split" title="Nothing to split on the end card" disabled><Icon name="scissors" /></button>
                    <button type="button" className="icon-btn" aria-label="Duplicate" title="Duplicate" onClick={onDuplicate} disabled={!canDuplicate}><Icon name="copy" /></button>
                    <button type="button" className="icon-btn" aria-label="Delete" title="Delete" onClick={onDelete} disabled={!canDelete}><Icon name="trash" /></button>
                    <span className={`${editor.tlSep} ${editor.tlHistory}`} />
                    <button type="button" className={`icon-btn ${editor.tlHistory}`} aria-label="Undo" title="Undo (⌘Z)" onClick={onUndo} disabled={!canUndo}><Icon name="undo" /></button>
                    <button type="button" className={`icon-btn ${editor.tlHistory}`} aria-label="Redo" title="Redo (⇧⌘Z)" onClick={onRedo} disabled={!canRedo}><Icon name="redo" /></button>
                </div>
                <Transport clock={clock} duration={duration} onPrev={prevStop} onNext={nextStop} />
                <div className={`row gap-6 ${editor.tlZoom}`}>
                    <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => setZoom(Math.max(1, zoom / 1.5))}><Icon name="zoom-out" /></button>
                    <input type="range" min={1} max={4} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className={editor.zoom} aria-label="Zoom" />
                    <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => setZoom(Math.min(4, zoom * 1.5))}><Icon name="zoom-in" /></button>
                </div>
            </div>
            <div ref={scroll} className={editor.tlScroll} onPointerDown={scrub}>
                <div className={editor.tlContent} style={{ width: contentW }}>
                    <div className={editor.tlRow} style={{ height: ROW.ruler }} data-ruler>
                        <span className={`${editor.tlLabel} ${styles.tlLabel}`} />
                        {ticks.map((t) => (
                            <span key={t} className={`num ${editor.tick} ${Number.isInteger(t) ? '' : styles.minorTick}`} style={{ left: x(t) }}>
                                {Number.isInteger(t) ? clockTenths(t).replace(/\.\d$/, '') : ''}
                            </span>
                        ))}
                    </div>
                    {lanes.map((l) => (
                        <div key={l.key} className={editor.tlRow} style={{ height: compact ? PHONE.lane : ROW.lane }}>
                            <span className={`${editor.tlLabel} ${styles.tlLabel}`}>{l.label}</span>
                            {l.bars.map((b) => (
                                <div
                                    key={b.id} data-bar role="button" tabIndex={0} aria-pressed={selected === b.id || (!!b.id && group.includes(b.id))}
                                    className={`${editor.bar} ${styles.bar} ${tone[b.tone]}`} data-fixed={!b.movable || undefined}
                                    style={{ left: x(b.from), width: Math.max(12, (b.until - b.from) * pps) }}
                                    onPointerDown={(e) => drag(e, b)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') onSelect(b.id); }}
                                    title={`${b.label} · ${clockTenths(b.from)}–${clockTenths(b.until)}`}
                                >
                                    {b.movable ? <span className={editor.handle} data-edge="start" /> : null}
                                    <span className={editor.barLabel}>{b.label}</span>
                                    {b.movable && b.tone === 'part' ? <span className={editor.handle} data-edge="end" /> : null}
                                </div>
                            ))}
                        </div>
                    ))}
                    <div ref={playhead} className={editor.playhead} aria-hidden><i /></div>
                </div>
            </div>
        </section>
    );
}

function Transport({ clock, duration, onPrev, onNext }: { clock: CardClock; duration: number; onPrev: () => void; onNext: () => void }) {
    const t = useClockTime(clock);
    const playing = useClockPlaying(clock);
    return (
        <div className={`row gap-8 ${editor.tlTransport}`}>
            <button type="button" className="icon-btn" aria-label="Back to the previous start" title="Back" onClick={onPrev}><Icon name="skip-back" /></button>
            <button type="button" className={`icon-btn filled round ${editor.playBtn}`} aria-label={playing ? 'Pause' : 'Play'} onClick={() => clock.toggle()}><Icon name={playing ? 'pause' : 'play'} /></button>
            <button type="button" className="icon-btn" aria-label="On to the next start" title="On" onClick={onNext}><Icon name="skip-forward" /></button>
            <span className={`num ${editor.timeRead}`}><b>{clockTenths(t)}</b> / {clockTenths(duration)}</span>
        </div>
    );
}
