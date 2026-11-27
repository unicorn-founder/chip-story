'use server';

// src/app/checkout/actions.ts
//
// Checkout's promo code field (Checkout.tsx). The code is checked here, on the
// server, against the codes we know (revenuecat.ts CODES), so the page never
// learns one it wasn't given: someone from Pokerbase types theirs, everyone
// else pays the full price and sees nothing. A good code comes back with its
// plan's purchase link carrying it (RevenueCat's page opens with it applied)
// and the date its free months end.

import { getViewer } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { freeMonthsCode, purchaseLink, subscriberFacts, type FreeMonthsCode } from './revenuecat';
import { freeUntil } from './dates';

export type PromoResult =
    | { ok: true; code: FreeMonthsCode; link: string | null; freeEnd: string; freeEndShort: string }
    | { ok: false; error: string };

export async function applyPromoCode(raw: string): Promise<PromoResult> {
    const viewer = await getViewer();
    // Guests make their account before the plans (AccountStep), so this is a stale page.
    if (!viewer || viewer.guest) return { ok: false, error: 'Make your account first, then add the code.' };
    const code = freeMonthsCode(typeof raw === 'string' ? raw.trim() : null);
    if (!code) return { ok: false, error: 'That code isn’t valid. Check it and try again.' };
    // A code is for new subscribers (its RevenueCat eligibility).
    const facts = isDemo() ? null : await subscriberFacts(viewer.id);
    if (facts?.hadSubscription) return { ok: false, error: `${code.code} is for new subscribers, and this account has had Pro before.` };
    const base = code.plan === 'yearly' ? process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_YEARLY : process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_MONTHLY;
    const { end, short } = freeUntil(code.months);
    return { ok: true, code, link: purchaseLink(base, viewer.id, code.code), freeEnd: end, freeEndShort: short };
}
