// src/components/brand/EndCardTile.tsx
//
// One end card layout as the brand kit's picker draws it (Figma "Web · Brand
// kit" → End card): the avatar and bars for the handle, the button and the line,
// in the creator's colours. Colours follow the phone's renderer
// (apps/mobile/components/hand/end-card.tsx). The real card, with text, is
// drawn by lib/reel/render.ts in the preview.

import type { CSSProperties } from 'react';
import type { EndCardLayout } from '@/lib/data/profile';
import { onColor } from './brand';
import s from './EndCardTile.module.css';

const mix = (hex: string, a: number) => `color-mix(in srgb, ${hex} ${Math.round(a * 100)}%, transparent)`;

export function EndCardTile({ layout, primary: p, secondary: sec }: { layout: EndCardLayout; primary: string; secondary: string }) {
    const on = onColor(p);
    const face = (fill: string, ring: string, extra?: CSSProperties) => <span className={s.face} style={{ background: fill, boxShadow: `0 0 0 var(--ring) ${ring}`, ...extra }} />;
    const bars = (handle: string, cta: string, line: string) => (
        <>
            <span className={`${s.bar} ${s.handle}`} style={{ background: handle }} />
            <span className={`${s.bar} ${s.cta}`} style={{ background: cta }} />
            <span className={`${s.bar} ${s.line}`} style={{ background: line }} />
        </>
    );

    switch (layout) {
        case 'spotlight':
            return <div className={s.tile} style={{ background: `radial-gradient(80% 45% at 50% 38%, ${mix(p, 0.55)}, transparent 75%), #0B0B16` }}><div className={s.centre}>{face(p, '#fff')}{bars('#fff', p, sec)}</div></div>;
        case 'black':
            return <div className={s.tile} style={{ background: '#000' }}><div className={s.centre}>{face(p, '#fff')}{bars('#fff', p, sec)}</div></div>;
        case 'brand':
            return <div className={s.tile} style={{ background: p }}><div className={s.centre}>{face(sec, on)}{bars(on, sec, mix(on, 0.6))}</div></div>;
        case 'gradient':
            return <div className={s.tile} style={{ background: `linear-gradient(160deg, ${p}, ${sec})` }}><div className={s.centre}>{face('#fff', '#fff')}{bars('#fff', '#fff', mix('#FFFFFF', 0.7))}</div></div>;
        case 'card':
            return (
                <div className={s.tile} style={{ background: '#14162A' }}>
                    <div className={s.card}>{face(p, 'transparent')}<span className={`${s.bar} ${s.handle}`} style={{ background: '#11142A' }} /><span className={`${s.bar} ${s.cta}`} style={{ background: p }} /></div>
                </div>
            );
        case 'lower':
            return (
                <div className={`${s.tile} ${s.felt}`}>
                    <div className={s.lower}>
                        {face(p, 'transparent', { ['--face' as string]: '24cqw' })}
                        <span className={s.lowerText}><span className={`${s.bar} ${s.handle}`} style={{ background: '#fff' }} /><span className={`${s.bar} ${s.line}`} style={{ background: sec, opacity: 1 }} /></span>
                    </div>
                </div>
            );
        case 'poster':
            return (
                <div className={s.tile} style={{ background: '#0E0F1A' }}>
                    <div className={s.poster}>
                        <span className={`${s.bar} ${s.big}`} style={{ background: '#fff' }} />
                        <span className={`${s.bar} ${s.mid}`} style={{ background: sec }} />
                        <span className={`${s.bar} ${s.big}`} style={{ background: '#fff', width: '56cqw' }} />
                        <span className={s.grow} />
                        {face(p, 'transparent', { alignSelf: 'center' })}
                        <span className={`${s.bar} ${s.rule}`} style={{ background: p }} />
                    </div>
                </div>
            );
        case 'split':
            return (
                <div className={`${s.tile} ${s.felt}`}>
                    <div className={s.splitPanel} style={{ background: p }} />
                    <div className={`${s.centre} ${s.split}`}>{face(p, on)}{bars(on, sec, mix(on, 0.6))}</div>
                </div>
            );
        case 'neon':
            return (
                <div className={s.tile} style={{ background: '#05060A' }}>
                    <div className={s.centre}>
                        {face('#0E0F18', p, { boxShadow: `0 0 0 var(--ring) ${p}, 0 0 8cqw ${p}` })}
                        <span className={`${s.bar} ${s.handle}`} style={{ background: p, boxShadow: `0 0 5cqw ${p}` }} />
                        <span className={`${s.bar} ${s.cta}`} style={{ background: sec, boxShadow: `0 0 5cqw ${sec}` }} />
                        <span className={`${s.bar} ${s.line}`} style={{ background: 'rgba(255,255,255,0.6)' }} />
                    </div>
                </div>
            );
    }
}
