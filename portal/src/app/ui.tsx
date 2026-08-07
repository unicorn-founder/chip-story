// src/app/ui.tsx
//
// Presentational primitives shared across the portal. No hooks and no event
// handlers, so these stay usable from Server Components — anything interactive
// lives in its own 'use client' file next to the page that needs it.

import type { CSSProperties, ReactNode } from 'react';
import { COLORS, MONO_STACK } from './theme';

export function Card({
    children,
    style,
    padded = true,
}: {
    children: ReactNode;
    style?: CSSProperties;
    padded?: boolean;
}) {
    return (
        <div
            style={{
                background: COLORS.bgCard,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 14,
                padding: padded ? 24 : 0,
                ...style,
            }}
        >
            {children}
        </div>
    );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
    return (
        <div style={{ marginBottom: 18 }}>
            <h2
                style={{
                    fontSize: '1.15rem',
                    fontWeight: 700,
                    color: COLORS.white,
                    letterSpacing: -0.3,
                }}
            >
                {children}
            </h2>
            {hint && (
                <p style={{ color: COLORS.grey, fontSize: '0.88rem', marginTop: 6, fontWeight: 300 }}>
                    {hint}
                </p>
            )}
        </div>
    );
}

export function StatTile({
    label,
    value,
    sub,
    accent = COLORS.greenLight,
}: {
    label: string;
    value: string;
    sub?: string;
    accent?: string;
}) {
    return (
        <Card style={{ padding: '20px 22px' }}>
            <div
                style={{
                    fontSize: '0.7rem',
                    color: COLORS.grey,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: 1.4,
                }}
            >
                {label}
            </div>
            <div
                style={{
                    fontSize: '1.9rem',
                    fontWeight: 800,
                    color: accent,
                    marginTop: 8,
                    fontFamily: MONO_STACK,
                    letterSpacing: -1,
                }}
            >
                {value}
            </div>
            {sub && (
                <div style={{ fontSize: '0.8rem', color: COLORS.greyLight, marginTop: 4, fontWeight: 300 }}>
                    {sub}
                </div>
            )}
        </Card>
    );
}

export function Badge({
    children,
    tone = 'neutral',
}: {
    children: ReactNode;
    tone?: 'neutral' | 'good' | 'warn' | 'bad';
}) {
    const tones = {
        neutral: { bg: 'rgba(255,255,255,0.05)', fg: COLORS.greyLight },
        good: { bg: COLORS.greenGlow, fg: COLORS.greenLight },
        warn: { bg: COLORS.goldDim, fg: COLORS.gold },
        bad: { bg: COLORS.redDim, fg: COLORS.red },
    }[tone];
    return (
        <span
            style={{
                display: 'inline-block',
                padding: '3px 10px',
                borderRadius: 20,
                background: tones.bg,
                color: tones.fg,
                fontSize: '0.72rem',
                fontWeight: 700,
                letterSpacing: 0.3,
                textTransform: 'uppercase',
            }}
        >
            {children}
        </span>
    );
}

export function Mono({ children, style }: { children: ReactNode; style?: CSSProperties }) {
    return (
        <code style={{ fontFamily: MONO_STACK, fontSize: '0.85rem', color: COLORS.greyLight, ...style }}>
            {children}
        </code>
    );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
    return (
        <div style={{ padding: '48px 24px', textAlign: 'center' }}>
            <p style={{ color: COLORS.white, fontWeight: 600, marginBottom: 8 }}>{title}</p>
            <p style={{ color: COLORS.grey, fontSize: '0.9rem', fontWeight: 300, maxWidth: 420, margin: '0 auto' }}>
                {body}
            </p>
        </div>
    );
}

/** A horizontal bar chart of daily request volume. Plain divs — no chart
 *  library, because one metric at one granularity doesn't warrant the bundle. */
export function UsageBars({ days }: { days: { date: string; count: number; errors: number }[] }) {
    const max = Math.max(1, ...days.map((d) => d.count));
    return (
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 140 }}>
            {days.map((d) => {
                const okHeight = ((d.count - d.errors) / max) * 100;
                const errHeight = (d.errors / max) * 100;
                return (
                    <div
                        key={d.date}
                        title={`${d.date}: ${d.count} request${d.count === 1 ? '' : 's'}${
                            d.errors ? `, ${d.errors} failed` : ''
                        }`}
                        style={{
                            flex: 1,
                            minWidth: 4,
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'flex-end',
                            gap: 1,
                        }}
                    >
                        {errHeight > 0 && (
                            <div
                                style={{
                                    height: `${errHeight}%`,
                                    background: COLORS.red,
                                    borderRadius: '3px 3px 0 0',
                                    opacity: 0.75,
                                }}
                            />
                        )}
                        <div
                            style={{
                                height: `${okHeight}%`,
                                background: COLORS.green,
                                borderRadius: errHeight > 0 ? 0 : '3px 3px 0 0',
                                minHeight: d.count > 0 ? 2 : 0,
                            }}
                        />
                    </div>
                );
            })}
        </div>
    );
}

export function QuotaBar({ used, limit }: { used: number; limit: number }) {
    const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
    const tone = pct >= 90 ? COLORS.red : pct >= 70 ? COLORS.gold : COLORS.green;
    return (
        <div>
            <div
                style={{
                    height: 8,
                    borderRadius: 6,
                    background: 'rgba(255,255,255,0.06)',
                    overflow: 'hidden',
                }}
            >
                <div style={{ width: `${pct}%`, height: '100%', background: tone, borderRadius: 6 }} />
            </div>
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    marginTop: 8,
                    fontSize: '0.8rem',
                    color: COLORS.grey,
                    fontFamily: MONO_STACK,
                }}
            >
                <span>
                    {used.toLocaleString('en-GB')} / {limit.toLocaleString('en-GB')}
                </span>
                <span>{Math.round(pct)}%</span>
            </div>
        </div>
    );
}
