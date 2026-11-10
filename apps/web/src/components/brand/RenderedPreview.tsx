'use client';

// src/components/brand/RenderedPreview.tsx
//
// The brand kit's preview, drawn by the reel renderer itself (lib/reel/render.ts)
// so it is what an export will look like: a frame of a reel with the handle
// badge, or the end card as the creator designed it (lib/reel/end-card.ts),
// which plays through once when `playKey` changes and otherwise rests on its
// last moment. The reel is the demo hand (lib/demo.ts) at the river, so there
// is a real runout to show without an account's own reels.

import { useEffect, useRef } from 'react';
import { DEMO_READ } from '@/lib/demo';
import { firstDoc } from '@/lib/reel/hand';
import { designFor } from '@/lib/reel/end-card';
import { FRAME_H, FRAME_W, drawEndCard, drawFrame, onImageLoad, type RenderDraft, type RenderProfile } from '@/lib/reel/render';

const CLIP = 20;
const DRAFT: RenderDraft = { read: DEMO_READ, doc: firstDoc(DEMO_READ, CLIP), clipDuration: CLIP };
/** Just after the river lands: the whole board, both plates and the river text. */
const REEL_T = (DEMO_READ.reveals.river?.t ?? 15) + 1;

export function RenderedPreview({ kind, profile, playKey = 0, label }: { kind: 'reel' | 'end'; profile: RenderProfile; playKey?: number; label: string }) {
    const ref = useRef<HTMLCanvasElement>(null);
    // The last play that ran to the end: a colour change after it repaints, it doesn't replay.
    const played = useRef(0);
    const { handle, platforms, cta, primary, secondary, endCard, badgeOn, avatarUrl, endCardDesign, kit } = profile;

    useEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        const p: RenderProfile = { handle, platforms, cta, primary, secondary, endCard, badgeOn, avatarUrl, endCardDesign, kit };
        const length = designFor({ endCardDesign: endCardDesign ?? null }).duration;
        let raf = 0;
        let stopped = false;
        const playing = kind === 'end' && playKey !== played.current;
        let shown = playing ? 0 : length;

        const paint = (t: number) => {
            shown = t;
            const w = Math.max(1, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1)));
            if (canvas.width !== w) {
                canvas.width = w;
                canvas.height = Math.round((w * FRAME_H) / FRAME_W);
            }
            const scale = w / FRAME_W;
            if (kind === 'reel') drawFrame(ctx, { draft: DRAFT, profile: p, t: REEL_T, scale, duration: CLIP });
            else drawEndCard(ctx, { profile: p, t, scale });
        };

        if (playing) {
            const start = performance.now();
            const step = (now: number) => {
                if (stopped) return;
                const t = (now - start) / 1000;
                paint(Math.min(t, length));
                if (t < length) raf = requestAnimationFrame(step);
                else played.current = playKey;
            };
            raf = requestAnimationFrame(step);
        } else {
            paint(length);
        }
        // The page's fonts, the avatar and the card's pictures may land after the first paint.
        void document.fonts?.ready.then(() => { if (!stopped) paint(shown); });
        const offImages = onImageLoad(() => { if (!stopped) paint(shown); });
        const ro = new ResizeObserver(() => { if (!stopped) paint(shown); });
        ro.observe(canvas);
        return () => {
            stopped = true;
            cancelAnimationFrame(raf);
            offImages();
            ro.disconnect();
        };
    }, [kind, playKey, handle, platforms, cta, primary, secondary, endCard, badgeOn, avatarUrl, endCardDesign, kit]);

    return <canvas ref={ref} role="img" aria-label={label} style={{ display: 'block', width: '100%', aspectRatio: `${FRAME_W} / ${FRAME_H}` }} />;
}
