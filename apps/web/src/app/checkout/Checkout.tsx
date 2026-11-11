'use client';

// src/app/checkout/Checkout.tsx
//
// The plan picker and the order summary. The button is a plain link to the
// chosen plan's RevenueCat Web Purchase Link; while the browser is on its way
// there it shows the pending state (the design's "processing"), and it resets
// if the visitor comes back with the Back button.

import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import s from './checkout.module.css';

type PlanId = 'yearly' | 'monthly';

export interface CheckoutDates {
    /** When the trial ends and the first charge happens, e.g. "Nov 17, 2026". */
    trialEnd: string;
    trialEndShort: string;
    /** Two days before, when the reminder goes out. */
    remindShort: string;
    renew: Record<PlanId, string>;
}

const PLANS: Record<PlanId, { label: string; price: string; per: string; unit: string }> = {
    yearly: { label: 'Yearly', price: '$79.99', per: 'per year', unit: 'year' },
    monthly: { label: 'Monthly', price: '$9.99', per: 'per month', unit: 'month' },
};

// What Pro adds over the Free plan (one reel to try, with the watermark) first, then the rest of the studio.
const FEATURES = [
    'Unlimited reels: 9:16 exports for TikTok, Reels and Shorts, no watermark',
    'Unlimited hand reads, and Ask as much as you like',
    'New style kits, drawn backgrounds and animated end cards',
    'Stack counts from one photo, any chip set',
    'Tournament timelines, stack stories and chart posters',
];

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export function Checkout({ trialDays, trialUsed, links, dates }: {
    /** The free trial on offer, or null: none configured, or this account had one. */
    trialDays: number | null;
    /** The trial this account already had (the offered length), or null. */
    trialUsed: number | null;
    links: Record<PlanId, string | null>;
    dates: CheckoutDates;
}) {
    const [plan, setPlan] = useState<PlanId>('yearly');
    const [pending, setPending] = useState(false);

    // Coming back from RevenueCat with Back restores this page from the
    // back/forward cache with the spinner still going.
    useEffect(() => {
        const onShow = (e: PageTransitionEvent) => { if (e.persisted) setPending(false); };
        window.addEventListener('pageshow', onShow);
        return () => window.removeEventListener('pageshow', onShow);
    }, []);

    const p = PLANS[plan];
    const href = links[plan];
    // Only Yearly comes with the free trial, on the web as in the App Store (the
    // RevenueCat product poker_creator_pro_monthly has none): Monthly is paid today.
    const trial = plan === 'yearly' ? trialDays : null;
    const week = trial === 7;
    const sub: Record<PlanId, string> = {
        yearly: trialDays ? `$6.67 a month · first ${days(trialDays)} free` : '$6.67 a month, billed once a year',
        monthly: 'Billed every month · cancel any time',
    };

    return (
        <div className={s.grid}>
            <section className={s.left}>
                <div className="stack gap-8">
                    <span className="overline">PokerCreator.ai Pro</span>
                    <h1 className="h-1">{trial ? `Try Pro free for ${days(trial)}` : 'Go Pro'}</h1>
                    <p className="body-l">
                        {trialUsed
                            ? `Free gives you one reel to try. Your free ${trialUsed === 7 ? 'week' : 'trial'} was used on this account, so Pro starts today. Cancel any time.`
                            : trial
                                ? 'Free gives you one reel to try. Pro makes every reel, without the watermark, on the web and on your iPhone. Cancel any time.'
                                : 'Free gives you one reel to try. Pro makes every reel, without the watermark, on the web and on your iPhone. Pro starts today — cancel any time.'}
                    </p>
                </div>

                <div className={s.plans} role="radiogroup" aria-label="Plan">
                    {(Object.keys(PLANS) as PlanId[]).map((id) => (
                        <label key={id} className={s.plan} data-on={plan === id || undefined}>
                            <input type="radio" name="plan" value={id} checked={plan === id} onChange={() => setPlan(id)} className="sr-only" />
                            <span className={s.radio} aria-hidden />
                            <span className="grow stack gap-4">
                                <span className="row gap-8">
                                    <span className={s.planName}>{PLANS[id].label}</span>
                                    {id === 'yearly' ? <span className="badge solid">Save 33%</span> : null}
                                </span>
                                <span className="body-s">{sub[id]}</span>
                            </span>
                            <span className="stack" style={{ alignItems: 'flex-end' }}>
                                <span className={`num ${s.price}`}>{PLANS[id].price}</span>
                                <span className="body-s" style={{ fontSize: 12 }}>{PLANS[id].per}</span>
                            </span>
                        </label>
                    ))}
                </div>

                <div className="stack gap-10">
                    <span className={s.listHead}>Everything in Pro</span>
                    <ul className="stack gap-10">
                        {FEATURES.map((f) => (
                            <li key={f} className={s.feature}><Icon name="check" /> {f}</li>
                        ))}
                    </ul>
                </div>

                {trial ? (
                    <ol className={`card ${s.timeline}`}>
                        <li>
                            <span className={s.tlDot} data-on />
                            <span className="overline">Today</span>
                            <strong>Full access</strong>
                            <span className="body-s">Every tool, right away</span>
                        </li>
                        <li>
                            <span className={s.tlDot} data-on />
                            <span className="overline muted">{dates.remindShort}</span>
                            <strong>We remind you</strong>
                            <span className="body-s">An email two days before</span>
                        </li>
                        <li>
                            <span className={s.tlDot} />
                            <span className="overline muted">{dates.trialEndShort}</span>
                            <strong>You’re billed {p.price}</strong>
                            <span className="body-s">Cancel before then: $0</span>
                        </li>
                    </ol>
                ) : null}
            </section>

            <section className={`card ${s.pay}`} aria-label="Payment">
                <div className="row gap-8">
                    <h2 className="h-3 grow">Payment</h2>
                    <span className={s.secure}><Icon name="lock" /> Secure checkout</span>
                </div>

                <div className={s.item}>
                    <span className="tile solid"><Icon name="spade" /></span>
                    <span className="grow stack">
                        <span style={{ fontSize: 15, fontWeight: 600 }}>Pro · {p.label}</span>
                        <span className="body-s">{trial ? `${days(trial)} free, then ${p.price} a ${p.unit}` : `${p.price} a ${p.unit}`}</span>
                    </span>
                    <span className="num" style={{ fontSize: 15 }}>{p.price}</span>
                </div>

                <p className={s.how}>
                    <Icon name="card" />
                    <span>Next you pay on RevenueCat’s secure page — card, Apple Pay or Google Pay — and come straight back here.</span>
                </p>

                <div className={s.due}>
                    <div className="row">
                        <span className="grow" style={{ fontSize: 15, fontWeight: 600 }}>Due today</span>
                        <span className={`num ${s.dueAmount}`}>{trial ? '$0.00' : p.price}</span>
                    </div>
                    <div className="row body-s">
                        <span className="grow">{trial ? `From ${dates.trialEnd}` : `Renews ${dates.renew[plan]}`}</span>
                        <span className="num">{p.price} / {p.unit}</span>
                    </div>
                </div>

                {href ? null : (
                    <Banner kind="info" title="Web checkout isn’t switched on yet">
                        Subscribe in the PokerCreator.ai app on your phone — it works here as soon as you sign in.
                    </Banner>
                )}

                <a
                    className={`btn btn-primary btn-block ${s.cta}`}
                    href={href ?? undefined}
                    aria-disabled={!href}
                    aria-busy={pending}
                    onClick={(e) => {
                        if (!href || pending) return e.preventDefault();
                        setPending(true);
                    }}
                >
                    {pending ? <span className="spinner" /> : null}
                    {trial
                        ? pending ? (week ? 'Starting your free week…' : 'Starting your free trial…') : (week ? 'Start your free week' : `Start your ${trial}-day free trial`)
                        : pending ? 'Opening checkout…' : `Pay ${p.price} and start`}
                </a>

                {pending ? (
                    <p className={s.pendingNote} role="status"><span className="spinner" /> Opening secure checkout — don’t close this tab</p>
                ) : (
                    <p className={s.fine}>
                        {trial
                            ? `Free for ${days(trial)}, then ${p.price} a ${p.unit} until you cancel. `
                            : `${p.price} a ${p.unit} until you cancel. `}
                        Cancel any time in Settings. Payments by Stripe, through RevenueCat.
                    </p>
                )}
            </section>
        </div>
    );
}
