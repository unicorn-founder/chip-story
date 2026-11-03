// src/app/theme.ts
//
// Formatting helpers only. Colour and spacing live in globals.css as custom
// properties — keeping a parallel copy in TypeScript is how the two drift apart.

/** Compact number formatting for the stat tiles. */
export function formatCount(n: number): string {
    if (n < 1000) return String(n);
    if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
    return `${(n / 1_000_000).toFixed(1)}M`;
}

export function formatDateTime(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

/** "3 days ago" reads faster than a timestamp for last-used columns. */
export function formatRelative(iso: string | null): string {
    if (!iso) return 'Never';
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return '—';

    const seconds = Math.round((Date.now() - then) / 1000);
    if (seconds < 45) return 'Just now';

    const units: [Intl.RelativeTimeFormatUnit, number][] = [
        ['minute', 60],
        ['hour', 3600],
        ['day', 86400],
        ['month', 2_592_000],
        ['year', 31_536_000],
    ];

    let unit: Intl.RelativeTimeFormatUnit = 'second';
    let divisor = 1;
    for (const [u, d] of units) {
        if (seconds >= d) {
            unit = u;
            divisor = d;
        }
    }

    const rtf = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' });
    return rtf.format(-Math.round(seconds / divisor), unit);
}

/** Latency reads better in ms below a second, seconds above it. */
export function formatDuration(ms: number | null): string {
    if (ms == null) return '—';
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)}s`;
}
