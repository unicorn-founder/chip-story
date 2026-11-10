'use client';

// src/components/endcard/controls.tsx
//
// Small pieces every end card panel and the inspector use: a panel's head
// (overline, title, a line under it, Figma's panel heads), a slider row with
// its value (dragging it is one undo step, however long it takes), and the
// card drawn small at rest — the Layout panel's nine thumbnails and the Style
// panel's kits (lib/reel/render.ts drawCardFrame with t undefined).

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { drawCardFrame, onImageLoad, type RenderProfile } from '@/lib/reel/render';
import type { EndCardDesign } from '@/lib/reel/end-card';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

const noop = () => () => {};

/** Canvas pixels per CSS pixel, at most 2; 1 on the server, so a canvas rendered there hydrates. */
export function useDpr(): number {
    return useSyncExternalStore(noop, () => Math.min(2, window.devicePixelRatio || 1), () => 1);
}

export function Head({ overline, title, sub }: { overline: string; title: string; sub?: string }) {
    return (
        <div className={editor.panelHead}>
            <span className="overline">{overline}</span>
            <h2 className={`h-3 ${editor.panelTitle}`}>{title}</h2>
            {sub ? <span className={styles.panelSub}>{sub}</span> : null}
        </div>
    );
}

export function SliderRow({ label, value, min, max, step, format, onChange, onBegin, onEnd, disabled }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
    onChange: (v: number) => void;
    onBegin: () => void;
    onEnd: () => void;
    disabled?: boolean;
}) {
    return (
        <label className={styles.sliderRow}>
            <span className={styles.sliderLabel}>{label}</span>
            <input
                type="range" min={min} max={max} step={step} value={Math.max(min, Math.min(max, value))} className={editor.range} disabled={disabled}
                onPointerDown={onBegin} onPointerUp={onEnd} onKeyDown={onBegin} onKeyUp={onEnd} onBlur={onEnd}
                onChange={(e) => onChange(Number(e.target.value))} aria-label={label}
            />
            <span className={`num ${styles.sliderValue}`}>{format(value)}</span>
        </label>
    );
}

/** The card at rest, drawn `width` wide at 9:16; a shorter box crops it from the middle. */
export function CardThumb({ profile, design, video, width, label }: {
    profile: RenderProfile;
    design: EndCardDesign;
    video?: () => HTMLVideoElement | null;
    width: number;
    label: string;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const latest = useRef({ profile, design, video });
    const height = Math.round((width * 16) / 9);

    const draw = useCallback(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        const { profile: p, design: d, video: v } = latest.current;
        drawCardFrame(ctx, { profile: p, design: d, t: undefined, video: v?.() ?? null, scale: c.width / 1080 });
    }, []);

    useEffect(() => {
        latest.current = { profile, design, video };
        draw();
    });
    useEffect(() => onImageLoad(draw), [draw]);
    useEffect(() => { void document.fonts?.ready.then(draw); }, [draw]);

    const dpr = useDpr();
    return <canvas ref={canvas} width={Math.round(width * dpr)} height={Math.round(height * dpr)} style={{ width, height }} className={styles.thumbCanvas} role="img" aria-label={label} />;
}
