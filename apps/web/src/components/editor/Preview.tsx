'use client';

// src/components/editor/Preview.tsx
//
// Preview: the reel full-window, with sound, from the top through the end
// card — drawn by the same renderer and clock as the stage and the export.
// Escape or ✕ closes it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { clockTenths } from '@/lib/reel/hand';
import { drawFrame, onImageLoad, type RenderDraft, type RenderProfile } from '@/lib/reel/render';
import { usePlaying, useTime, type Player } from './player';
import styles from './editor.module.css';

export function Preview({ open, onClose, player, draft, profile }: { open: boolean; onClose: () => void; player: Player; draft: RenderDraft; profile: RenderProfile }) {
    if (!open) return null;
    return <Fullscreen onClose={onClose} player={player} draft={draft} profile={profile} />;
}

function Fullscreen({ onClose, player, draft, profile }: { onClose: () => void; player: Player; draft: RenderDraft; profile: RenderProfile }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const latest = useRef({ draft, profile });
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
        drawFrame(ctx, { draft: latest.current.draft, profile: latest.current.profile, t: player.t, video: player.frame(), scale: c.width / 1080 });
    }, [player]);

    useEffect(() => { latest.current = { draft, profile }; draw(); });
    useEffect(() => player.subscribe(draw), [player, draw]);
    useEffect(() => onImageLoad(draw), [draw]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
            if (e.code === 'Space') { e.preventDefault(); player.toggle(); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, player]);

    const w = Math.round((h * 9) / 16);
    const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);

    return (
        <div className={styles.preview} role="dialog" aria-modal="true" aria-label="Preview">
            <button type="button" className={styles.previewClose} aria-label="Close preview" onClick={onClose}><Icon name="x" /></button>
            {h > 0 ? (
                <div className="stack gap-12" style={{ width: w }}>
                    <canvas ref={canvas} width={Math.round(w * dpr)} height={Math.round(h * dpr)} style={{ width: w, height: h }} className={styles.previewCanvas} aria-label="Reel preview" role="img" />
                    <Controls player={player} />
                </div>
            ) : null}
        </div>
    );
}

function Controls({ player }: { player: Player }) {
    const t = useTime(player);
    const playing = usePlaying(player);
    return (
        <div className={styles.previewControls}>
            <button type="button" className="icon-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={() => player.toggle()}><Icon name={playing ? 'pause' : 'play'} /></button>
            <input
                type="range" min={0} max={player.total} step={0.05} value={Math.min(t, player.total)}
                onChange={(e) => player.seek(Number(e.target.value))} aria-label="Position" className="grow"
            />
            <span className="num">{clockTenths(t)} / {clockTenths(player.total)}</span>
        </div>
    );
}
