'use client';

// src/components/editor/Splitter.tsx
//
// The editor's resizable panels: the tool panel, the inspector, Ask and the
// timeline each have a handle on their inner edge. Drag it (or focus it and
// use the arrow keys) to resize; double-click puts it back. Sizes are kept in
// this browser, and the stage always keeps room for the reel.
//
// While dragging, the handle writes the size straight into the editor grid's
// CSS variables so nothing re-renders; it saves when you let go. The end card
// editor (components/endcard/) lays out the same way and keeps its own sizes
// under its own key (`storageKey`).

import { useCallback, useMemo, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import styles from './editor.module.css';

export type PanelEdge = 'left' | 'right' | 'chat' | 'timeline';
export type PanelSizes = Record<PanelEdge, number>;

export const DEFAULT_SIZES: PanelSizes = { left: 280, right: 272, chat: 320, timeline: 252 };
const LIMITS: Record<PanelEdge, [min: number, max: number]> = { left: [240, 560], right: [240, 600], chat: [280, 560], timeline: [150, 520] };
/** The tool rail's width, and the least the stage keeps for the reel. */
const RAIL = 76;
const STAGE_MIN = { w: 340, h: 280 };
export const SIZE_VAR: Record<PanelEdge, string> = { left: '--left-w', right: '--right-w', chat: '--chat-w', timeline: '--timeline-h' };
const LABEL: Record<PanelEdge, string> = { left: 'Resize the tool panel', right: 'Resize the inspector', chat: 'Resize Ask', timeline: 'Resize the timeline' };
/** The panels side by side: one grows only into the room the others and the stage leave. */
const ACROSS: PanelEdge[] = ['left', 'right', 'chat'];

const KEY = 'pc.editor.panels';
const listeners = new Set<() => void>();
/** What each key holds in localStorage, read once per visit. */
const raw = new Map<string, string | null>();

function snapshot(key: string): string | null {
    if (!raw.has(key)) {
        try { raw.set(key, localStorage.getItem(key)); } catch { raw.set(key, null); }
    }
    return raw.get(key) ?? null;
}

function subscribe(key: string, fn: () => void) {
    listeners.add(fn);
    const onStorage = (e: StorageEvent) => { if (e.key === key) { raw.set(key, e.newValue); fn(); } };
    window.addEventListener('storage', onStorage);
    return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage); };
}

function save(sizes: PanelSizes, key: string) {
    const json = JSON.stringify(sizes);
    raw.set(key, json);
    try { localStorage.setItem(key, json); } catch { /* private window: this visit only */ }
    listeners.forEach((fn) => fn());
}

/** The panel sizes kept in this browser under `storageKey`; the defaults on the server and the first render. */
export function usePanelSizes(storageKey = KEY): PanelSizes {
    const sub = useCallback((fn: () => void) => subscribe(storageKey, fn), [storageKey]);
    const snap = useCallback(() => snapshot(storageKey), [storageKey]);
    const stored = useSyncExternalStore(sub, snap, () => null);
    return useMemo(() => {
        try {
            const v = stored ? (JSON.parse(stored) as Partial<PanelSizes>) : {};
            const pick = (k: PanelEdge) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? v[k] : DEFAULT_SIZES[k]);
            return { left: pick('left'), right: pick('right'), chat: pick('chat'), timeline: pick('timeline') };
        } catch {
            return DEFAULT_SIZES;
        }
    }, [stored]);
}

export function Splitter({ edge, sizes, body, storageKey = KEY }: { edge: PanelEdge; sizes: PanelSizes; body: RefObject<HTMLDivElement | null>; storageKey?: string }) {
    const across = edge !== 'timeline';
    const [min, max] = LIMITS[edge];

    /** The size clamped to its limits and to what leaves the stage its room. */
    const clamp = (v: number) => {
        const el = body.current;
        let hi = max;
        if (el) {
            hi = across
                ? Math.min(hi, el.clientWidth - RAIL - STAGE_MIN.w - ACROSS.filter((k) => k !== edge).reduce((n, k) => n + sizes[k], 0))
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
        // The tool panel grows to the right; the inspector and Ask to the left; the timeline upwards.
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
            if (size !== sizes[edge]) save({ ...sizes, [edge]: size }, storageKey);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const grow = edge === 'left' ? 'ArrowRight' : edge === 'timeline' ? 'ArrowUp' : 'ArrowLeft';
        const shrink = edge === 'left' ? 'ArrowLeft' : edge === 'timeline' ? 'ArrowDown' : 'ArrowRight';
        const step = e.shiftKey ? 64 : 16;
        if (e.key !== grow && e.key !== shrink) return;
        e.preventDefault();
        save({ ...sizes, [edge]: clamp(sizes[edge] + (e.key === grow ? step : -step)) }, storageKey);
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
            onDoubleClick={() => save({ ...sizes, [edge]: DEFAULT_SIZES[edge] }, storageKey)}
        />
    );
}
