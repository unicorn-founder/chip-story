'use client';

// src/components/endcard/CardStage.tsx
//
// The end card editor's stage (Figma 272:5058, Stage): the card drawn by
// lib/reel/render.ts drawCardFrame() on a 9:16 canvas at the playhead, over
// the reel's last frame when it was opened from a reel; the safe-area switch;
// the card's length; Fit, which zooms the card in and back. Click a part or
// an extra to select it, drag it where you want it — it snaps to the middle,
// with a guide — and a small toolbar over it edits its words or style,
// duplicates it or deletes it.
//
// Parts are moved as an offset from where the layout puts them, in the phone's
// canvas pixels (design.places, ÷ PX); extras by their centre as fractions of
// the card. The outline and toolbar are DOM layers moved straight from each
// drawn frame, so the stage never re-renders while the card plays.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { drawCardFrame, onImageLoad, type CardBox, type RenderProfile } from '@/lib/reel/render';
import { PLATFORM_ZONES } from '@/lib/reel/platforms';
import type { CardElement, CardPlace, EndCardDesign } from '@/lib/reel/end-card';
import type { SafeArea } from '@/lib/reel/types';
import { isPart, placeFromDrag, type Selection } from './model';
import type { CardClock } from './clock';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

/** How close to the middle a dragged part snaps to it, as a share of the card's width. */
const SNAP = 0.015;
const ZOOMS = [1, 1.5, 2] as const;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export interface LayerTools {
    text?: () => void;
    style?: () => void;
    duplicate?: () => void;
    remove: () => void;
}

export function CardStage({ clock, profile, design, video, safeArea, onSafeArea, selected, onSelect, onBegin, onEnd, onPlace, onMoveExtra, tools, banner }: {
    clock: CardClock;
    profile: RenderProfile;
    design: EndCardDesign;
    /** The reel's last frame, when there is one to show. */
    video: () => HTMLVideoElement | null;
    safeArea: SafeArea;
    onSafeArea: (s: SafeArea) => void;
    selected: Selection;
    onSelect: (s: Selection) => void;
    onBegin: () => void;
    onEnd: () => void;
    onPlace: (el: CardElement, place: CardPlace) => void;
    onMoveExtra: (id: string, at: { x: number; y: number }) => void;
    /** The selected layer's toolbar; null hides it. */
    tools: LayerTools | null;
    banner?: React.ReactNode;
}) {
    const area = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const outline = useRef<HTMLDivElement>(null);
    const bar = useRef<HTMLDivElement>(null);
    const guide = useRef<HTMLDivElement>(null);
    const boxes = useRef<CardBox[]>([]);
    const [fit, setFit] = useState<{ w: number; h: number } | null>(null);
    const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(1);
    const latest = useRef({ profile, design, safeArea, selected, video });

    // Fit a 9:16 card into the stage.
    useEffect(() => {
        const el = area.current;
        if (!el) return;
        const measure = () => {
            const h = Math.max(200, Math.min(el.clientHeight - 32, ((el.clientWidth - 32) * 16) / 9));
            setFit({ w: Math.round((h * 9) / 16), h: Math.round(h) });
        };
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const draw = useCallback(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        const { profile: p, design: d, safeArea: sa, selected: sel, video: v } = latest.current;
        boxes.current = drawCardFrame(ctx, { profile: p, design: d, t: clock.t, video: v(), scale: c.width / 1080, safeArea: sa });
        const box = sel ? boxes.current.find((b) => b.id === sel) : null;
        for (const el of [outline.current, bar.current]) if (el) el.style.display = box ? 'flex' : 'none';
        if (!box) return;
        const o = outline.current;
        if (o) {
            o.style.left = `${box.x * 100}%`;
            o.style.top = `${box.y * 100}%`;
            o.style.width = `${box.w * 100}%`;
            o.style.height = `${box.h * 100}%`;
        }
        const b = bar.current;
        if (b) {
            // Over the layer, or under it when there's no room above.
            const above = box.y * c.clientHeight > 56;
            b.style.left = `${(box.x + box.w / 2) * 100}%`;
            b.style.top = above ? `calc(${box.y * 100}% - 46px)` : `calc(${(box.y + box.h) * 100}% + 10px)`;
        }
    }, [clock]);

    useEffect(() => {
        latest.current = { profile, design, safeArea, selected, video };
        draw();
    });

    useEffect(() => clock.subscribe(draw), [clock, draw]);
    useEffect(() => { void document.fonts?.ready.then(draw); }, [draw]);
    // A picture that finishes loading while the card is paused.
    useEffect(() => onImageLoad(draw), [draw]);

    const at = (e: { clientX: number; clientY: number }) => {
        const r = canvas.current!.getBoundingClientRect();
        return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    const hit = (p: { x: number; y: number }) => [...boxes.current].reverse().find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) ?? null;

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (e.button !== 0) return;
        const p = at(e);
        const b = hit(p);
        onSelect((b?.id as Selection) ?? null);
        if (!b) return;
        const id = b.id as Selection;
        const d = latest.current.design;
        const extra = !isPart(id) ? d.extras.find((x) => `extra:${x.id}` === id) : undefined;
        const startPlace = isPart(id) ? d.places[id] : undefined;
        // Placed by its centre; it stays wholly on the card.
        const start = extra ? { x: extra.x, y: extra.y } : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        const half = { x: Math.min(0.5, b.w / 2), y: Math.min(0.5, b.h / 2) };
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = 'grabbing';
        let began = false;
        const move = (ev: PointerEvent) => {
            const q = at(ev);
            const dx = q.x - p.x, dy = q.y - p.y;
            if (!began) { if (Math.hypot(dx, (dy * 16) / 9) < 0.008) return; began = true; clock.pause(); onBegin(); }
            let x = Math.max(half.x, Math.min(1 - half.x, start.x + dx));
            const y = Math.max(half.y, Math.min(1 - half.y, start.y + dy));
            const snapped = Math.abs(x - 0.5) < SNAP;
            if (snapped) x = 0.5;
            if (guide.current) guide.current.style.display = snapped ? 'block' : 'none';
            if (isPart(id)) onPlace(id, placeFromDrag(startPlace, x - start.x, y - start.y));
            else if (extra) onMoveExtra(extra.id, { x: round3(x), y: round3(y) });
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            el.style.cursor = 'grab';
            if (guide.current) guide.current.style.display = 'none';
            if (began) onEnd();
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    const onHover = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (e.buttons) return;
        e.currentTarget.style.cursor = hit(at(e)) ? 'grab' : 'default';
    };

    const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const size = fit ? { w: Math.round(fit.w * zoom), h: Math.round(fit.h * zoom) } : null;
    const tool = (icon: IconName, label: string, run?: () => void) => (run ? (
        <button type="button" aria-label={label} title={label} onPointerDown={(e) => e.stopPropagation()} onClick={run}><Icon name={icon} /></button>
    ) : null);

    return (
        <section className={editor.stage} aria-label="End card">
            <div className={editor.stageBar}>
                <span className={editor.stageLabel}>Safe area</span>
                <div className="seg">
                    {PLATFORM_ZONES.map((z) => <button key={z.id} type="button" aria-pressed={safeArea === z.id} onClick={() => onSafeArea(z.id)}>{z.short}</button>)}
                    <button type="button" aria-pressed={safeArea === 'off'} onClick={() => onSafeArea('off')}>Off</button>
                </div>
                <span className="grow" />
                <span className={`num ${editor.stageMeta}`}>{design.duration.toFixed(1)} s · 9:16</span>
                <button
                    type="button" className={styles.fitBtn} aria-label={zoom === 1 ? 'Zoom in on the card' : 'Fit the card'}
                    onClick={() => setZoom((z) => ZOOMS[(ZOOMS.indexOf(z) + 1) % ZOOMS.length])}
                >
                    <Icon name="maximize" />{zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}
                </button>
            </div>
            {banner}
            <div ref={area} className={`${editor.stageArea} ${zoom > 1 ? styles.stageZoomed : ''}`}>
                {size ? (
                    <div className={editor.frame} style={{ width: size.w, height: size.h, flex: 'none' }}>
                        <canvas
                            ref={canvas}
                            width={Math.round(size.w * dpr)}
                            height={Math.round(size.h * dpr)}
                            style={{ width: size.w, height: size.h }}
                            onPointerDown={onPointerDown}
                            onPointerMove={onHover}
                            aria-label="The end card at the playhead"
                            role="img"
                        />
                        <div ref={outline} className={`${editor.selection} ${styles.selection}`} aria-hidden>
                            <i /><i /><i /><i />
                        </div>
                        <div ref={guide} className={editor.centreGuide} aria-hidden />
                        <div ref={bar} className={styles.layerBar} role="toolbar" aria-label="Selected layer" style={{ display: 'none' }}>
                            {tools ? (
                                <>
                                    {tool('type', 'Edit the words', tools.text)}
                                    {tool('palette', 'Style', tools.style)}
                                    {tool('copy', 'Duplicate', tools.duplicate)}
                                    {tool('trash', 'Delete', tools.remove)}
                                </>
                            ) : null}
                        </div>
                    </div>
                ) : null}
            </div>
        </section>
    );
}
