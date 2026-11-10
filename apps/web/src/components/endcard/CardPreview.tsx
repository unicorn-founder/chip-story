'use client';

// src/components/endcard/CardPreview.tsx
//
// Preview: the end card full-window, round and round with its sound, drawn by
// the same renderer and clock as the stage (and so as the export). Space plays
// and pauses; Escape or ✕ closes it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { clockTenths } from '@/lib/reel/hand';
import { drawCardFrame, onImageLoad, type RenderProfile } from '@/lib/reel/render';
import type { EndCardDesign } from '@/lib/reel/end-card';
import { useClockPlaying, useClockTime, type CardClock } from './clock';
import editor from '@/components/editor/editor.module.css';

export function CardPreview({ open, onClose, clock, profile, design, video }: {
    open: boolean;
    onClose: () => void;
    clock: CardClock;
    profile: RenderProfile;
    design: EndCardDesign;
    video: () => HTMLVideoElement | null;
}) {
    if (!open) return null;
    return <Fullscreen onClose={onClose} clock={clock} profile={profile} design={design} video={video} />;
}

function Fullscreen({ onClose, clock, profile, design, video }: { onClose: () => void; clock: CardClock; profile: RenderProfile; design: EndCardDesign; video: () => HTMLVideoElement | null }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const latest = useRef({ profile, design, video });
    const [h, setH] = useState(0);

    useEffect(() => {
        const fit = () => setH(Math.round(Math.min(window.innerHeight - 120, ((window.innerWidth - 48) * 16) / 9)));
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);

    const draw = useCallback(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        const { profile: p, design: d, video: v } = latest.current;
        drawCardFrame(ctx, { profile: p, design: d, t: clock.t, video: v(), scale: c.width / 1080 });
    }, [clock]);

    useEffect(() => { latest.current = { profile, design, video }; draw(); });
    useEffect(() => clock.subscribe(draw), [clock, draw]);
    useEffect(() => onImageLoad(draw), [draw]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
            if (e.code === 'Space') { e.preventDefault(); clock.toggle(); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, clock]);

    const w = Math.round((h * 9) / 16);
    const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);

    return (
        <div className={editor.preview} role="dialog" aria-modal="true" aria-label="Preview">
            <button type="button" className={editor.previewClose} aria-label="Close preview" onClick={onClose}><Icon name="x" /></button>
            {h > 0 ? (
                <div className="stack gap-12" style={{ width: w }}>
                    <canvas ref={canvas} width={Math.round(w * dpr)} height={Math.round(h * dpr)} style={{ width: w, height: h }} className={editor.previewCanvas} aria-label="End card preview" role="img" />
                    <Controls clock={clock} />
                </div>
            ) : null}
        </div>
    );
}

function Controls({ clock }: { clock: CardClock }) {
    const t = useClockTime(clock);
    const playing = useClockPlaying(clock);
    return (
        <div className={editor.previewControls}>
            <button type="button" className="icon-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={() => clock.toggle()}><Icon name={playing ? 'pause' : 'play'} /></button>
            <input type="range" min={0} max={clock.duration} step={0.05} value={Math.min(t, clock.duration)} onChange={(e) => clock.seek(Number(e.target.value))} aria-label="Position" className="grow" />
            <span className="num">{clockTenths(t)} / {clockTenths(clock.duration)}</span>
        </div>
    );
}
