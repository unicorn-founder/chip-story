'use client';

// src/components/editor/RightSplit.tsx
//
// The editors' right column, between the top bar and the timeline: Ask, and
// over it the properties of what's selected. With nothing selected Ask has
// the whole column. With both, a bar between them resizes them (drag it, or
// focus it and use the arrow keys; double-click puts it back at half) and
// holds a button to fold each one away; dragging a half almost shut folds it
// too. A folded half leaves the bar at the top or bottom, naming it, to open
// it again. Ask stays mounted throughout, so what's typed in it is kept. The
// split and what's folded are kept in this browser; used by the reel editor
// (Editor.tsx) and the end card editor (components/endcard/EndCardEditor.tsx).

import { useCallback, useRef, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import styles from './editor.module.css';

type Folded = 'top' | 'bottom' | null;
interface Split { ratio: number; folded: Folded }

const KEY = 'pc.editor.rightSplit';
const DEFAULT: Split = { ratio: 0.5, folded: null };
/** The least either half keeps while both are open, in pixels. */
const MIN_PX = 72;
/** Dragged this close to an edge (a share of the column), the half folds. */
const FOLD_AT = 0.06;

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
    return () => { listeners.delete(fn); };
}
function save(s: Split) {
    raw = JSON.stringify(s);
    try { localStorage.setItem(KEY, raw); } catch { /* private window: this visit only */ }
    listeners.forEach((fn) => fn());
}

function useSplit(): Split {
    const stored = useSyncExternalStore(subscribe, snapshot, () => null);
    try {
        const v = stored ? (JSON.parse(stored) as Partial<Split>) : {};
        const ratio = typeof v.ratio === 'number' && v.ratio > 0 && v.ratio < 1 ? v.ratio : DEFAULT.ratio;
        return { ratio, folded: v.folded === 'top' || v.folded === 'bottom' ? v.folded : null };
    } catch {
        return DEFAULT;
    }
}

export function RightSplit({ top, topLabel, bottom }: {
    /** The properties of what's selected; null when nothing is, and Ask has the column. */
    top: ReactNode | null;
    /** What the properties are of, for the bar while they're folded ("Hook", "3 layers"). */
    topLabel: string;
    /** Ask. */
    bottom: ReactNode;
}) {
    const split = useSplit();
    const box = useRef<HTMLDivElement>(null);
    const both = top != null;
    const folded = both ? split.folded : null;

    /** The share of the column the top half takes at a pointer's height, held so each half keeps its room. */
    const ratioAt = (clientY: number) => {
        const el = box.current!;
        const r = el.getBoundingClientRect();
        const lo = Math.min(0.45, MIN_PX / r.height);
        return { raw: (clientY - r.top) / r.height, held: Math.max(lo, Math.min(1 - lo, (clientY - r.top) / r.height)) };
    };

    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest('button') || !box.current) return;
        e.preventDefault();
        const bar = e.currentTarget;
        bar.setPointerCapture(e.pointerId);
        bar.dataset.active = '';
        document.body.style.cursor = 'row-resize';
        document.body.style.userSelect = 'none';
        let at = { raw: split.ratio, held: split.ratio };
        const move = (ev: globalThis.PointerEvent) => {
            at = ratioAt(ev.clientY);
            // Straight onto the column, so nothing re-renders while dragging.
            box.current?.style.setProperty('--split', String(at.held));
            box.current?.removeAttribute('data-folded');
        };
        const up = () => {
            bar.removeEventListener('pointermove', move);
            bar.removeEventListener('pointerup', up);
            bar.removeEventListener('pointercancel', up);
            delete bar.dataset.active;
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            box.current?.style.removeProperty('--split');
            if (at.raw < FOLD_AT) save({ ratio: split.ratio, folded: 'top' });
            else if (at.raw > 1 - FOLD_AT) save({ ratio: split.ratio, folded: 'bottom' });
            else save({ ratio: at.held, folded: null });
        };
        bar.addEventListener('pointermove', move);
        bar.addEventListener('pointerup', up);
        bar.addEventListener('pointercancel', up);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const step = (e.shiftKey ? 0.15 : 0.05) * (e.key === 'ArrowUp' ? -1 : 1);
        save({ ratio: Math.max(0.15, Math.min(0.85, split.ratio + step)), folded: null });
    };

    const fold = useCallback((half: 'top' | 'bottom') => save({ ratio: split.ratio, folded: folded === half ? null : half }), [split.ratio, folded]);

    return (
        <div
            ref={box} className={styles.rightSplit}
            data-both={both || undefined} data-folded={folded ?? undefined}
            style={{ ['--split' as string]: String(split.ratio) }}
        >
            {both ? <div className={styles.rightProps} hidden={folded === 'top'}>{top}</div> : null}
            {both ? (
                <div
                    role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="Resize the properties and Ask"
                    aria-valuenow={Math.round(split.ratio * 100)} aria-valuemin={15} aria-valuemax={85}
                    title="Drag to resize · double-click to reset"
                    className={styles.splitBar}
                    onPointerDown={onPointerDown} onKeyDown={onKeyDown}
                    onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) save(DEFAULT); }}
                >
                    <span className={styles.splitLabel}>{folded === 'top' ? topLabel : folded === 'bottom' ? 'Ask' : null}</span>
                    <span className={styles.splitGrip} aria-hidden />
                    <span className={styles.splitButtons}>
                        <button
                            type="button" className={styles.splitBtn} data-dir={folded === 'top' ? 'down' : 'up'}
                            aria-label={folded === 'top' ? `Show ${topLabel}` : `Fold away ${topLabel}`}
                            title={folded === 'top' ? 'Show the properties' : 'Fold the properties away'}
                            onClick={() => fold('top')}
                        ><Icon name="chevron-down" /></button>
                        <button
                            type="button" className={styles.splitBtn} data-dir={folded === 'bottom' ? 'up' : 'down'}
                            aria-label={folded === 'bottom' ? 'Show Ask' : 'Fold Ask away'}
                            title={folded === 'bottom' ? 'Show Ask' : 'Fold Ask away'}
                            onClick={() => fold('bottom')}
                        ><Icon name="chevron-down" /></button>
                    </span>
                </div>
            ) : null}
            <div className={styles.rightAsk} hidden={folded === 'bottom'} aria-label="Ask">{bottom}</div>
        </div>
    );
}
