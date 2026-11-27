'use client';

// src/lib/usage.ts
//
// What a Free account has left, from the backend (POST /api/usage through the
// proxy). The backend counts and enforces every limit; the web only shows them:
// the sidebar's plan card, the export dialog (is the one free export used?),
// Settings → Plan, and the upload's check before a clip goes up. Pro accounts
// and demo mode never ask: nothing is limited there. A guest (app/try) is on
// the backend's 'guest' plan: one read, no export, a few Ask messages.
//
// One answer is kept for 30 s and shared by everything on the page, so the
// sidebar and the export dialog opening together make one call; forgetUsage()
// drops it after something that used an allowance (an export).

import { useEffect, useState } from 'react';
import { callBackend } from './backend';

export type LimitKey = 'reel' | 'export' | 'ask' | 'drawing' | 'style';

export interface Limit {
    used: number;
    /** null: unlimited. */
    limit: number | null;
    per: 'day' | 'month' | 'ever';
}

export interface Usage {
    plan: 'free' | 'pro' | 'guest';
    limits: Record<LimitKey, Limit>;
}

/**
 * The Free web plan's limits as the backend sets them, for showing the plan
 * before (or without) its answer. The backend's numbers replace these the
 * moment they arrive, and only the backend enforces anything.
 */
export const FREE_LIMITS: Record<LimitKey, Limit> = {
    reel: { used: 0, limit: 2, per: 'ever' },
    export: { used: 0, limit: 1, per: 'ever' },
    ask: { used: 0, limit: 15, per: 'day' },
    drawing: { used: 0, limit: 2, per: 'ever' },
    style: { used: 0, limit: 0, per: 'ever' },
};

/** The order the plan's limits are listed in. */
export const LIMIT_ORDER: LimitKey[] = ['export', 'reel', 'ask', 'drawing', 'style'];

const KEEP_MS = 30_000;
let kept: { at: number; usage: Promise<Usage | null> } | null = null;

/** The account's usage, or null when the backend couldn't say (the UI then shows the plan without numbers). */
export function fetchUsage(): Promise<Usage | null> {
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.usage;
    const usage = callBackend<Usage>('usage', {})
        .then((u) => (u && (u.plan === 'free' || u.plan === 'pro' || u.plan === 'guest') && u.limits ? u : null))
        .catch(() => null);
    kept = { at: Date.now(), usage };
    // A failed answer isn't kept: the next caller asks again.
    void usage.then((u) => { if (!u && kept?.usage === usage) kept = null; });
    return usage;
}

export function forgetUsage() {
    kept = null;
}

/** What's left of one limit; Infinity when it has none. */
export function left(l: Limit | undefined): number {
    if (!l || l.limit == null) return Infinity;
    return Math.max(0, l.limit - l.used);
}

/** Whether a Free account (or a guest) has used up `key` (false while unknown). */
export function usedUp(u: Usage | null, key: LimitKey): boolean {
    return !!u && u.plan !== 'pro' && left(u.limits[key]) === 0;
}

/** "2 hand reads", "15 Ask messages a day": a limit in words, for the plan's list. */
export function limitText(key: LimitKey, l: Limit): string {
    const n = l.limit;
    const per = l.per === 'day' ? ' a day' : l.per === 'month' ? ' a month' : '';
    const noun: Record<LimitKey, [string, string]> = {
        reel: ['hand read', 'hand reads'],
        export: ['export', 'exports'],
        ask: ['Ask message', 'Ask messages'],
        drawing: ['drawing or animated background', 'drawings or animated backgrounds'],
        style: ['new style kit', 'new style kits'],
    };
    if (n == null) return `Unlimited ${noun[key][1]}`;
    if (n === 0) return `No ${noun[key][1]}`;
    return `${n} ${noun[key][n === 1 ? 0 : 1]}${per}`;
}

/**
 * The usage, fetched once on mount when `enabled` (a Free account), and again
 * whenever `refreshKey` changes (the export dialog opening).
 */
export function useUsage(enabled: boolean, refreshKey: unknown = 0): Usage | null {
    const [usage, setUsage] = useState<Usage | null>(null);
    useEffect(() => {
        if (!enabled) return;
        let gone = false;
        void fetchUsage().then((u) => { if (!gone) setUsage(u); });
        return () => { gone = true; };
    }, [enabled, refreshKey]);
    return enabled ? usage : null;
}
