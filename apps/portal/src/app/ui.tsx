// src/app/ui.tsx
//
// Presentational primitives. No hooks and no event handlers, so these stay
// usable from Server Components — anything interactive lives in its own
// 'use client' file next to the page that needs it.
//
// Styling is entirely class-based (see globals.css). These components exist to
// name the patterns, not to hold style values.

import type { ReactNode } from 'react';

export function Card({
    children,
    title,
    hint,
    variant,
    flush = false,
}: {
    children: ReactNode;
    title?: ReactNode;
    hint?: ReactNode;
    variant?: 'accent' | 'danger';
    flush?: boolean;
}) {
    const cls = [
        'card',
        flush ? 'card--flush' : '',
        variant === 'accent' ? 'card--accent' : '',
        variant === 'danger' ? 'card--danger' : '',
    ]
        .filter(Boolean)
        .join(' ');

    return (
        <section className={cls}>
            {title && (
                <header className={flush ? 'card--pad-head card__head' : 'card__head'}>
                    <h2 className="card__title">{title}</h2>
                    {hint && <p className="card__hint">{hint}</p>}
                </header>
            )}
            {children}
        </section>
    );
}

export function PageHead({
    title,
    sub,
    actions,
}: {
    title: string;
    sub?: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <div className="page-head">
            <div>
                <h1 className="page-title">{title}</h1>
                {sub && <p className="page-sub">{sub}</p>}
            </div>
            {actions}
        </div>
    );
}

type Tone = 'accent' | 'warn' | 'danger' | 'muted';

export function StatTile({
    label,
    value,
    sub,
    tone = 'muted',
}: {
    label: string;
    value: string;
    sub?: ReactNode;
    tone?: Tone;
}) {
    return (
        <div className="stat">
            <div className="stat__label">{label}</div>
            <div className={`stat__value stat__value--${tone}`}>{value}</div>
            {sub && <div className="stat__sub">{sub}</div>}
        </div>
    );
}

export function Badge({
    children,
    tone = 'neutral',
    dot = false,
}: {
    children: ReactNode;
    tone?: 'neutral' | 'good' | 'warn' | 'bad';
    dot?: boolean;
}) {
    return (
        <span className={`badge badge--${tone}`}>
            {dot && <span className="badge__dot" />}
            {children}
        </span>
    );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
    return (
        <div className="empty">
            <p className="empty__title">{title}</p>
            <p className="empty__body">{body}</p>
            {action && <div style={{ marginTop: 18 }}>{action}</div>}
        </div>
    );
}

/**
 * Daily request volume. Plain divs rather than a charting library — one metric
 * at one granularity does not justify the bundle, and this way the bars inherit
 * the design tokens for free.
 */
export function UsageBars({ days }: { days: { date: string; count: number; errors: number }[] }) {
    const max = Math.max(1, ...days.map((d) => d.count));

    return (
        <>
            <div className="bars">
                {days.map((d) => {
                    const ok = d.count - d.errors;
                    return (
                        <div
                            key={d.date}
                            className="bar"
                            title={`${d.date}: ${d.count} request${d.count === 1 ? '' : 's'}${
                                d.errors ? `, ${d.errors} failed` : ''
                            }`}
                        >
                            {d.errors > 0 && (
                                <div className="bar__err" style={{ height: `${(d.errors / max) * 100}%` }} />
                            )}
                            {ok > 0 && (
                                <div
                                    className="bar__ok"
                                    style={{ height: `max(2px, ${(ok / max) * 100}%)` }}
                                />
                            )}
                            {d.count === 0 && <div className="bar__empty" />}
                        </div>
                    );
                })}
            </div>
            <div className="axis">
                <span>{days[0]?.date}</span>
                <span>{days[days.length - 1]?.date}</span>
            </div>
        </>
    );
}

export function QuotaBar({ used, limit }: { used: number; limit: number }) {
    const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
    const tone = pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'accent';

    return (
        <div>
            <div
                className="meter"
                role="meter"
                aria-valuenow={used}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-label="Monthly quota used"
            >
                <div
                    className={`meter__fill${tone === 'accent' ? '' : ` meter__fill--${tone}`}`}
                    style={{ width: `${pct}%` }}
                />
            </div>
            <div className="meter__legend">
                <span>
                    {used.toLocaleString('en-GB')} / {limit.toLocaleString('en-GB')}
                </span>
                <span>{Math.round(pct)}%</span>
            </div>
        </div>
    );
}
