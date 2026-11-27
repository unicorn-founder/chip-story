// app/lib/plan.ts
//
// Which plan a caller is on, for the usage limits (app/lib/usage.ts): 'pro',
// 'free', or 'guest' — the web studio's Free plan without an account (see
// app/lib/user-auth.ts). A guest can't have paid: going Pro makes the account
// first. So a guest is never looked up in RevenueCat, whose lookup would create
// a customer for every visitor. 'guest' has Free's limits plus caps on all
// guests together. Pro is sold through RevenueCat (App Store, Play, web checkout), whose
// app user id IS the Supabase user id, so one REST call answers for every store.
//
// The two clients count it differently. The web studio counts only a
// subscription someone paid for — the same rule as apps/web/src/lib/subscription.ts.
// The phone honours the entitlement from any source, including the lifetime
// RevenueCat promotional grant accounts made before 2026-11-14 got at sign-up
// (supabase/app/functions/grant-launch-pro; new accounts no longer get it). The web's server-side
// proxy says which client it is with `x-pc-client: web`; anything else is the
// phone.
//
// The team is Pro on both clients without paying: user ids in TEAM_PRO_USER_IDS
// (the same variable apps/web reads).
//
// RevenueCat unreachable, or REVENUECAT_SECRET_API_KEY (a v1 secret key) unset:
// everyone is 'pro', with a warning — an outage must never block a paying user.
// Eval-key scripts are always 'pro'.

import { NextRequest } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import { isGuest } from '@/app/lib/user-auth';

export type Plan = 'pro' | 'free' | 'guest';
export type Client = 'web' | 'phone';

/** Must match the entitlement's identifier in RevenueCat (apps/mobile/services/purchases.ts). */
export const ENTITLEMENT_ID = 'chips_story_pro';

const TTL_MS = 60_000;

interface RCEntitlement { expires_date?: string | null; grace_period_expires_date?: string | null }
interface RCSubscription { period_type?: string; store?: string; expires_date?: string | null; grace_period_expires_date?: string | null; refunded_at?: string | null }
interface RCSubscriber { entitlements?: Record<string, RCEntitlement>; subscriptions?: Record<string, RCSubscription> }

/** What RevenueCat says about a user: a paid subscription (the web's rule), and the entitlement from any source. */
interface Standing { paid: boolean; entitled: boolean }

const cache = new Map<string, { at: number; standing: Standing }>();

/** The latest of a record's end dates in ms; Infinity when it has none (lifetime). */
function endOf(x: { expires_date?: string | null; grace_period_expires_date?: string | null }): number {
    if (x.expires_date == null) return Infinity;
    return Math.max(...[x.expires_date, x.grace_period_expires_date].filter((d): d is string => !!d).map((d) => new Date(d).getTime()));
}

/** Reads a RevenueCat v1 subscriber. Exported for tests. */
export function standingOf(sub: RCSubscriber | undefined, now = Date.now()): Standing {
    const ent = sub?.entitlements?.[ENTITLEMENT_ID];
    if (!ent) return { paid: false, entitled: false };
    const paid = Object.values(sub?.subscriptions ?? {})
        .some((x) => x.store !== 'promotional' && x.period_type !== 'promotional' && !x.refunded_at && endOf(x) > now);
    return { paid, entitled: endOf(ent) > now };
}

/** The user's standing, from RevenueCat or the cache; null when RevenueCat can't answer. */
async function standing(userId: string): Promise<Standing | null> {
    const hit = cache.get(userId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.standing;
    const key = process.env.REVENUECAT_SECRET_API_KEY?.trim();
    if (!key) {
        console.warn('[plan] REVENUECAT_SECRET_API_KEY is not set; treating every caller as Pro');
        return null;
    }
    try {
        const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
            headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
            cache: 'no-store',
            signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) {
            console.warn(`[plan] RevenueCat returned ${res.status} for ${userId}; treating as Pro`);
            return null;
        }
        const body = (await res.json()) as { subscriber?: RCSubscriber };
        const s = standingOf(body.subscriber);
        cache.set(userId, { at: Date.now(), standing: s });
        if (cache.size > 5000) for (const [k, v] of cache) if (Date.now() - v.at >= TTL_MS) cache.delete(k);
        return s;
    } catch (e) {
        console.warn(`[plan] Could not reach RevenueCat for ${userId}; treating as Pro:`, e instanceof Error ? e.message : e);
        return null;
    }
}

/** Whether `userId` is in TEAM_PRO_USER_IDS (Supabase user ids, separated by commas or spaces). */
export function onTeam(userId: string): boolean {
    return !!userId && (process.env.TEAM_PRO_USER_IDS ?? '').split(/[\s,]+/).includes(userId);
}

/** The plan `userId` is on when calling from `client`. Never throws. */
export async function planFor(userId: string, client: Client): Promise<Plan> {
    if (onTeam(userId)) return 'pro';
    const s = await standing(userId);
    if (!s) return 'pro';
    if (s.paid) return 'pro';
    if (client === 'phone' && s.entitled) return 'pro';
    return 'free';
}

/** Which client a request comes from: the web's proxy sends `x-pc-client: web`; anything else is the phone. */
export function clientOf(req: NextRequest): Client {
    return req.headers.get('x-pc-client')?.trim().toLowerCase() === 'web' ? 'web' : 'phone';
}

/** The plan a request's caller is on: eval-key scripts are Pro, guests 'guest', everyone else by planFor. */
export async function planOf(req: NextRequest, userId: string): Promise<Plan> {
    if (evalAuthed(req)) return 'pro';
    if (isGuest(req)) return 'guest';
    return planFor(userId, clientOf(req));
}
