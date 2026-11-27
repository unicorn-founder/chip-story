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
        type Sub = { store?: string; period_type?: string; expires_date?: string | null; grace_period_expires_date?: string | null; refunded_at?: string | null };
        const body = (await res.json()) as { subscriber?: { subscriptions?: Record<string, Sub> } };
        // Only what someone paid for counts, as in lib/subscription.ts: the free launch
        // grant every account gets for the phone (a promotional subscription) is neither
        // Pro on the web nor a used-up trial.
        const paid = Object.values(body.subscriber?.subscriptions ?? {}).filter((x) => x.store !== 'promotional' && x.period_type !== 'promotional');
        const now = Date.now();
        const live = (x: Sub) => !x.refunded_at && (x.expires_date == null || [x.expires_date, x.grace_period_expires_date].some((d) => !!d && new Date(d).getTime() > now));
        return { hadSubscription: paid.length > 0, activeNow: paid.some(live) };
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
export function purchaseLink(base: string | undefined, userId: string, discountCode?: string): string | null {
    const link = base?.trim();
    if (!link) return null;
    try {
        const url = new URL(link);
        url.pathname = `${url.pathname.replace(/\/+$/, '')}/${encodeURIComponent(userId)}`;
        // RevenueCat applies it on its page; the link has "Allow discount codes" on.
        if (discountCode) url.searchParams.set('discount_code', discountCode);
        return url.toString();
    } catch {
        console.warn('[checkout] A NEXT_PUBLIC_RC_PURCHASE_LINK_* value is not a URL');
        return null;
    }
}

/**
 * The free trial on the Yearly web plan, in days: only Yearly has one, Monthly
 * starts paid. The Yearly Web Billing product in the default offering,
 * poker_creator_pro_yearly_v3, carries a 7-day trial (P1W). RevenueCat's
 * checkout applies it; this only says so, so it changes with that product
 * (0: none). The Monthly one, poker_creator_pro_monthly_v4 (since 2026-11-27;
 * v3 had a week too), has no trial, and the page says so.
 * It used to come from NEXT_PUBLIC_RC_TRIAL_DAYS, which still said 30 after the
 * products moved to a week.
 */
const TRIAL_DAYS = 7;

/** The trial checkout offers on Yearly, or null when it has none. */
export function trialDays(): number | null {
    return TRIAL_DAYS > 0 ? TRIAL_DAYS : null;
}

/**
 * A promo code checkout knows: free months on one plan. Someone types it into
 * checkout's promo code field (Checkout.tsx → actions.ts applyPromoCode), and
 * it rides on that plan's purchase link to RevenueCat. RevenueCat decides, as
 * with the trial; this only says so, so each entry changes with its RevenueCat
 * Billing discount (Product catalog → Web discounts). A code applies instead of
 * the free trial, and only to someone who never had a subscription. The list
 * stays on the server: the page never learns a code it wasn't given.
 */
export interface FreeMonthsCode {
    code: string;
    plan: 'yearly' | 'monthly';
    months: number;
    /** Who the code comes from, as the page names it: "your Pokerbase ELITE code". */
    from: string;
}

const CODES: Record<string, Omit<FreeMonthsCode, 'code'>> = {
    // pokerbase-elite-6m: 100% off the monthly plan for 6 months, for buyers of the
    // Pokerbase ELITE bundle (Black Friday 2026). Its card still has to be added.
    POKERBASE: { plan: 'monthly', months: 6, from: 'Pokerbase ELITE' },
};

/** What a code can look like (RevenueCat's own rule for discount codes). */
const CODE_SHAPE = /^[A-Za-z0-9_]{1,40}$/;

/** The known code `raw` names (codes are case-insensitive), or null. */
export function freeMonthsCode(raw: string | null | undefined): FreeMonthsCode | null {
    if (!raw || !CODE_SHAPE.test(raw)) return null;
    const code = raw.toUpperCase();
    const known = CODES[code];
    return known ? { code, ...known } : null;
}
