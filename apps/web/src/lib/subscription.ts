// src/lib/subscription.ts
//
// Whether a signed-in user has Poker Creator Pro, and the details Settings and
// the plan banners show. The subscription is sold in the App Store and Google
// Play (apps/mobile/services/purchases.ts) and, once Web Billing is set up, on
// the web — all through RevenueCat, whose app user id IS the Supabase user id.
// So one REST call answers for every store; see README.md → "One subscription
// on the web and in the app".

import 'server-only';
import { cache } from 'react';
import { isDemo } from './demo';

/** Must match the entitlement's identifier in RevenueCat (apps/mobile/services/purchases.ts). */
export const ENTITLEMENT_ID = 'chips_story_pro';

export type SubscriptionStatus = 'active' | 'inactive' | 'error';
export type Store = 'web' | 'app_store' | 'play_store' | 'promotional' | 'unknown';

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
interface RCSubscription { period_type?: string; store?: string; unsubscribe_detected_at?: string | null; billing_issues_detected_at?: string | null; expires_date?: string | null }

const INACTIVE: Plan = { status: 'inactive', name: 'Free', period: null, trial: false, store: 'unknown', expiresAt: null, willRenew: false, billingIssue: false, managementUrl: null };

function storeOf(raw: string | undefined): Store {
    if (raw === 'app_store' || raw === 'mac_app_store') return 'app_store';
    if (raw === 'play_store') return 'play_store';
    if (raw === 'rc_billing' || raw === 'stripe') return 'web';
    if (raw === 'promotional') return 'promotional';
    return 'unknown';
}

/** The user's plan, once per request. */
export const getPlan = cache(async (userId: string): Promise<Plan> => {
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
        const ent = sub?.entitlements?.[ENTITLEMENT_ID];
        if (!ent) return INACTIVE;
        const ends = [ent.expires_date, ent.grace_period_expires_date].filter((d): d is string => !!d).map((d) => new Date(d).getTime());
        const active = ent.expires_date === null || Math.max(...ends) > Date.now();
        const product = ent.product_identifier ?? '';
        const s = sub?.subscriptions?.[product];
        const period = /year|annual/i.test(product) ? 'yearly' : /month/i.test(product) ? 'monthly' : null;
        return {
            status: active ? 'active' : 'inactive',
            name: period === 'yearly' ? 'Pro · Yearly' : period === 'monthly' ? 'Pro · Monthly' : 'Pro',
            period,
            trial: s?.period_type === 'trial',
            store: storeOf(s?.store),
            expiresAt: ent.expires_date,
            willRenew: !!s && !s.unsubscribe_detected_at && s.period_type !== 'promotional',
            billingIssue: !!s?.billing_issues_detected_at,
            managementUrl: sub?.management_url ?? null,
        };
    } catch (e) {
        console.warn('[subscription] Could not reach RevenueCat:', e);
        return { ...INACTIVE, status: 'error' };
    }
});

export async function getSubscriptionStatus(userId: string): Promise<SubscriptionStatus> {
    return (await getPlan(userId)).status;
}

/** Days left until `iso`, rounded up; 0 once it has passed. */
export function daysUntil(iso: string | null): number | null {
    if (!iso) return null;
    return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}
