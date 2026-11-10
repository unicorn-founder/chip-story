// src/app/checkout/page.tsx
//
// Get Pro on the web (Figma "Web · Checkout" 238:857, "trial already used"
// 249:3277). The Studio layout sends anyone signed in without Pro here, and
// with ?error=check_failed when RevenueCat couldn't be asked.
//
// Payment is RevenueCat Web Billing through Web Purchase Links: hosted checkout
// pages made in the RevenueCat dashboard, one per plan
// (NEXT_PUBLIC_RC_PURCHASE_LINK_YEARLY / _MONTHLY). The card form, a declined
// card and "confirming with your bank" all happen on that page; its success
// redirect should be https://app.pokercreator.ai/welcome. Without the links the
// button stays off and we point people at the iPhone app, whose purchase works
// here too (same RevenueCat app user id).

import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getViewer, getViewerPlan } from '@/lib/session';
import { Banner } from '@/components/ui/primitives';
import { FlowHeader } from '@/components/auth/FlowHeader';
import { Checkout, type CheckoutDates } from './Checkout';
import { purchaseLink, subscriberFacts, trialDays } from './revenuecat';
import s from './checkout.module.css';

export const metadata: Metadata = { title: 'Get Pro' };

const fmt = (d: Date, year = true) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });

function datesFrom(trial: number | null): CheckoutDates {
    const now = new Date();
    const day = 86_400_000;
    const trialEnd = new Date(now.getTime() + (trial ?? 0) * day);
    const remind = new Date(trialEnd.getTime() - 2 * day);
    const inYear = new Date(now);
    inYear.setFullYear(now.getFullYear() + 1);
    const inMonth = new Date(now);
    inMonth.setMonth(now.getMonth() + 1);
    return { trialEnd: fmt(trialEnd), trialEndShort: fmt(trialEnd, false), remindShort: fmt(remind, false), renew: { yearly: fmt(inYear), monthly: fmt(inMonth) } };
}

export default async function CheckoutPage({ searchParams }: PageProps<'/checkout'>) {
    const viewer = await getViewer();
    if (!viewer) redirect('/login?next=/checkout');
    const plan = (await getViewerPlan())!;
    if (plan.status === 'active') redirect('/');

    const { error } = await searchParams;
    const facts = await subscriberFacts(viewer.id);
    const offered = trialDays();
    const trialUsed = !!offered && !!facts?.hadSubscription;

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
                        It can take a minute to switch on everywhere. If the studio sends you back here, wait a moment and try again.
                    </Banner>
                </main>
            ) : (
                <main className={s.main}>
                    {error === 'check_failed' || plan.status === 'error' ? (
                        <div className={s.notice}>
                            <Banner
                                kind="error"
                                title="We couldn’t check your subscription"
                                action={<Link className="btn btn-secondary btn-s" href="/">Try again</Link>}
                            >
                                If you already have Pro, it shows up as soon as the check goes through.
                            </Banner>
                        </div>
                    ) : null}
                    <Checkout
                        trialDays={trialUsed ? null : offered}
                        trialUsed={trialUsed ? offered : null}
                        links={{
                            yearly: purchaseLink(process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_YEARLY, viewer.id),
                            monthly: purchaseLink(process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_MONTHLY, viewer.id),
                        }}
                        dates={datesFrom(trialUsed ? null : offered)}
                    />
                </main>
            )}
        </div>
    );
}
