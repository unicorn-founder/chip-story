// src/app/checkout/page.tsx
//
// Get Pro on the web (Figma "Web · Checkout" 238:857, "trial already used"
// 249:3277): the upgrade from the Free plan. Every "Go Pro" in the studio comes
// here (components/ui/Upgrade.tsx); "Not now" goes back, since Free keeps
// working. ?error=check_failed, or a plan RevenueCat couldn't be asked about,
// adds a notice that the studio runs as Free until the check goes through.
//
// Payment is RevenueCat Web Billing through Web Purchase Links: hosted checkout
// pages made in the RevenueCat dashboard, one per plan
// (NEXT_PUBLIC_RC_PURCHASE_LINK_YEARLY / _MONTHLY). The card form, a declined
// card and "confirming with your bank" all happen on that page; its success
// redirect should be https://app.pokercreator.ai/welcome. Without the links the
// button stays off and we point people at the iPhone app, whose purchase works
// here too (same RevenueCat app user id).
//
// Inside TikTok or Instagram the payment card adds a line: Apple Pay and
// Google Pay don't run in an app's web view, so it's card there, or the way out
// to the real browser (components/auth/InAppNotice.tsx). Demo mode (lib/demo.ts)
// shows the page even though its user has Pro, so it can be checked in a
// browser, and never asks RevenueCat about the demo user.
//
// A partner's discount code comes as a link, /checkout?code=POKERBASE (or from
// the cookie src/proxy.ts keeps it in across sign-up). A code it knows
// (revenuecat.ts) picks its plan, swaps the free-week copy for its free months,
// and rides along on that plan's purchase link, so RevenueCat's page opens with
// it applied. On an account that already had a subscription the code won't
// apply, so the page says so and shows the usual offer.

import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getViewer, getViewerPlan } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { inAppFromRequest } from '@/components/auth/in-app-server';
import { Banner } from '@/components/ui/primitives';
import { FlowHeader } from '@/components/auth/FlowHeader';
import { CODE_COOKIE } from '@/lib/checkout-code';
import { Checkout, type CheckoutDates } from './Checkout';
import { freeMonthsCode, purchaseLink, subscriberFacts, trialDays } from './revenuecat';
import s from './checkout.module.css';

export const metadata: Metadata = { title: 'Go Pro' };

const fmt = (d: Date, year = true) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function datesFrom(trial: number | null, freeMonths: number): CheckoutDates {
    const now = new Date();
    const day = 86_400_000;
    const trialEnd = new Date(now.getTime() + (trial ?? 0) * day);
    const inYear = new Date(now);
    inYear.setFullYear(now.getFullYear() + 1);
    const inMonth = new Date(now);
    inMonth.setMonth(now.getMonth() + 1);
    const freeEnd = new Date(now);
    freeEnd.setMonth(now.getMonth() + freeMonths);
    return {
        trialEnd: fmt(trialEnd),
        trialEndShort: fmt(trialEnd, false),
        renew: { yearly: fmt(inYear), monthly: fmt(inMonth) },
        freeEnd: fmt(freeEnd),
        freeEndShort: fmt(freeEnd, false),
    };
}

export default async function CheckoutPage({ searchParams }: PageProps<'/checkout'>) {
    const params = await searchParams;
    const known = freeMonthsCode(one(params.code) ?? (await cookies()).get(CODE_COOKIE)?.value);
    const viewer = await getViewer();
    if (!viewer) redirect(`/login?next=${encodeURIComponent(known ? `/checkout?code=${known.code}` : '/checkout')}`);
    const plan = (await getViewerPlan())!;
    if (plan.status === 'active' && !isDemo()) redirect('/');

    const { error, inapp } = params;
    const facts = isDemo() ? null : await subscriberFacts(viewer.id);
    const inApp = await inAppFromRequest(inapp);
    const offered = trialDays();
    const trialUsed = !!offered && !!facts?.hadSubscription;
    // A code is for new subscribers (its RevenueCat eligibility), so an account
    // that paid before gets the usual page and a word about why.
    const code = known && !facts?.hadSubscription ? known : null;

    return (
        <div className={s.page}>
            <FlowHeader current={2} email={viewer.email} />
            {facts?.activeNow ? (
                <main className={s.done}>
                    <Banner
                        kind="success"
                        title="You have Pro"
                        action={<Link className="btn btn-secondary btn-s" href="/">Open the studio</Link>}
                    >
                        It can take a minute to switch on everywhere. If the studio still shows Free, wait a moment and refresh.
                    </Banner>
                </main>
            ) : (
                <main className={s.main}>
                    {error === 'check_failed' || plan.status === 'error' ? (
                        <div className={s.notice}>
                            <Banner
                                kind="error"
                                title="We couldn’t check your subscription"
                                action={<Link className="btn btn-secondary btn-s" href="/">Back to the studio</Link>}
                            >
                                If you already have Pro, it shows up as soon as the check goes through. Until then the studio runs on Free.
                            </Banner>
                        </div>
                    ) : null}
                    {known && !code ? (
                        <div className={s.notice}>
                            <Banner kind="info" title={`${known.code} is for new subscribers`}>
                                This account has had Pro before, so the code doesn’t apply here. The plans below are the usual ones.
                            </Banner>
                        </div>
                    ) : null}
                    <Checkout
                        trialDays={trialUsed ? null : offered}
                        trialUsed={trialUsed ? offered : null}
                        code={code}
                        links={{
                            yearly: purchaseLink(process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_YEARLY, viewer.id, code?.plan === 'yearly' ? code.code : undefined),
                            monthly: purchaseLink(process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_MONTHLY, viewer.id, code?.plan === 'monthly' ? code.code : undefined),
                        }}
                        dates={datesFrom(trialUsed ? null : offered, code?.months ?? 0)}
                        inApp={inApp}
                    />
                    <Link href="/" className="link" style={{ fontSize: 14 }}>Not now, back to the studio</Link>
                </main>
            )}
        </div>
    );
}
