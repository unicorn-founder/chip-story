// app/lib/usage.ts
//
// What a user may spend on AI and exports (table ai_usage on the Chip Story App
// project), by plan (app/lib/plan.ts):
//
//   kind       Pro (today's limits)                     Free
//   style      LIMIT_STYLES_PER_MONTH (3) a month       FREE_STYLES (0) ever
//   drawing    LIMIT_DRAWINGS_PER_MONTH (30) a month    FREE_DRAWINGS (2) ever
//   ask        LIMIT_ASKS_PER_DAY (200) a day           FREE_ASKS_PER_DAY (15) a day
//   reel       LIMIT_REELS_PER_MONTH (20) a month       FREE_READS (2) ever
//   export     none                                     FREE_EXPORTS (1) ever
//
// `reel` is a hand reel read (/api/runout/read); `export` an MP4 render
// (/api/reel/render). A drawing is a redrawn piece, a sticker, a lift or an
// animation.
//
// A use is recorded when it starts (an attempt that fails still counts, so a
// failing prompt can't be retried for free), and its cost is filled in after.
// The one exception is an export, refunded when the render fails.

import { getSupabaseAdmin } from '@/app/lib/supabase';
import type { Plan } from '@/app/lib/plan';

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
};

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

/**
 * Records one use of `kind` if the user has any left on `plan` (from
 * app/lib/plan.ts `planOf`; Pro when left out, today's limits).
 */
export async function takeUsage(userId: string, kind: UsageKind, plan: Plan = 'pro'): Promise<UsageResult> {
    const { n, per } = LIMITS[plan][kind];
    const { start, end } = windowOf(per);
    if (Number.isFinite(n)) {
        const used = await countUses(userId, kind, start);
        if (used >= n) return { ok: false, kind, plan, limit: n, used, resetsAt: end?.toISOString() ?? null };
    }
    const { data, error: insertError } = await getSupabaseAdmin().from('ai_usage').insert({ user_id: userId, kind }).select('id').single();
    if (insertError || !data) throw new Error(`Could not record usage: ${insertError?.message}`);
    return { ok: true, id: data.id as number };
}

/** Fills in what a use cost, in dollars. Never throws. */
export async function costUsage(id: number, costUsd: number): Promise<void> {
    const { error } = await getSupabaseAdmin().from('ai_usage').update({ cost_usd: costUsd }).eq('id', id);
    if (error) console.error('[usage] could not record cost', error.message);
}

/** Takes back a use that didn't happen (a failed export). Never throws. */
export async function refundUsage(id: number): Promise<void> {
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

/**
 * The 429 the routes answer when a limit is reached. A free user's also says
 * `upgrade: true` and `plan: 'free'`, and its message suggests Pro; `resetsAt`
 * is null for a limit that never resets.
 */
export function limitResponse(r: Extract<UsageResult, { ok: false }>, what: string): Response {
    if (r.plan === 'free') {
        return Response.json({ error: freeMessage(r), limit: r.limit, used: r.used, resetsAt: r.resetsAt, upgrade: true, plan: 'free' }, { status: 429 });
    }
    return Response.json({ error: `You’ve used your ${r.limit} ${what}.`, limit: r.limit, used: r.used, resetsAt: r.resetsAt }, { status: 429 });
}
