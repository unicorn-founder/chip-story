'use client';

// src/components/editor/Stage.tsx
//
// The editor's stage (Figma 231:360): the reel drawn by lib/reel/render.ts on a
// canvas, at the playhead, over the hidden <video>; the safe-area switch
// (TikTok / Reels / Shorts / Off) drawing that platform's zones; click
// anything on the reel to select it and drag it where you want it — it snaps
// to the middle, with a guide. Drag across empty canvas to select several
// (shift-click adds or drops one) and drag any of them to move them all. The selection outline is a DOM layer moved
// straight from each drawn frame, so the stage never re-renders while the reel
// plays.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { drawFrame, onImageLoad, type LayerBox, type RenderDraft, type RenderProfile } from '@/lib/reel/render';
import { PLATFORM_ZONES } from '@/lib/reel/platforms';
import type { SafeArea } from '@/lib/reel/types';
import { Icon } from '@/components/ui/Icon';
import type { Player } from './player';
import { clampMove, paintOutlines, rectOf, toggles, touching, union } from './marquee';
import { stageRoom } from './phone';
import styles from './editor.module.css';

const EMPTY_LAYERS: RenderDraft['doc']['layers'] = [];
/** How close to the middle a dragged layer snaps to it, as a share of the frame's width. */
const SNAP = 0.015;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function Stage({ player, draft, profile, safeArea, onSafeArea, mode, selected, onSelect, group, onGroup, onBegin, onEnd, onMove, onMoveGroup, banner }: {
    player: Player;
    draft: RenderDraft;
    profile: RenderProfile;
    safeArea: SafeArea;
    onSafeArea: (s: SafeArea) => void;
    mode: 'reading' | 'failed' | 'edit';
    selected: string | null;
    onSelect: (id: string | null) => void;
    /** Several layers selected at once (marquee.ts); empty when one or none is. */
    group: string[];
    onGroup: (ids: string[]) => void;
    onBegin: () => void;
    onEnd: () => void;
    onMove: (id: string, at: { x: number; y: number }) => void;
    /** The group dragged together: each layer's new centre. */
    onMoveGroup: (moves: { id: string; x: number; y: number }[]) => void;
    banner: ReactNode;
}) {
    const area = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const outline = useRef<HTMLDivElement>(null);
    const multi = useRef<HTMLDivElement>(null);
    const marquee = useRef<HTMLDivElement>(null);
    const guide = useRef<HTMLDivElement>(null);
    const boxes = useRef<LayerBox[]>([]);
    const [size, setSize] = useState<{ w: number; h: number } | null>(null);
    const latest = useRef({ draft, profile, safeArea, mode, selected, group });
    /** While a marquee is out: the layers it touches, outlined before they're committed. */
    const preview = useRef<string[] | null>(null);

    // Fit a 9:16 frame into the stage.
    useEffect(() => {
        const el = area.current;
        if (!el) return;
        const fit = () => {
            const { pad, min } = stageRoom();
            const h = Math.max(min, Math.min(el.clientHeight - pad, ((el.clientWidth - pad) * 16) / 9));
            setSize({ w: Math.round((h * 9) / 16), h: Math.round(h) });
        };
        const ro = new ResizeObserver(fit);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const draw = useCallback(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        const { draft: d, profile: p, safeArea: sa, mode: m, selected: sel, group: grp } = latest.current;
        const live = m === 'edit';
        boxes.current = drawFrame(ctx, {
            draft: live ? d : { ...d, doc: { ...d.doc, layers: EMPTY_LAYERS } },
            profile: live ? p : { ...p, badgeOn: false },
            t: player.t,
            video: player.frame(),
            scale: c.width / 1080,
            safeArea: sa,
            still: !player.playing,
            // What's selected shows whatever How busy says, so it can be edited.
            keep: live ? sel : null,
        });
        const ids = preview.current ?? grp;
        const past = player.t >= player.clip;
        paintOutlines(multi.current, past ? [] : boxes.current.filter((b) => ids.includes(b.id)), styles.multiOutline, styles.multiGroup);
        const o = outline.current;
        if (!o) return;
        const box = sel && ids.length < 2 ? boxes.current.find((b) => b.id === sel) : null;
        if (!box || past) { o.style.display = 'none'; return; }
        o.style.display = 'block';
        o.style.left = `${box.x * 100}%`;
        o.style.top = `${box.y * 100}%`;
        o.style.width = `${box.w * 100}%`;
        o.style.height = `${box.h * 100}%`;
    }, [player]);

    useEffect(() => {
        latest.current = { draft, profile, safeArea, mode, selected, group };
        draw();
    });

    useEffect(() => player.subscribe(draw), [player, draw]);
    useEffect(() => { void document.fonts?.ready.then(draw); }, [draw]);
    // A picture that finishes loading while the reel is paused.
    useEffect(() => onImageLoad(draw), [draw]);

    const at = (e: { clientX: number; clientY: number }) => {
        const r = canvas.current!.getBoundingClientRect();
        return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    const hit = (p: { x: number; y: number }) => [...boxes.current].reverse().find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) ?? null;

    /** One layer selected, several, or none. */
    const choose = (ids: string[]) => {
        if (ids.length > 1) onGroup(ids);
        else onSelect(ids[0] ?? null);
    };
    const current = () => (group.length > 1 ? group : selected ? [selected] : []);

    /** Drag across empty canvas: every layer the box touches joins the selection (added to it with shift). */
    const startMarquee = (e: React.PointerEvent<HTMLCanvasElement>, p: { x: number; y: number }) => {
        const base = toggles(e) ? current() : [];
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        let dragged = false;
        const move = (ev: PointerEvent) => {
            const q = at(ev);
            if (!dragged && Math.hypot(q.x - p.x, ((q.y - p.y) * 16) / 9) < 0.01) return;
            dragged = true;
            const r = rectOf(p, q);
            const m = marquee.current;
            if (m) Object.assign(m.style, { display: 'block', left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
            preview.current = [...new Set([...base, ...touching(boxes.current, r)])];
            draw();
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (marquee.current) marquee.current.style.display = 'none';
            const picked = preview.current;
            preview.current = null;
            choose(dragged && picked ? picked : base);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    /** Drag any layer of the group: they all move by the same amount, held on the frame together. */
    const startGroupDrag = (e: React.PointerEvent<HTMLCanvasElement>, p: { x: number; y: number }) => {
        const members = boxes.current.filter((b) => group.includes(b.id));
        const around = union(members)!;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = 'grabbing';
        let began = false;
        const move = (ev: PointerEvent) => {
            const q = at(ev);
            if (!began) { if (Math.hypot(q.x - p.x, ((q.y - p.y) * 16) / 9) < 0.008) return; began = true; onBegin(); }
            const { dx, dy } = clampMove(around, q.x - p.x, q.y - p.y);
            onMoveGroup(members.map((b) => ({ id: b.id, x: round3(b.x + b.w / 2 + dx), y: round3(b.y + b.h / 2 + dy) })));
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            el.style.cursor = 'grab';
            if (began) onEnd();
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (mode !== 'edit' || e.button !== 0) return;
        const p = at(e);
        const b: LayerBox | null = hit(p);
        if (!b) { startMarquee(e, p); return; }
        if (toggles(e)) {
            const now = current();
            choose(now.includes(b.id) ? now.filter((x) => x !== b.id) : [...now, b.id]);
            return;
        }
        if (group.length > 1 && group.includes(b.id)) { startGroupDrag(e, p); return; }
        onSelect(b.id);
        // Every kind is placed by its centre; it stays wholly on the frame.
        const start = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        const half = { x: Math.min(0.5, b.w / 2), y: Math.min(0.5, b.h / 2) };
        const id = b.id;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = 'grabbing';
        let began = false;
        const move = (ev: PointerEvent) => {
            const q = at(ev);
            const dx = q.x - p.x, dy = q.y - p.y;
            if (!began) { if (Math.hypot(dx, (dy * 16) / 9) < 0.008) return; began = true; onBegin(); }
            let x = Math.max(half.x, Math.min(1 - half.x, start.x + dx));
            const y = Math.max(half.y, Math.min(1 - half.y, start.y + dy));
            const snapped = Math.abs(x - 0.5) < SNAP;
            if (snapped) x = 0.5;
            if (guide.current) guide.current.style.display = snapped ? 'block' : 'none';
            onMove(id, { x: round3(x), y: round3(y) });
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
        if (e.buttons || mode !== 'edit') return;
        e.currentTarget.style.cursor = hit(at(e)) ? 'grab' : 'default';
    };

    const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);

    return (
        <section className={styles.stage} aria-label="Preview">
            <div className={styles.stageBar}>
                <span className={styles.stageLabel}>Safe area</span>
                <div className="seg">
                    {PLATFORM_ZONES.map((p) => <button key={p.id} type="button" aria-pressed={safeArea === p.id} onClick={() => onSafeArea(p.id)}>{p.short}</button>)}
                    <button type="button" aria-pressed={safeArea === 'off'} onClick={() => onSafeArea('off')}>Off</button>
                </div>
                <span className="grow" />
                <span className={`num ${styles.stageMeta}`}>9:16 · 1080p</span>
            </div>
            {banner}
            <div ref={area} className={styles.stageArea}>
                {size ? (
                    <div className={styles.frame} style={{ width: size.w, height: size.h }}>
                        <canvas
                            ref={canvas}
                            width={Math.round(size.w * dpr)}
                            height={Math.round(size.h * dpr)}
                            style={{ width: size.w, height: size.h }}
                            onPointerDown={onPointerDown}
                            onPointerMove={onHover}
                            aria-label="The reel at the playhead"
                            role="img"
                        />
                        <div ref={outline} className={styles.selection} aria-hidden>
                            <i /><i /><i /><i />
                        </div>
                        <div ref={multi} className={styles.multiLayer} aria-hidden />
                        <div ref={marquee} className={styles.marquee} aria-hidden />
                        <div ref={guide} className={styles.centreGuide} aria-hidden />
                        {mode === 'reading' ? (
                            <div className={styles.stageState}>
                                <span className="spinner" />
                                <b>Reading the cards…</b>
                                <span>Overlays appear when it’s done</span>
                            </div>
                        ) : null}
                        {mode === 'failed' ? (
                            <div className={styles.stagePill}><Icon name="sparkles" />Overlays appear once the hand is in</div>
                        ) : null}
                    </div>
                ) : null}
            </div>
        </section>
    );
}
