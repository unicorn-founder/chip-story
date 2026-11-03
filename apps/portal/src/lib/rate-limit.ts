// src/lib/rate-limit.ts
//
// Per-IP fairness limiter for the public demo.
//
// WHY IN-MEMORY IS ACCEPTABLE HERE, and where the real ceiling lives:
//
// Cost is already hard-capped somewhere better. The demo runs through a normal
// API key belonging to a dedicated demo org, so `api_gate` enforces that org's
// monthly quota and per-minute rate limit atomically in Postgres. Set the demo
// org's quota to whatever spend you can stomach and that is the ceiling, full
// stop — no amount of abuse can exceed it, regardless of what happens here.
//
// This limiter solves a different, softer problem: stopping one visitor from
// eating the whole month's demo budget in an afternoon. Best-effort is the
// right fit for that. On serverless the map is per-instance, so the effective
// limit is (instances × MAX_RUNS) and resets on cold start — weaker than
// advertised, but it only degrades fairness, never the cost ceiling.
//
// Swap in a Postgres or Redis counter if demo abuse ever becomes a real
// problem. Until then this needs no table, no migration, and no new dependency.

const WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_RUNS = 5;

/** clientKey -> timestamps of runs inside the current window. */
const hits = new Map<string, number[]>();

/** Stop the map growing without bound on a long-lived instance. */
function sweep(now: number): void {
    if (hits.size < 500) return;
    for (const [key, times] of hits) {
        const live = times.filter((t) => now - t < WINDOW_MS);
        if (live.length === 0) hits.delete(key);
        else hits.set(key, live);
    }
}

export interface RateLimitResult {
    allowed: boolean;
    remaining: number;
    /** Seconds until the oldest run in the window expires. */
    retryAfter: number;
}

export function checkRateLimit(clientKey: string): RateLimitResult {
    const now = Date.now();
    sweep(now);

    const times = (hits.get(clientKey) ?? []).filter((t) => now - t < WINDOW_MS);

    if (times.length >= MAX_RUNS) {
        const oldest = Math.min(...times);
        return {
            allowed: false,
            remaining: 0,
            retryAfter: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)),
        };
    }

    times.push(now);
    hits.set(clientKey, times);
    return { allowed: true, remaining: MAX_RUNS - times.length, retryAfter: 0 };
}

/**
 * A stable, non-identifying key for the caller.
 *
 * An IP address is personal data under GDPR, and this is a marketing page with
 * no consent banner — so we never store one. Hashing with a per-deployment
 * secret gives us the same bucketing without retaining the address itself, and
 * the map is in-memory and short-lived regardless.
 *
 * x-forwarded-for is client-controllable in general; behind Vercel the leftmost
 * entry is the real client. Worst case someone spoofs it to get extra runs,
 * which the demo org's quota still bounds.
 */
export async function clientKeyFromRequest(req: Request): Promise<string> {
    const fwd = req.headers.get('x-forwarded-for') ?? '';
    const ip = fwd.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';

    const salt = process.env.PLAYGROUND_IP_SALT ?? 'chips-story-playground';
    const data = new TextEncoder().encode(`${salt}:${ip}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest).slice(0, 12))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

export const RATE_LIMIT_MAX = MAX_RUNS;
export const RATE_LIMIT_WINDOW_LABEL = 'hour';
