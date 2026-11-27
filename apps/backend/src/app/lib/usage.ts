// app/lib/usage.ts
//
// What a user may spend on AI and exports (table ai_usage on the Chip Story App
// project), by plan (app/lib/plan.ts):
//
//   kind       Pro (today's limits)                     Free                           Guest
//   style      LIMIT_STYLES_PER_MONTH (3) a month       FREE_STYLES (0) ever           0
//   drawing    LIMIT_DRAWINGS_PER_MONTH (30) a month    FREE_DRAWINGS (2) ever         0
//   ask        LIMIT_ASKS_PER_DAY (200) a day           FREE_ASKS_PER_DAY (15) a day   GUEST_ASKS_PER_DAY (5) a day
//   reel       LIMIT_REELS_PER_MONTH (20) a month       FREE_READS (2) ever            GUEST_READS (1) ever
//   export     none                                     FREE_EXPORTS (1) ever          0
//
// A guest is the web studio's visitor without an account (app/lib/user-auth.ts).
// Signing up keeps the same user id, so what a guest used counts against Free.
// Guests' reads also share one cap a day, GUEST_READS_PER_DAY (200, about $40),
// counted by public.guest_reads_today() (supabase/app/migrations/
// 20261127130000_web_guests.sql): anonymous users are free to mint, and this
// bounds what a script making them could spend. A guest's use that can't be
// checked is refused rather than let through, unlike everyone else's.
//
// `reel` is a hand reel read (/api/runout/read); `export` an MP4 render
// (/api/reel/render). A drawing is a redrawn piece, a sticker, a lift or an
// animation.
//
// A use is recorded when it starts (an attempt that fails still counts, so a
// failing prompt can't be retried for free), and its cost is filled in after.
// The one exception is an export, refunded when the render fails.
//
// Mixpanel (app/lib/mixpanel.ts) hears each limit reached (limit_reached) and
// each use when it ends: EVENT below, with its result and cost. A use that
// fails without a cost (a drawing that errored) sends nothing.

import { getSupabaseAdmin } from '@/app/lib/supabase';
import type { Client, Plan } from '@/app/lib/plan';
import { track } from '@/app/lib/mixpanel';

export type UsageKind = 'style' | 'drawing' | 'ask' | 'reel' | 'export';
export type UsageWindow = 'month' | 'day' | 'ever';

export const USAGE_KINDS: UsageKind[] = ['reel', 'export', 'ask', 'drawing', 'style'];

function limit(env: string | undefined, fallback: number): number {
    const n = Number(env ?? fallback);
    return Number.isNaN(n) ? fallback : n;
}

const LIMITS: Record<Plan, Record<UsageKind, { n: number; per: UsageWindow }>> = {
    pro: {
        style: { n: limit(process.env.LIMIT_STYLES_PER_MONTH, 3), per: 'month' },
        drawing: { n: limit(process.env.LIMIT_DRAWINGS_PER_MONTH, 30), per: 'month' },
        ask: { n: limit(process.env.LIMIT_ASKS_PER_DAY, 200), per: 'day' },
        // Reads are most of a Pro subscriber's AI cost (~$0.20 each), so they are capped; the web says 20 (PRO_REELS_PER_MONTH).
        reel: { n: limit(process.env.LIMIT_REELS_PER_MONTH, 20), per: 'month' },
        export: { n: Infinity, per: 'month' },
    },
    free: {
        style: { n: limit(process.env.FREE_STYLES, 0), per: 'ever' },
        drawing: { n: limit(process.env.FREE_DRAWINGS, 2), per: 'ever' },
        ask: { n: limit(process.env.FREE_ASKS_PER_DAY, 15), per: 'day' },
        reel: { n: limit(process.env.FREE_READS, 2), per: 'ever' },
        export: { n: limit(process.env.FREE_EXPORTS, 1), per: 'ever' },
    },
    guest: {
        style: { n: 0, per: 'ever' },
        drawing: { n: 0, per: 'ever' },
        ask: { n: limit(process.env.GUEST_ASKS_PER_DAY, 5), per: 'day' },
        reel: { n: limit(process.env.GUEST_READS, 1), per: 'ever' },
        export: { n: 0, per: 'ever' },
    },
};

/** Reads every guest together may make in a UTC day. */
const GUEST_READS_PER_DAY = limit(process.env.GUEST_READS_PER_DAY, 200);

export type UsageResult =
    | { ok: true; id: number }
    | { ok: false; kind: UsageKind; plan: Plan; limit: number; used: number; resetsAt: string | null };

function windowOf(per: UsageWindow, now = new Date()): { start: Date | null; end: Date | null } {
    if (per === 'ever') return { start: null, end: null };
    if (per === 'day') {
        const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        return { start, end: new Date(start.getTime() + 86_400_000) };
    }
    return { start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) };
}

/** How many uses of `kind` the user has made in the window. */
async function countUses(userId: string, kind: UsageKind, start: Date | null): Promise<number> {
    let q = getSupabaseAdmin().from('ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('kind', kind);
    if (start) q = q.gte('created_at', start.toISOString());
    const { count, error } = await q;
    if (error) throw new Error(`Could not read usage: ${error.message}`);
    return count ?? 0;
}

/** Each kind's Mixpanel event, sent when a use ends. */
const EVENT: Record<UsageKind, string> = { reel: 'hand_read', export: 'reel_rendered', ask: 'ask_sent', drawing: 'drawing_made', style: 'style_created' };

/** Uses this instance started and hasn't sent the event for yet: a use starts and ends in one request. */
const inFlight = new Map<number, { userId: string; kind: UsageKind; plan: Plan; platform?: Client; at: number }>();
/** A use that never ended (it failed without a cost) is forgotten after this. */
const FORGET_MS = 15 * 60_000;

/** Sends a use's event and forgets it. */
function ended(id: number, result: 'ok' | 'error' | 'cancelled', costUsd?: number) {
    const u = inFlight.get(id);
    if (!u) return;
    inFlight.delete(id);
    track(u.userId, EVENT[u.kind], {
        result, plan: u.plan, platform: u.platform,
        cost_usd: costUsd == null ? undefined : Math.round(costUsd * 10_000) / 10_000,
        seconds: Math.round((Date.now() - u.at) / 1000),
    });
}

/** How many reads guests have started today (UTC), all of them together. Throws when it can't tell. */
async function guestReadsToday(): Promise<number> {
    const { data, error } = await getSupabaseAdmin().rpc('guest_reads_today');
    if (error) throw new Error(`Could not count guest reads: ${error.message}`);
    return Number(data ?? 0);
}

/**
 * Records one use of `kind` if the user has any left on `plan` (from
 * app/lib/plan.ts `planOf`; Pro when left out, today's limits). `platform`
 * (clientOf) only goes to Mixpanel.
 *
 * Throws when the usage table can't be reached, and the routes let the use go
 * ahead then — except a guest's, which is refused here instead.
 */
export async function takeUsage(userId: string, kind: UsageKind, plan: Plan = 'pro', platform?: Client): Promise<UsageResult> {
    if (plan !== 'guest') return take(userId, kind, plan, platform);
    try {
        return await take(userId, kind, plan, platform);
    } catch (e) {
        console.error(`[usage] refused a guest's ${kind}: could not check it.`, e instanceof Error ? e.message : e);
        const { n } = LIMITS.guest[kind];
        return { ok: false, kind, plan, limit: n, used: n, resetsAt: null };
    }
}

async function take(userId: string, kind: UsageKind, plan: Plan, platform?: Client): Promise<UsageResult> {
    const { n, per } = LIMITS[plan][kind];
    const { start, end } = windowOf(per);
    if (plan === 'guest' && kind === 'reel' && (await guestReadsToday()) >= GUEST_READS_PER_DAY) {
        track(userId, 'limit_reached', { kind, plan, platform, limit: GUEST_READS_PER_DAY, used: GUEST_READS_PER_DAY, scope: 'all_guests' });
        return { ok: false, kind, plan, limit: n, used: n, resetsAt: null };
    }
    if (Number.isFinite(n)) {
        const used = await countUses(userId, kind, start);
        if (used >= n) {
            track(userId, 'limit_reached', { kind, plan, platform, limit: n, used });
            return { ok: false, kind, plan, limit: n, used, resetsAt: end?.toISOString() ?? null };
        }
    }
    const { data, error: insertError } = await getSupabaseAdmin().from('ai_usage').insert({ user_id: userId, kind }).select('id').single();
    if (insertError || !data) throw new Error(`Could not record usage: ${insertError?.message}`);
    const now = Date.now();
    for (const [id, u] of inFlight) if (now - u.at > FORGET_MS) inFlight.delete(id);
    inFlight.set(data.id as number, { userId, kind, plan, platform, at: now });
    return { ok: true, id: data.id as number };
}

/** Fills in what a use cost, in dollars, as it ends (`result`: how it went). Never throws. */
export async function costUsage(id: number, costUsd: number, result: 'ok' | 'error' = 'ok'): Promise<void> {
    ended(id, result, costUsd);
    const { error } = await getSupabaseAdmin().from('ai_usage').update({ cost_usd: costUsd }).eq('id', id);
    if (error) console.error('[usage] could not record cost', error.message);
}

/** Ends a use with nothing to record (an export): only its event. */
export function finishUsage(id: number): void {
    ended(id, 'ok');
}

/** Takes back a use that didn't happen: a failed export, a cancelled read. Never throws. */
export async function refundUsage(id: number, why: 'error' | 'cancelled'): Promise<void> {
    ended(id, why);
    const { error } = await getSupabaseAdmin().from('ai_usage').delete().eq('id', id);
    if (error) console.error('[usage] could not refund a use', error.message);
}

export interface UsageLine { used: number; limit: number | null; per: UsageWindow }

/** What the user has used and may use of every kind on `plan` (limit null = unlimited). */
export async function usageSummary(userId: string, plan: Plan): Promise<Record<UsageKind, UsageLine>> {
    const lines = await Promise.all(USAGE_KINDS.map(async (kind) => {
        const { n, per } = LIMITS[plan][kind];
        const used = await countUses(userId, kind, windowOf(per).start);
        return [kind, { used, limit: Number.isFinite(n) ? n : null, per }] as const;
    }));
    return Object.fromEntries(lines) as Record<UsageKind, UsageLine>;
}

/** What a free user is told when a kind runs out. */
function freeMessage(r: Extract<UsageResult, { ok: false }>): string {
    switch (r.kind) {
        case 'export': return r.limit === 1 ? 'Your free reel is used. Go Pro to export as often as you like.' : `Your ${r.limit} free reels are used. Go Pro to export as often as you like.`;
        case 'reel': {
            const pro = LIMITS.pro.reel.n;
            const offer = Number.isFinite(pro) ? `Go Pro for ${pro} hand reels a month.` : 'Go Pro to read more.';
            return r.limit === 1 ? `Your free hand read is used. ${offer}` : `Your ${r.limit} free hand reads are used. ${offer}`;
        }
        case 'ask': return `You’ve used today’s ${r.limit} free messages. Go Pro for more, or come back tomorrow.`;
        case 'drawing': return r.limit === 1 ? 'Your free drawing is used. Go Pro to keep drawing.' : `Your ${r.limit} free drawings are used. Go Pro to keep drawing.`;
        case 'style': return r.limit === 0 ? 'New styles come with Pro.' : `Your ${r.limit} free styles are used. Go Pro for more styles.`;
    }
}

/** What a guest is told: everything more starts with a free account, which keeps what they made. */
function guestMessage(r: Extract<UsageResult, { ok: false }>): string {
    switch (r.kind) {
        case 'reel': return 'Create a free account to read this hand. It takes a few seconds, and your reels come with you.';
        case 'export': return 'Create a free account to export your reel. Your reel and every edit come with you.';
        case 'ask': return `You’ve used today’s ${r.limit} guest messages. Create a free account for more.`;
        default: return 'Create a free account to use this. What you’ve made comes with you.';
    }
}

/**
 * The 429 the routes answer when a limit is reached. A free user's also says
 * `upgrade: true` and `plan: 'free'`, and its message suggests Pro; a guest's
 * says `account: true` and `plan: 'guest'`, and its message suggests a free
 * account. `resetsAt` is null for a limit that never resets.
 */
export function limitResponse(r: Extract<UsageResult, { ok: false }>, what: string): Response {
    if (r.plan === 'guest') {
        return Response.json({ error: guestMessage(r), limit: r.limit, used: r.used, resetsAt: r.resetsAt, account: true, plan: 'guest' }, { status: 429 });
    }
    if (r.plan === 'free') {
        return Response.json({ error: freeMessage(r), limit: r.limit, used: r.used, resetsAt: r.resetsAt, upgrade: true, plan: 'free' }, { status: 429 });
    }
    return Response.json({ error: `You’ve used your ${r.limit} ${what}.`, limit: r.limit, used: r.used, resetsAt: r.resetsAt }, { status: 429 });
}
