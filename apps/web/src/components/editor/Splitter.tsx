'use client';

// src/components/editor/Splitter.tsx
//
// The editor's resizable panels: the tool panel, the inspector and the
// timeline each have a handle on their inner edge. Drag it (or focus it and
// use the arrow keys) to resize; double-click puts it back. Sizes are kept in
// this browser, and the stage always keeps room for the reel.
//
// While dragging, the handle writes the size straight into the editor grid's
// CSS variables so nothing re-renders; it saves when you let go.

import { useMemo, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import styles from './editor.module.css';

export type PanelEdge = 'left' | 'right' | 'timeline';
export type PanelSizes = Record<PanelEdge, number>;

export const DEFAULT_SIZES: PanelSizes = { left: 310, right: 300, timeline: 252 };
const LIMITS: Record<PanelEdge, [min: number, max: number]> = { left: [240, 560], right: [260, 600], timeline: [150, 520] };
/** The tool rail's width, and the least the stage keeps for the reel. */
const RAIL = 76;
const STAGE_MIN = { w: 340, h: 280 };
export const SIZE_VAR: Record<PanelEdge, string> = { left: '--left-w', right: '--right-w', timeline: '--timeline-h' };
const LABEL: Record<PanelEdge, string> = { left: 'Resize the tool panel', right: 'Resize the inspector', timeline: 'Resize the timeline' };

const KEY = 'pc.editor.panels';
const listeners = new Set<() => void>();
let raw: string | null | undefined;

function snapshot(): string | null {
    if (raw === undefined) {
        try { raw = localStorage.getItem(KEY); } catch { raw = null; }
    }
    return raw;
}

function subscribe(fn: () => void) {
    listeners.add(fn);
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) { raw = e.newValue; fn(); } };
    window.addEventListener('storage', onStorage);
    return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage); };
}

function save(sizes: PanelSizes) {
    raw = JSON.stringify(sizes);
    try { localStorage.setItem(KEY, raw); } catch { /* private window: this visit only */ }
    listeners.forEach((fn) => fn());
}

/** The panel sizes kept in this browser; the defaults on the server and the first render. */
export function usePanelSizes(): PanelSizes {
    const stored = useSyncExternalStore(subscribe, snapshot, () => null);
    return useMemo(() => {
        try {
            const v = stored ? (JSON.parse(stored) as Partial<PanelSizes>) : {};
            const pick = (k: PanelEdge) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? v[k] : DEFAULT_SIZES[k]);
            return { left: pick('left'), right: pick('right'), timeline: pick('timeline') };
        } catch {
            return DEFAULT_SIZES;
        }
    }, [stored]);
}

export function Splitter({ edge, sizes, body }: { edge: PanelEdge; sizes: PanelSizes; body: RefObject<HTMLDivElement | null> }) {
    const across = edge !== 'timeline';
    const [min, max] = LIMITS[edge];

    /** The size clamped to its limits and to what leaves the stage its room. */
    const clamp = (v: number) => {
        const el = body.current;
        let hi = max;
        if (el) {
            hi = across
                ? Math.min(hi, el.clientWidth - RAIL - STAGE_MIN.w - (edge === 'left' ? sizes.right : sizes.left))
                : Math.min(hi, el.clientHeight - STAGE_MIN.h);
        }
        return Math.round(Math.max(min, Math.min(Math.max(min, hi), v)));
    };

    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
        const el = body.current;
        if (!el || e.button !== 0) return;
        e.preventDefault();
        const handle = e.currentTarget;
        handle.setPointerCapture(e.pointerId);
        handle.dataset.active = '';
        document.body.style.cursor = across ? 'col-resize' : 'row-resize';
        document.body.style.userSelect = 'none';
        const start = across ? e.clientX : e.clientY;
        // The tool panel grows to the right; the inspector to the left; the timeline upwards.
        const sign = edge === 'left' ? 1 : -1;
        let size = sizes[edge];
        const move = (ev: globalThis.PointerEvent) => {
            size = clamp(sizes[edge] + sign * ((across ? ev.clientX : ev.clientY) - start));
            el.style.setProperty(SIZE_VAR[edge], `${size}px`);
        };
        const up = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
            delete handle.dataset.active;
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            if (size !== sizes[edge]) save({ ...sizes, [edge]: size });
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const grow = edge === 'left' ? 'ArrowRight' : edge === 'right' ? 'ArrowLeft' : 'ArrowUp';
        const shrink = edge === 'left' ? 'ArrowLeft' : edge === 'right' ? 'ArrowRight' : 'ArrowDown';
        const step = e.shiftKey ? 64 : 16;
        if (e.key !== grow && e.key !== shrink) return;
        e.preventDefault();
        save({ ...sizes, [edge]: clamp(sizes[edge] + (e.key === grow ? step : -step)) });
    };

    return (
        <div
            role="separator"
            tabIndex={0}
            aria-label={LABEL[edge]}
            aria-orientation={across ? 'vertical' : 'horizontal'}
            aria-valuenow={sizes[edge]}
            aria-valuemin={min}
            aria-valuemax={max}
            title="Drag to resize · double-click to reset"
            className={`${styles.splitter} ${styles[`split_${edge}`]}`}
            onPointerDown={onPointerDown}
            onKeyDown={onKeyDown}
            onDoubleClick={() => save({ ...sizes, [edge]: DEFAULT_SIZES[edge] })}
        />
    );
}
