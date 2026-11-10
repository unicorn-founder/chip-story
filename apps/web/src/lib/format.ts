// src/lib/format.ts
//
// Number and money formatting, matching the mobile app's (services/events.ts,
// components/cs/layout.tsx). English only for now; the mobile app's six
// languages live in apps/mobile/lib/i18n and can be ported when the web app
// needs them.

const LOCALE = 'en-US';

const grouped = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "68,200". */
export function formatNumber(n: number): string {
    return grouped.format(n);
}

/** A stack in big blinds, one decimal: "24.5". */
export function inBlinds(stack: number, bb: number): string {
    return oneDecimal.format(stack / bb);
}

/** "1.2K", "68K", "1.4M". */
export function abbreviate(n: number): string {
    const abs = Math.abs(n);
    if (abs >= 1_000_000) return `${+(n / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
    if (abs >= 1_000) return `${+(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
    return String(n);
}

const SYMBOL: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', CHF: 'CHF ', CAD: 'C$', AUD: 'A$', JPY: '¥' };

/** The currencies the mobile app offers (apps/mobile/services/onboarding.ts). */
export const CURRENCIES = Object.keys(SYMBOL);

/** "€1,150" / "+$1,690" / "−€50". */
export function money(n: number, currency: string, signed = false): string {
    const body = `${SYMBOL[currency] ?? `${currency} `}${formatNumber(Math.abs(Math.round(n)))}`;
    if (!signed) return n < 0 ? `−${body}` : body;
    return n > 0 ? `+${body}` : n < 0 ? `−${body}` : body;
}

/** "1st", "2nd", "23rd", "11th". */
export function ordinal(n: number): string {
    const tens = n % 100;
    const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
    return `${formatNumber(n)}${suffix}`;
}

/** "Nov 8, 2026" for an event's calendar date (a plain YYYY-MM-DD, no time zone). */
export function formatDay(isoDate: string): string {
    return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
