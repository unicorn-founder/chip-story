// src/components/StackChart.tsx
//
// The stack chart on Live and Event detail, after the mobile app's
// components/live/stack-area-chart.tsx: a smooth line through every stack, a
// violet wash under it fading to nothing, the starting stack as a dashed
// baseline, and a haloed dot on the latest stack.
//
// The SVG stretches to its container (preserveAspectRatio="none", strokes kept
// at their width with non-scaling-stroke), so it renders on the server without
// knowing the width. The dot and the baseline label are HTML on top, placed in
// percentages, so they don't stretch with it.

import { formatNumber } from '@/lib/format';

const W = 600;
const H = 160;
const PAD_TOP = 12;
const PAD_BOTTOM = 8;

/** A Catmull-Rom curve through the points, as cubic Béziers. */
function smoothPath(pts: [number, number][]): string {
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${p2[0]} ${p2[1]}`;
    }
    return d;
}

export function StackChart({ values, start }: {
    /** Stacks oldest → newest; the first is usually the starting stack. */
    values: number[];
    start: number | null;
}) {
    if (values.length === 0) return null;
    const series = values.length === 1 ? [values[0], values[0]] : values;
    const all = start != null ? [...series, start] : series;
    const lo = Math.min(...all), hi = Math.max(...all);
    const span = hi - lo || Math.max(hi, 1);
    // A flat run sits in the middle rather than on the floor.
    const y = (v: number) => hi === lo
        ? H / 2
        : PAD_TOP + (1 - (v - lo + span * 0.1) / (span * 1.2)) * (H - PAD_TOP - PAD_BOTTOM);
    const pts = series.map((v, i) => [(i / (series.length - 1)) * W, y(v)] as [number, number]);
    const line = smoothPath(pts);
    const end = pts[pts.length - 1];
    const baseY = start != null ? y(start) : null;
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;

    return (
        <div className="chart">
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Your stack over time">
                <defs>
                    <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="var(--accent)" stopOpacity={0.38} />
                        <stop offset="1" stopColor="var(--accent)" stopOpacity={0} />
                    </linearGradient>
                </defs>
                <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="url(#wash)" />
                {baseY != null ? (
                    <line x1={20} x2={W - 20} y1={baseY} y2={baseY} stroke="var(--border-strong)" strokeWidth={1} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
                ) : null}
                <path d={line} fill="none" stroke="var(--accent-ink)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="chart-dot" style={{ left: pct(end[0], W), top: pct(end[1], H) }} />
            {baseY != null && start != null ? (
                <span className="chart-base" style={{ top: `calc(${pct(baseY, H)} + 5px)` }}>Start {formatNumber(start)}</span>
            ) : null}
        </div>
    );
}
