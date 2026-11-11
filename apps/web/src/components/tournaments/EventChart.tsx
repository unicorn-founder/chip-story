'use client';

// src/components/tournaments/EventChart.tsx
//
// The stack chart on a tournament (Figma 254:4646 → Your stack): the stack's
// curve over a violet wash, the starting stack as a dashed baseline, and every
// hand reel from the tournament as a marker on the line where it happened
// (when its clip came in, between the stacks either side). A marker opens the
// reel in the editor.
//
// Stacks are spaced evenly rather than by clock time, so a night's break
// doesn't flatten a whole day into a corner. The axis reads in big-blind
// levels when blinds were logged, or in clock times; the line in chips or in
// big blinds.
//
// Like components/StackChart.tsx the SVG stretches to its box and the dots,
// markers and labels are HTML placed in percentages on top of it.

import { useState } from 'react';
import Link from 'next/link';
import { abbreviate, formatNumber, inBlinds } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { LocalTime } from '@/components/LocalTime';
import { pointOnCurve, smoothPath, yScale, type Pt } from './lib';
import styles from './EventChart.module.css';

export interface ChartPoint {
    at: string;
    value: number;
    /** The big blind in force, carried forward from the last stack that had one. */
    bb: number | null;
}

export interface ChartReel {
    id: string;
    title: string;
    at: string;
}

const W = 640;
const H = 200;

/** Where time `t` falls along the points, as a fractional index. */
function indexAt(times: number[], t: number): number {
    if (t <= times[0]) return 0;
    for (let i = 0; i < times.length - 1; i++) {
        if (t < times[i + 1]) return i + (t - times[i]) / Math.max(1, times[i + 1] - times[i]);
    }
    return times.length - 1;
}

/** At most `max` of the indices, always keeping the first and the last. */
function thin(indices: number[], max: number): number[] {
    if (indices.length <= max) return indices;
    const step = (indices.length - 1) / (max - 1);
    return [...new Set(Array.from({ length: max }, (_, k) => indices[Math.round(k * step)]))];
}

export function EventChart({ points, start, reels }: { points: ChartPoint[]; start: number | null; reels: ChartReel[] }) {
    const hasBb = points.some((p) => p.bb);
    const [unit, setUnit] = useState<'chips' | 'bb'>('chips');
    const [axis, setAxis] = useState<'level' | 'time'>(hasBb ? 'level' : 'time');

    const bbMode = unit === 'bb' && hasBb;
    const series = bbMode ? points.filter((p) => p.bb) : points;
    const values = series.map((p) => (bbMode ? p.value / p.bb! : p.value));
    const last = points[points.length - 1];
    const lastBb = [...points].reverse().find((p) => p.bb)?.bb ?? null;
    const change = start && last && !bbMode ? ((last.value - start) / start) * 100 : null;

    return (
        <section className={`card ${styles.card}`} aria-label="Your stack">
            <div className={styles.head}>
                <div className="stack gap-4">
                    <span className="overline muted">Your stack</span>
                    <div className="row gap-12">
                        <span className={`num ${styles.big}`}>
                            {!last ? '—' : bbMode && lastBb ? `${inBlinds(last.value, lastBb)} BB` : formatNumber(last.value)}
                        </span>
                        {change != null && Math.round(change) !== 0 ? (
                            <span className={`badge ${change > 0 ? 'positive' : 'negative'} ${styles.change}`}>
                                {change > 0 ? '+' : '−'}{formatNumber(Math.abs(Math.round(change)))}% on the start
                            </span>
                        ) : null}
                    </div>
                </div>
                <div className="grow" />
                {hasBb ? (
                    <div className="seg" role="group" aria-label="Along the bottom">
                        <button type="button" aria-pressed={axis === 'level'} onClick={() => setAxis('level')}>Levels</button>
                        <button type="button" aria-pressed={axis === 'time'} onClick={() => setAxis('time')}>Time</button>
                    </div>
                ) : null}
                <div className="seg" role="group" aria-label="Show the stack in">
                    <button type="button" aria-pressed={!bbMode} onClick={() => setUnit('chips')}>Chips</button>
                    <button type="button" aria-pressed={bbMode} disabled={!hasBb} title={hasBb ? undefined : 'Log a big blind to see your stack in big blinds'} onClick={() => setUnit('bb')}>Big blinds</button>
                </div>
            </div>

            {series.length === 0 ? (
                <div className={styles.empty}>Log a stack or count a photo, and your chart starts here.</div>
            ) : (
                <Plot series={series} values={values} start={bbMode ? null : start} reels={reels} axis={hasBb ? axis : 'time'} />
            )}

            <p className="body-s">
                {reels.length > 0 ? 'Hand reels sit on the chart where they happened. Click one to open it.' : 'Hand reels you make from this tournament show up on the chart where they happened.'}
            </p>
        </section>
    );
}

function Plot({ series, values, start, reels, axis }: {
    series: ChartPoint[];
    values: number[];
    start: number | null;
    reels: ChartReel[];
    axis: 'level' | 'time';
}) {
    // A single stack still draws: a flat line across.
    const pts0 = values.length === 1 ? [values[0], values[0]] : values;
    const times0 = series.map((p) => new Date(p.at).getTime());
    const times = times0.length === 1 ? [times0[0], times0[0]] : times0;
    const y = yScale(pts0, 14, H - 6, start != null ? [start] : []);
    const pts = pts0.map((v, i) => [(i / (pts0.length - 1)) * W, y(v)] as Pt);
    const line = smoothPath(pts);
    const end = pts[pts.length - 1];
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;
    const baseY = start != null ? y(start) : null;

    const markers = reels.map((r) => {
        const [mx, my] = pointOnCurve(pts, indexAt(times, new Date(r.at).getTime()));
        // Near either end a centred label would run off a phone's screen (EventChart.module.css).
        return { ...r, left: pct(mx, W), top: pct(my, H), edge: mx < W * 0.25 ? 'start' : mx > W * 0.75 ? 'end' : undefined };
    });
    const labelled = markers.length <= 3;

    // Axis labels: where the blind went up, or a handful of clock times.
    const xOf = (i: number) => (series.length === 1 ? 100 : (i / (series.length - 1)) * 100);
    const ticks = axis === 'level'
        ? thin(series.map((p, i) => (p.bb && p.bb !== series[i - 1]?.bb ? i : -1)).filter((i) => i >= 0), 12)
        : thin(series.map((_, i) => i), 7);

    return (
        <div className={styles.plotWrap}>
            <div className={styles.plot}>
                <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Your stack over the tournament">
                    <defs>
                        <linearGradient id="event-chart-wash" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0" stopColor="var(--accent)" stopOpacity={0.22} />
                            <stop offset="1" stopColor="var(--accent)" stopOpacity={0} />
                        </linearGradient>
                    </defs>
                    <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="url(#event-chart-wash)" />
                    {baseY != null ? (
                        <line x1={0} x2={W} y1={baseY} y2={baseY} stroke="var(--border-strong)" strokeWidth={1} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
                    ) : null}
                    <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                </svg>
                {baseY != null && start != null ? (
                    <span className={styles.base} style={{ top: `calc(${pct(baseY, H)} + 4px)` }}>Start {formatNumber(start)}</span>
                ) : null}
                <span className={styles.dot} style={{ left: pct(end[0], W), top: pct(end[1], H) }} />
                {markers.map((m) => (
                    <Link key={m.id} href={`/reels/${m.id}/edit`} className={`${styles.marker} ${labelled ? styles.labelled : ''}`} style={{ left: m.left, top: m.top }} data-edge={m.edge} aria-label={`Open the reel “${m.title}”`}>
                        <span className={styles.pin}><Icon name="film" size={11} /></span>
                        <span className={styles.label}>{m.title}</span>
                    </Link>
                ))}
            </div>
            <div className={styles.axis} aria-hidden>
                {ticks.map((i, k) => (
                    <span key={i} className={k === ticks.length - 1 ? styles.tickLast : undefined} style={{ left: `${xOf(i)}%` }}>
                        {axis === 'level' ? `${k === 0 ? 'BB ' : ''}${abbreviate(series[i].bb!)}` : <LocalTime iso={series[i].at} />}
                    </span>
                ))}
            </div>
        </div>
    );
}
