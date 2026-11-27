// src/app/checkout/dates.ts
//
// The dates checkout shows, worked out on the server so the first paint and
// the promo code's answer (actions.ts) read the same: when a trial ends, when
// a plan renews, when a code's free months end.

export type PlanId = 'yearly' | 'monthly';

export interface CheckoutDates {
    /** When the trial ends and the first charge happens, e.g. "Nov 17, 2026". */
    trialEnd: string;
    trialEndShort: string;
    renew: Record<PlanId, string>;
}

const fmt = (d: Date, year = true) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });

export function datesFrom(trial: number | null): CheckoutDates {
    const now = new Date();
    const trialEnd = new Date(now.getTime() + (trial ?? 0) * 86_400_000);
    const inYear = new Date(now);
    inYear.setFullYear(now.getFullYear() + 1);
    const inMonth = new Date(now);
    inMonth.setMonth(now.getMonth() + 1);
    return {
        trialEnd: fmt(trialEnd),
        trialEndShort: fmt(trialEnd, false),
        renew: { yearly: fmt(inYear), monthly: fmt(inMonth) },
    };
}

/** When `months` free months from today end: the first charge. */
export function freeUntil(months: number): { end: string; short: string } {
    const end = new Date();
    end.setMonth(end.getMonth() + months);
    return { end: fmt(end), short: fmt(end, false) };
}
