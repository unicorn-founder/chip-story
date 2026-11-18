// src/components/settings/PlanSection.tsx
//
// Settings → Plan & billing, from the RevenueCat answer (lib/subscription.ts).
// Where it was bought decides what we can offer: a web subscription is managed
// on its billing page; an App Store or Google Play one only in that store; the
// launch offer has nothing to manage. Every billing control is RevenueCat's
// management link — with no link, the controls show but are off.
//
// On the Free plan (no paid subscription, or one we couldn't check) it lists
// the Free limits with what's used (FreeLimits, from the backend) and Go Pro;
// on Pro, the month's hand reels (ProReels).

import type { ReactNode } from 'react';
import { daysUntil, isPro, type Plan } from '@/lib/subscription';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { GoProLink, PRO_REELS_PER_MONTH } from '@/components/ui/Upgrade';
import { FreeLimits } from './FreeLimits';
import { ProReels } from './ProReels';
import s from './Settings.module.css';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const STORE: Record<Plan['store'], { where: string; manage: string; icon: IconName; title: string; detail: string }> = {
    web: { where: 'Bought on the web, so you manage it here.', manage: 'Manage billing', icon: 'card', title: 'Payment method and receipts', detail: 'Change your card, see receipts and invoices' },
    app_store: { where: 'Bought in the App Store, so it’s managed there.', manage: 'Manage in the App Store', icon: 'smartphone', title: 'Managed in the App Store', detail: 'Change or cancel it in your Apple ID’s subscriptions. Receipts come from Apple.' },
    play_store: { where: 'Bought in Google Play, so it’s managed there.', manage: 'Manage in Google Play', icon: 'smartphone', title: 'Managed in Google Play', detail: 'Change or cancel it in Google Play’s subscriptions. Receipts come from Google.' },
    promotional: { where: 'On us while we launch. Nothing to pay or manage.', manage: '', icon: 'sparkles', title: '', detail: '' },
    team: { where: 'A team account. Nothing to pay or manage.', manage: '', icon: 'sparkles', title: '', detail: '' },
    unknown: { where: 'Managed where you bought it.', manage: 'Manage subscription', icon: 'info', title: 'Managed where you bought it', detail: 'Change or cancel it in the store you subscribed in.' },
};

/** A link out to the store or billing page, or the same button switched off. */
function Manage({ url, className, children }: { url: string | null; className: string; children: ReactNode }) {
    if (!url) return <button type="button" className={className} disabled>{children}</button>;
    return <a className={className} href={url} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function FreePlan({ unchecked }: { unchecked: boolean }) {
    return (
        <section id="plan" className={`card ${s.section}`} aria-labelledby="plan-title">
            <header className={s.head}>
                <div className="grow">
                    <h2 id="plan-title">Plan &amp; billing</h2>
                    <p className="body-s">The editor, your brand kit and the end card are all yours on Free.</p>
                </div>
            </header>
            {unchecked ? (
                <div style={{ paddingBottom: 16 }}>
                    <Banner kind="warning" title="We couldn’t check your subscription">
                        If you have Pro, it shows here as soon as the check goes through. Until then you’re on Free.
                    </Banner>
                </div>
            ) : null}
            <div className={s.planRow}>
                <span className={s.planMark}><Icon name="spade" /></span>
                <div className="grow stack gap-4">
                    <span className={s.planName}>Free</span>
                    <span className="body-s" style={{ color: 'var(--text-2)' }}>One reel to try, with the Poker Creator watermark.</span>
                </div>
                <GoProLink />
            </div>
            <FreeLimits />
            <div className={s.footRow}>
                <p>Pro: {PRO_REELS_PER_MONTH} hand reels a month without the watermark, exports as often as you like, Ask, new style kits and drawings. Cancel any time.</p>
                <GoProLink className="btn btn-secondary btn-s">See Pro</GoProLink>
            </div>
        </section>
    );
}

export function PlanSection({ plan }: { plan: Plan }) {
    if (!isPro(plan)) return <FreePlan unchecked={plan.status === 'error'} />;
    const store = STORE[plan.store];
    const promo = plan.store === 'promotional' || plan.store === 'team';
    const url = plan.managementUrl;
    const days = daysUntil(plan.expiresAt);

    let detail: string;
    if (!plan.expiresAt) detail = 'No end date';
    else if (promo) detail = `Yours until ${day(plan.expiresAt)}`;
    else if (plan.trial && plan.willRenew) detail = `Free until ${day(plan.expiresAt)}, then it renews`;
    else if (plan.willRenew) detail = `Renews ${day(plan.expiresAt)}`;
    else detail = `Ends ${day(plan.expiresAt)}. Your reels stay yours.`;

    return (
        <section id="plan" className={`card ${s.section}`} aria-labelledby="plan-title">
            <header className={s.head}>
                <div className="grow">
                    <h2 id="plan-title">Plan &amp; billing</h2>
                    <p className="body-s">{store.where}</p>
                </div>
            </header>

            {plan.billingIssue && !promo ? (
                <div style={{ paddingBottom: 16 }}>
                    <Banner kind="error" title="We couldn’t renew Pro" action={url ? <a className="btn btn-secondary btn-s" href={url} target="_blank" rel="noopener noreferrer">Update payment</a> : undefined}>
                        {plan.store === 'web' ? 'Update your card to keep Pro.' : `Update your payment method in ${plan.store === 'play_store' ? 'Google Play' : 'the App Store'} to keep Pro.`}
                    </Banner>
                </div>
            ) : null}

            <div className={s.planRow}>
                <span className={s.planMark}><Icon name="sparkles" /></span>
                <div className="grow stack gap-4">
                    <span className={s.planName}>
                        {plan.store === 'team' ? 'Pro · team' : promo ? 'Pro · launch offer' : plan.name}
                        {plan.trial && days != null ? <span className="badge">Free trial · {days} day{days === 1 ? '' : 's'} left</span> : null}
                    </span>
                    <span className="body-s" style={{ color: 'var(--text-2)' }}>{detail}</span>
                </div>
                {!promo ? <Manage url={url} className="btn btn-secondary btn-s">Switch plan</Manage> : null}
            </div>
            <ProReels />

            {!promo ? (
                <>
                    <div className={s.row}>
                        <span className={s.rowIcon}><Icon name={store.icon} /></span>
                        <div className={s.rowText}>
                            <span className={s.rowTitle}>{store.title}</span>
                            <span className={s.rowSub}>{store.detail}</span>
                        </div>
                        <Manage url={url} className="btn btn-secondary btn-s">{store.manage} <Icon name="external" /></Manage>
                    </div>
                    <div className={s.footRow}>
                        <p>
                            {plan.willRenew
                                ? `Cancel any time. You keep Pro until ${plan.trial ? 'the trial ends' : 'the end of what you paid for'}, and every reel stays yours.`
                                : plan.expiresAt ? `Renewal is off. Pro ends ${day(plan.expiresAt)}.` : 'Renewal is off.'}
                            {!url ? <><br /><span className={s.hint}>The billing page isn’t available right now, so these are off.</span></> : null}
                        </p>
                        {plan.willRenew
                            ? <Manage url={url} className="btn btn-danger btn-s">Cancel subscription</Manage>
                            : <Manage url={url} className="btn btn-secondary btn-s">Turn renewal on</Manage>}
                    </div>
                </>
            ) : <div style={{ height: 8 }} />}
        </section>
    );
}
