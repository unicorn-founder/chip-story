// src/app/checkout/revenuecat.ts
//
// Two things checkout needs that lib/subscription.ts's Plan doesn't say, read
// fresh from RevenueCat (no cache — getPlan's copy can be up to a minute old):
//
//   - hadSubscription: any earlier subscription, in any store. We treat that as
//     the free trial having been used and say so ("Your free week was used"),
//     rather than promise a trial RevenueCat's page may not offer. The copy
//     predicts; RevenueCat's checkout decides.
//   - activeNow: Pro is on right now although getPlan's cached answer says
//     not yet — someone who just paid and was bounced back here by the Studio.
//
// The purchase links themselves are Web Purchase Links made in the RevenueCat
// dashboard (Web Billing): https://pay.rev.cat/<token>/<app user id>. Our app
// user id IS the Supabase user id, as in the mobile app, so a web purchase
// unlocks the phone too.

import 'server-only';
import { ENTITLEMENT_ID } from '@/lib/subscription';

export interface SubscriberFacts { hadSubscription: boolean; activeNow: boolean }

export async function subscriberFacts(userId: string): Promise<SubscriberFacts | null> {
    const key = process.env.REVENUECAT_SECRET_API_KEY?.trim();
    if (!key) return null;
    try {
        const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
            headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
            cache: 'no-store',
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { subscriber?: { entitlements?: Record<string, { expires_date: string | null }>; subscriptions?: Record<string, unknown> } };
        const ent = body.subscriber?.entitlements?.[ENTITLEMENT_ID];
        return {
            hadSubscription: Object.keys(body.subscriber?.subscriptions ?? {}).length > 0 || !!ent,
            activeNow: !!ent && (ent.expires_date === null || new Date(ent.expires_date).getTime() > Date.now()),
        };
    } catch {
        return null;
    }
}

/**
 * The Web Purchase Link for a plan with the user's app user id appended (URL-
 * encoded, as RevenueCat asks), or null when that link isn't configured. The id
 * is a path segment, so a query on the configured link — `?package_id=…`, which
 * skips RevenueCat's plan picker — stays after it: one offering's link serves
 * both plans.
 */
export function purchaseLink(base: string | undefined, userId: string): string | null {
    const link = base?.trim();
    if (!link) return null;
    try {
        const url = new URL(link);
        url.pathname = `${url.pathname.replace(/\/+$/, '')}/${encodeURIComponent(userId)}`;
        return url.toString();
    } catch {
        console.warn('[checkout] A NEXT_PUBLIC_RC_PURCHASE_LINK_* value is not a URL');
        return null;
    }
}

/** NEXT_PUBLIC_RC_TRIAL_DAYS as a positive whole number of days, else null (no trial). */
export function trialDays(): number | null {
    const n = Number.parseInt(process.env.NEXT_PUBLIC_RC_TRIAL_DAYS ?? '', 10);
    return Number.isFinite(n) && n > 0 ? n : null;
}
