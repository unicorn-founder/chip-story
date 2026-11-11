'use client';

// src/components/settings/FreeLimits.tsx
//
// Settings → Plan on the Free plan: each limit and how much of it is used,
// from the backend (lib/usage.ts). Until it answers, or if it can't, the
// plan's limits show without the counts.

import { FREE_LIMITS, LIMIT_ORDER, left, limitText, useUsage } from '@/lib/usage';
import { Icon } from '@/components/ui/Icon';
import s from './Settings.module.css';

const ICON = { reel: 'film', export: 'download', ask: 'sparkles', drawing: 'image', style: 'palette' } as const;

export function FreeLimits() {
    const usage = useUsage(true);
    const limits = usage?.plan === 'free' ? usage.limits : FREE_LIMITS;
    return (
        <>
            {LIMIT_ORDER.map((key) => {
                const l = limits[key] ?? FREE_LIMITS[key];
                const out = !!usage && l.limit != null && l.limit > 0 && left(l) === 0;
                const count = !usage || l.limit == null || l.limit === 0 ? null
                    : `${Math.min(l.used, l.limit)} of ${l.limit} used${l.per === 'day' ? ' today' : l.per === 'month' ? ' this month' : ''}`;
                return (
                    <div key={key} className={s.row}>
                        <span className={s.rowIcon}><Icon name={ICON[key]} /></span>
                        <div className={s.rowText}>
                            <span className={s.rowTitle}>{limitText(key, l)}{key === 'export' ? ', with the watermark' : ''}</span>
                            <span className={s.rowSub}>{l.limit === 0 ? 'Pro only' : count ?? (l.per === 'ever' ? 'For the life of the account' : 'Starts again each day')}</span>
                        </div>
                        {out ? <span className="badge amber">Used up</span> : null}
                    </div>
                );
            })}
        </>
    );
}
