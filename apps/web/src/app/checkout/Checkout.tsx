'use client';

// src/app/checkout/Checkout.tsx
//
// The plan picker and the order summary. The button is a plain link to the
// chosen plan's RevenueCat Web Purchase Link; while the browser is on its way
// there it shows the pending state (the design's "processing"), and it resets
// if the visitor comes back with the Back button.
//
// On a phone the page is one long column (the pitch, the plans, the features,
// then the payment card), so the button would sit far below the plan picker.
// There it moves into a bar fixed to the bottom of the screen, above the home
// indicator, with what's due today beside it; the card keeps everything else.
//
// Under the plans, "Have a promo code?" opens a field. The code is checked on
// the server (actions.ts), so nobody sees one they didn't type. A good one
// picks its plan, rides on that plan's purchase link, and while that plan is
// picked the page talks about the code's free months instead of the free week:
// RevenueCat applies one or the other, never both.

import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { PRO_REELS_PER_MONTH } from '@/components/ui/Upgrade';
import { track } from '@/lib/analytics';
import { IN_APP_NAME, type InAppInfo } from '@/lib/in-app-browser';
import { InAppNotice } from '@/components/auth/InAppNotice';
import { applyPromoCode } from './actions';
import type { FreeMonthsCode } from './revenuecat';
import type { CheckoutDates, PlanId } from './dates';
import s from './checkout.module.css';

/** A promo code the server accepted: its plan's link with the code on it, and when its free months end. */
interface Promo { code: FreeMonthsCode; link: string | null; freeEnd: string; freeEndShort: string }

const PLANS: Record<PlanId, { label: string; price: string; per: string; unit: string }> = {
    yearly: { label: 'Yearly', price: '$99.99', per: 'per year', unit: 'year' },
    monthly: { label: 'Monthly', price: '$14.99', per: 'per month', unit: 'month' },
};

// What Pro adds over the Free plan (one reel to try, with the watermark) first, then the rest of the studio.
const FEATURES = [
    `${PRO_REELS_PER_MONTH} hand reels a month: 9:16 exports for TikTok, Reels and Shorts, no watermark`,
    'Export each reel as often as you like, and Ask as much as you like',
    'New style kits, drawn backgrounds and animated end cards',
    'Stack counts from one photo, any chip set',
    'Tournament timelines, stack stories and chart posters',
];

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export function Checkout({ trialDays, trialUsed, links, dates, inApp }: {
    /** The Yearly plan's free trial on offer, or null: none configured, or this account had one. Monthly has none. */
    trialDays: number | null;
    /** The trial this account already had (the offered length), or null. */
    trialUsed: number | null;
    links: Record<PlanId, string | null>;
    dates: CheckoutDates;
    /** The in-app browser this page is open in (TikTok, Instagram…), decided on the server. */
    inApp?: InAppInfo;
}) {
    const [plan, setPlan] = useState<PlanId>('yearly');
    const [pending, setPending] = useState(false);
    const [promo, setPromo] = useState<Promo | null>(null);
    const code = promo?.code ?? null;

    // Coming back from RevenueCat with Back restores this page from the
    // back/forward cache with the spinner still going.
    useEffect(() => {
        const onShow = (e: PageTransitionEvent) => { if (e.persisted) setPending(false); };
        window.addEventListener('pageshow', onShow);
        return () => window.removeEventListener('pageshow', onShow);
    }, []);

    const p = PLANS[plan];
    // The code, while its plan is the one picked; it replaces the trial there.
    const coded = code?.plan === plan ? code : null;
    const href = coded ? promo!.link : links[plan];
    // Only Yearly comes with the free trial; Monthly starts paid (or with a code's free months).
    const trial = coded || plan !== 'yearly' ? null : trialDays;
    const week = trial === 7;
    const months = coded ? `${coded.months} months` : '';
    // What's free before the first charge, if anything, and when that ends.
    const freeUntil = coded ? { end: promo!.freeEnd, short: promo!.freeEndShort } : trial ? { end: dates.trialEnd, short: dates.trialEndShort } : null;
    const sub: Record<PlanId, string> = {
        yearly: trialDays ? `$8.33 a month · first ${days(trialDays)} free` : '$8.33 a month, billed once a year',
        monthly: 'Billed every month · cancel any time',
    };
    if (code) sub[code.plan] = `First ${code.months} months free with ${code.code}`;

    const label = coded
        ? pending ? 'Opening checkout…' : `Start your ${months} free`
        : trial
            ? pending ? (week ? 'Starting your free week…' : 'Starting your free trial…') : (week ? 'Start your free week' : `Start your ${trial}-day free trial`)
            : pending ? 'Opening checkout…' : `Pay ${p.price} and start`;

    // The one button, drawn in the payment card on wider screens and in the
    // phone's bottom bar below 640px (CSS shows one or the other).
    const cta = (className: string) => (
        <a
            className={`btn btn-primary btn-block ${className}`}
            href={href ?? undefined}
            aria-disabled={!href}
            aria-busy={pending}
            onClick={(e) => {
                if (!href || pending) return e.preventDefault();
                track('Checkout Started', { plan, trial: !!trial });
                setPending(true);
            }}
        >
            {pending ? <span className="spinner" /> : null}
            {label}
        </a>
    );

    return (
        <div className={s.grid}>
            <section className={s.left}>
                <div className="stack gap-8">
                    <span className="overline">PokerCreator.ai Pro</span>
                    <h1 className="h-1">{coded ? `Pro free for ${months}` : trial ? `Try Pro free for ${days(trial)}` : 'Go Pro'}</h1>
                    <p className="body-l">
                        {coded
                            ? `Your ${coded.from} code ${coded.code} gives you ${months} of Pro: every reel, without the watermark. Cancel any time.`
                            : trialUsed && plan === 'yearly'
                            ? `Free gives you one reel to try. Your free ${trialUsed === 7 ? 'week' : 'trial'} was used on this account, so Pro starts today. Cancel any time.`
                            : trial
                                ? 'Free gives you one reel to try. Pro makes every reel, without the watermark. Cancel any time.'
                                : 'Free gives you one reel to try. Pro makes every reel, without the watermark. Pro starts today — cancel any time.'}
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
                                    {id === 'yearly' ? <span className="badge solid">Save 44%</span> : null}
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

                <PromoField promo={promo} onApply={(next) => { setPromo(next); if (next) setPlan(next.code.plan); }} />

                <div className="stack gap-10">
                    <span className={s.listHead}>Everything in Pro</span>
                    <ul className="stack gap-10">
                        {FEATURES.map((f) => (
                            <li key={f} className={s.feature}><Icon name="check" /> {f}</li>
                        ))}
                    </ul>
                </div>

                {freeUntil ? (
                    <ol className={`card ${s.timeline}`}>
                        <li>
                            <span className={s.tlDot} data-on />
                            <span className="overline">Today</span>
                            <strong>Full access</strong>
                            <span className="body-s">{coded ? `Every tool, with ${coded.code} applied` : 'Every tool, right away'}</span>
                        </li>
                        <li>
                            <span className={s.tlDot} data-on />
                            <span className="overline muted">Until {freeUntil.short}</span>
                            <strong>Cancel any time</strong>
                            <span className="body-s">In Settings, and you pay nothing</span>
                        </li>
                        <li>
                            <span className={s.tlDot} />
                            <span className="overline muted">{freeUntil.short}</span>
                            <strong>You’re billed {p.price}</strong>
                            <span className="body-s">{coded ? `Then every ${p.unit}, unless you cancelled` : 'Unless you cancelled before'}</span>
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
                        <span className="body-s">{coded ? `${months} free, then ${p.price} a ${p.unit}` : trial ? `${days(trial)} free, then ${p.price} a ${p.unit}` : `${p.price} a ${p.unit}`}</span>
                    </span>
                    <span className="num" style={{ fontSize: 15 }}>{p.price}</span>
                </div>

                <p className={s.how}>
                    <Icon name="card" />
                    <span>
                        {coded
                            ? `Next you add a card on RevenueCat’s secure page, with ${coded.code} already applied. Nothing is charged today.`
                            : 'Next you pay on RevenueCat’s secure page — card, Apple Pay or Google Pay — and come straight back here.'}
                    </span>
                </p>

                {inApp?.app ? (
                    <InAppNotice app={inApp.app} android={inApp.android}>
                        Apple Pay and Google Pay don’t work inside {IN_APP_NAME[inApp.app]}. Pay by card here, or open this page in your browser and sign in there.
                    </InAppNotice>
                ) : null}

                <div className={s.due}>
                    <div className="row">
                        <span className="grow" style={{ fontSize: 15, fontWeight: 600 }}>Due today</span>
                        <span className={`num ${s.dueAmount}`}>{freeUntil ? '$0.00' : p.price}</span>
                    </div>
                    <div className="row body-s">
                        <span className="grow">{freeUntil ? `From ${freeUntil.end}` : `Renews ${dates.renew[plan]}`}</span>
                        <span className="num">{p.price} / {p.unit}</span>
                    </div>
                </div>

                {href ? null : (
                    <Banner kind="info" title="Web checkout isn’t switched on yet">
                        Pro can’t be bought here yet. Check back soon.
                    </Banner>
                )}

                {cta(`${s.cta} ${s.cardCta}`)}

                {pending ? (
                    <p className={s.pendingNote} role="status"><span className="spinner" /> Opening secure checkout — don’t close this tab</p>
                ) : (
                    <p className={s.fine}>
                        {coded
                            ? `Free for ${months}, then ${p.price} a ${p.unit} until you cancel. `
                            : trial
                            ? `Free for ${days(trial)}, then ${p.price} a ${p.unit} until you cancel. `
                            : `${p.price} a ${p.unit} until you cancel. `}
                        Cancel any time in Settings. Payments by Stripe, through RevenueCat.
                    </p>
                )}
            </section>

            <div className={s.stickyBar}>
                <div className={s.stickyDue}>
                    <span className="body-s">Due today</span>
                    <span className={`num ${s.stickyAmount}`}>{freeUntil ? '$0.00' : p.price}</span>
                    <span className="body-s">{freeUntil ? `then ${p.price} / ${p.unit}` : `per ${p.unit}`}</span>
                </div>
                {cta(s.stickyCta)}
            </div>
        </div>
    );
}

/**
 * "Have a promo code?" under the plans: closed until asked for, so the full
 * price is what most people see. The server says whether a code is good.
 */
function PromoField({ promo, onApply }: { promo: Promo | null; onApply: (promo: Promo | null) => void }) {
    const [open, setOpen] = useState(false);
    const [value, setValue] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [checking, startCheck] = useTransition();

    if (promo) {
        return (
            <div className={s.promoApplied} role="status">
                <Icon name="check" />
                <span className="grow"><strong>{promo.code.code}</strong> · {promo.code.months} months of Pro free on {promo.code.plan === 'monthly' ? 'Monthly' : 'Yearly'}</span>
                <button type="button" className="link" onClick={() => { onApply(null); setValue(''); }}>Remove</button>
            </div>
        );
    }

    if (!open) {
        return <button type="button" className={`link ${s.promoToggle}`} onClick={() => setOpen(true)}>Have a promo code?</button>;
    }

    function apply(e: FormEvent) {
        e.preventDefault();
        const typed = value.trim();
        if (!typed) return setError('Enter your code.');
        setError(null);
        startCheck(async () => {
            const result = await applyPromoCode(typed).catch(() => ({ ok: false as const, error: 'Couldn’t check the code. Try again.' }));
            if (result.ok) onApply({ code: result.code, link: result.link, freeEnd: result.freeEnd, freeEndShort: result.freeEndShort });
            else setError(result.error);
        });
    }

    return (
        <form className={s.promo} onSubmit={apply} noValidate>
            <label className={s.promoLabel} htmlFor="promo">Promo code</label>
            <div className={s.promoRow}>
                <input
                    id="promo"
                    className="input"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    autoFocus
                    aria-invalid={!!error}
                    aria-describedby={error ? 'promo-error' : undefined}
                />
                <button type="submit" className="btn btn-secondary" disabled={checking}>
                    {checking ? <span className="spinner" /> : null} Apply
                </button>
            </div>
            {error ? <p id="promo-error" className={s.promoError} role="alert">{error}</p> : null}
        </form>
    );
}
