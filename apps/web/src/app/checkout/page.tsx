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
// A guest (app/try: the Free plan, no account) comes here from every Go Pro.
// Pro comes with an account, so their first step is making it (AccountStep:
// the guest's own account made permanent, reels and all), and the page then
// reloads as the plans. A guest is never asked about in RevenueCat; they can't
// have paid. ?account_error= comes back from /auth/callback when an Apple ID or
// Google account was already someone's.
//
// Everyone sees the full price. Someone with a partner's promo code (Pokerbase
// ELITE buyers: POKERBASE) types it into the plans' "Have a promo code?" field,
// which checks it on the server (actions.ts), so no code is ever shown to
// anyone who didn't type it. A ?code= in the address is ignored.

import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getViewer, getViewerPlan } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { inAppFromRequest } from '@/components/auth/in-app-server';
import { Banner } from '@/components/ui/primitives';
import { FlowHeader } from '@/components/auth/FlowHeader';
import { Checkout } from './Checkout';
import { AccountStep } from './AccountStep';
import auth from '@/components/auth/auth.module.css';
import { purchaseLink, subscriberFacts, trialDays } from './revenuecat';
import { datesFrom } from './dates';
import s from './checkout.module.css';

export const metadata: Metadata = { title: 'Go Pro' };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** /auth/callback's ?account_error= when a guest's Apple or Google didn't link. */
const ACCOUNT_ERRORS: Record<string, string> = {
    identity_exists: 'That Apple ID or Google account already has a PokerCreator.ai account. Sign in with it instead — what you made without one won’t come along — or use your email here.',
    link_failed: 'That didn’t go through. Try again, or use your email.',
};

export default async function CheckoutPage({ searchParams }: PageProps<'/checkout'>) {
    const params = await searchParams;
    const viewer = await getViewer();
    if (!viewer) redirect('/login?next=/checkout');
    const plan = (await getViewerPlan())!;
    if (plan.status === 'active' && !isDemo()) redirect('/');

    const { error, inapp } = params;
    const inApp = await inAppFromRequest(inapp);

    if (viewer.guest) {
        const accountError = one(params.account_error);
        return (
            <div className={s.page}>
                <FlowHeader current={1} email="" />
                <main className={s.main}>
                    <div className={auth.form}>
                        <AccountStep
                            next="/checkout"
                            initialError={accountError ? (ACCOUNT_ERRORS[accountError] ?? ACCOUNT_ERRORS.link_failed) : null}
                            inApp={inApp}
                        />
                    </div>
                    <Link href="/" className="link" style={{ fontSize: 14 }}>Not now, back to the studio</Link>
                </main>
            </div>
        );
    }

    const facts = isDemo() ? null : await subscriberFacts(viewer.id);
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
                    <Checkout
                        trialDays={trialUsed ? null : offered}
                        trialUsed={trialUsed ? offered : null}
                        links={{
                            yearly: purchaseLink(process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_YEARLY, viewer.id),
                            monthly: purchaseLink(process.env.NEXT_PUBLIC_RC_PURCHASE_LINK_MONTHLY, viewer.id),
                        }}
                        dates={datesFrom(trialUsed ? null : offered)}
                        inApp={inApp}
                    />
                    <Link href="/" className="link" style={{ fontSize: 14 }}>Not now, back to the studio</Link>
                </main>
            )}
        </div>
    );
}
