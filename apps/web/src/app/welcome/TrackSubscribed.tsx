'use client';

// src/app/welcome/TrackSubscribed.tsx
//
// Counts the Subscribed event (lib/analytics.ts) when the welcome page finds
// Pro on, once per tab: a refresh, or Back from the studio, doesn't count again.

import { useEffect } from 'react';
import { track, type AnalyticsEvents } from '@/lib/analytics';

const KEY = 'pc-subscribed-tracked';

export function TrackSubscribed(props: AnalyticsEvents['Subscribed']) {
    const { plan, trial } = props;
    useEffect(() => {
        try {
            if (sessionStorage.getItem(KEY)) return;
            sessionStorage.setItem(KEY, '1');
        } catch {
            // No storage (a private window): count it anyway.
        }
        track('Subscribed', { plan, trial });
    }, [plan, trial]);
    return null;
}
