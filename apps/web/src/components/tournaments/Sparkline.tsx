// src/components/tournaments/Sparkline.tsx
//
// The small stack line on the Tournaments live card (Figma 253:4790): the
// stack's curve over a flat violet wash, no axes. Stretches to its box like
// components/StackChart.tsx, so it renders on the server at any width.

import { smoothPath, yScale, type Pt } from './lib';

const W = 300;
const H = 60;

export function Sparkline({ values, className, label = 'Your stack so far' }: { values: number[]; className?: string; label?: string }) {
    if (values.length === 0) return null;
    const series = values.length === 1 ? [values[0], values[0]] : values;
    const y = yScale(series, 6, H - 2);
    const pts = series.map((v, i) => [(i / (series.length - 1)) * W, y(v)] as Pt);
    const line = smoothPath(pts);
    return (
        <svg className={className} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
            <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="var(--accent-soft)" />
            <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
    );
}
