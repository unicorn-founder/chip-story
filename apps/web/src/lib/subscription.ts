// src/lib/subscription.ts
//
// Whether a signed-in user has Poker Creator Pro, and the details Settings and
// the plan banners show. The subscription is sold in the App Store and Google
// Play (apps/mobile/services/purchases.ts) and, once Web Billing is set up, on
// the web — all through RevenueCat, whose app user id IS the Supabase user id.
// So one REST call answers for every store; see README.md → "One subscription
// on the web and in the app".
//
// The web counts only a subscription someone paid for (web checkout, App Store
// or Play). The free lifetime grant accounts made before 2026-11-14 got for the
// phone (supabase/app/functions/grant-launch-pro, a RevenueCat promotional
// entitlement) does not count: on the web, Pro is paid. The one exception is the
// team: user ids in TEAM_PRO_USER_IDS are Pro without paying, here and in the
// backend (apps/backend/src/app/lib/plan.ts reads the same variable).
//
// Everyone signed in gets into the studio. Without a paid subscription that's
// the Free plan ('inactive'): one free export with the watermark, a couple of
// reads, and the limits the backend enforces (apps/backend, x-pc-client: web);
// the web shows them (lib/usage.ts) and offers Pro (/checkout).

import 'server-only';
import { cache } from 'react';
import { isDemo } from './demo';

/** Must match the entitlement's identifier in RevenueCat (apps/mobile/services/purchases.ts). */
export const ENTITLEMENT_ID = 'chips_story_pro';

export type SubscriptionStatus = 'active' | 'inactive' | 'error';
export type Store = 'web' | 'app_store' | 'play_store' | 'promotional' | 'team' | 'unknown';

export interface Plan {
    status: SubscriptionStatus;
    /** "Pro · Yearly", "Pro · Monthly", or "Pro" when the product is not one we sell. */
    name: string;
    period: 'yearly' | 'monthly' | null;
    trial: boolean;
    store: Store;
    /** When it renews or ends; null for a lifetime or promotional grant without an end. */
    expiresAt: string | null;
    willRenew: boolean;
    billingIssue: boolean;
    /** RevenueCat's link to manage it where it was bought (App Store, Play, or Web Billing). */
    managementUrl: string | null;
}

interface RCEntitlement { expires_date: string | null; grace_period_expires_date?: string | null; product_identifier?: string }
interface RCSubscription { period_type?: string; store?: string; unsubscribe_detected_at?: string | null; billing_issues_detected_at?: string | null; expires_date?: string | null; grace_period_expires_date?: string | null; refunded_at?: string | null }

/** The Free plan, as for anyone without a paid subscription (and every guest: lib/session.ts never asks RevenueCat about one). */
export const INACTIVE: Plan = { status: 'inactive', name: 'Free', period: null, trial: false, store: 'unknown', expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null };
const TEAM: Plan = { status: 'active', name: 'Pro', period: null, trial: false, store: 'team', expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null };

/** Whether `userId` is in TEAM_PRO_USER_IDS (Supabase user ids, separated by commas or spaces). */
export function onTeam(userId: string): boolean {
    return !!userId && (process.env.TEAM_PRO_USER_IDS ?? '').split(/[\s,]+/).includes(userId);
}

function storeOf(raw: string | undefined): Store {
    if (raw === 'app_store' || raw === 'mac_app_store') return 'app_store';
    if (raw === 'play_store') return 'play_store';
    if (raw === 'rc_billing' || raw === 'stripe') return 'web';
    if (raw === 'promotional') return 'promotional';
    return 'unknown';
}

/** The user's plan, once per request. */
export const getPlan = cache(async (userId: string): Promise<Plan> => {
    if (onTeam(userId)) return TEAM;
    const key = process.env.REVENUECAT_SECRET_API_KEY?.trim();
    // Same rule as the mobile app without a RevenueCat key: development lets a
    // signed-in user in (as a yearly trial, so every screen has something to
    // show), a production build lets nobody in. Demo mode never asks
    // RevenueCat: its user isn't a customer, and the lookup would create one.
    if (!key || isDemo()) {
        if (process.env.NODE_ENV !== 'development') return INACTIVE;
        const in7 = new Date(Date.now() + 7 * 86_400_000).toISOString();
        return { status: 'active', name: 'Pro · Yearly', period: 'yearly', trial: true, store: 'web', expiresAt: in7, willRenew: true, billingIssue: false, managementUrl: null };
    }

    try {
        const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
            headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
            // A purchase on the phone shows up here within a minute; that lag is
            // fine and spares RevenueCat a call on every navigation.
            next: { revalidate: 60 },
        });
        if (!res.ok) {
            console.warn(`[subscription] RevenueCat returned ${res.status} for ${userId}`);
            return { ...INACTIVE, status: 'error' };
        }
        const body = (await res.json()) as { subscriber?: { entitlements?: Record<string, RCEntitlement>; subscriptions?: Record<string, RCSubscription>; management_url?: string | null } };
        const sub = body.subscriber;
        if (!sub?.entitlements?.[ENTITLEMENT_ID]) return INACTIVE;
        // The paid subscription that runs longest, still running (or in its grace
        // period) and not refunded; a promotional grant never counts here.
        const now = Date.now();
        const endOf = (x: RCSubscription) => (x.expires_date == null ? Infinity : Math.max(...[x.expires_date, x.grace_period_expires_date].filter((d): d is string => !!d).map((d) => new Date(d).getTime())));
        const paid = Object.entries(sub.subscriptions ?? {})
            .filter(([, x]) => x.store !== 'promotional' && x.period_type !== 'promotional' && !x.refunded_at && endOf(x) > now)
            .sort(([, a], [, b]) => endOf(b) - endOf(a))[0];
        if (!paid) return INACTIVE;
        const [product, s] = paid;
        const period = /year|annual/i.test(product) ? 'yearly' : /month/i.test(product) ? 'monthly' : null;
        return {
            status: 'active',
            name: period === 'yearly' ? 'Pro · Yearly' : period === 'monthly' ? 'Pro · Monthly' : 'Pro',
            period,
            trial: s.period_type === 'trial',
            store: storeOf(s.store),
            expiresAt: s.expires_date ?? null,
            willRenew: !s.unsubscribe_detected_at,
            billingIssue: !!s.billing_issues_detected_at,
            managementUrl: sub?.management_url ?? null,
        };
    } catch (e) {
        console.warn('[subscription] Could not reach RevenueCat:', e);
        return { ...INACTIVE, status: 'error' };
    }
});

/**
 * Whether the UI treats this plan as Pro. 'error' (RevenueCat couldn't be
 * asked) is Free here, so an outage never locks anyone out: they get in and
 * see Free, the backend still applies whatever it knows, and Pro shows again
 * once the check goes through (getPlan keeps an answer for a minute).
 */
export function isPro(plan: Plan | null | undefined): boolean {
    return plan?.status === 'active';
}

export async function getSubscriptionStatus(userId: string): Promise<SubscriptionStatus> {
    return (await getPlan(userId)).status;
}

/** Days left until `iso`, rounded up; 0 once it has passed. */
export function daysUntil(iso: string | null): number | null {
    if (!iso) return null;
    return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}
