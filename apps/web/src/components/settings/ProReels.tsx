'use client';

// src/components/settings/ProReels.tsx
//
// Settings → Plan on Pro: the month's hand reels and how many are used, from
// the backend (lib/usage.ts). Nothing shows until it answers, if it can't, or
// while Pro has no reel cap.

import { left, useUsage } from '@/lib/usage';
import { Icon } from '@/components/ui/Icon';
import s from './Settings.module.css';

export function ProReels() {
    const usage = useUsage(true);
    const l = usage?.plan === 'pro' ? usage.limits.reel : null;
    if (!l || l.limit == null) return null;
    return (
        <div className={s.row}>
            <span className={s.rowIcon}><Icon name="film" /></span>
            <div className={s.rowText}>
                <span className={s.rowTitle}>{l.limit} hand reels a month</span>
                <span className={s.rowSub}>{Math.min(l.used, l.limit)} of {l.limit} used this month. More on the 1st.</span>
            </div>
            {left(l) === 0 ? <span className="badge amber">Used up</span> : null}
        </div>
    );
}
