// app/lib/usage.ts
//
// What a user may spend on AI in the app (table ai_usage on the Chip Story App
// project): new styles and drawings (redrawing a piece, a sticker) per calendar
// month, Ask messages per day, each limit from the environment. Until Pro+
// exists as a plan, every signed-in user gets these limits; the entitlement
// check goes in front of them then. Hand reel reads are recorded for what they
// cost, with no limit unless LIMIT_REELS_PER_MONTH sets one.
//
// A use is recorded when it starts (an attempt that fails still counts, so a
// failing prompt can't be retried for free), and its cost is filled in after.

import { getSupabaseAdmin } from '@/app/lib/supabase';

export type UsageKind = 'style' | 'drawing' | 'ask' | 'reel';

const LIMITS: Record<UsageKind, { n: number; per: 'month' | 'day' }> = {
    style: { n: Number(process.env.LIMIT_STYLES_PER_MONTH ?? 3), per: 'month' },
    drawing: { n: Number(process.env.LIMIT_DRAWINGS_PER_MONTH ?? 30), per: 'month' },
    ask: { n: Number(process.env.LIMIT_ASKS_PER_DAY ?? 200), per: 'day' },
    reel: { n: Number(process.env.LIMIT_REELS_PER_MONTH ?? Infinity), per: 'month' },
};

export type UsageResult =
    | { ok: true; id: number }
    | { ok: false; limit: number; used: number; resetsAt: string };

function windowOf(per: 'month' | 'day', now = new Date()): { start: Date; end: Date } {
    if (per === 'day') {
        const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        return { start, end: new Date(start.getTime() + 86_400_000) };
    }
    return { start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) };
}

/** Records one use of `kind` if the user has any left this period. */
export async function takeUsage(userId: string, kind: UsageKind): Promise<UsageResult> {
    const { n, per } = LIMITS[kind];
    const { start, end } = windowOf(per);
    const admin = getSupabaseAdmin();
    if (Number.isFinite(n)) {
        const { count, error } = await admin.from('ai_usage').select('id', { count: 'exact', head: true })
            .eq('user_id', userId).eq('kind', kind).gte('created_at', start.toISOString());
        if (error) throw new Error(`Could not read usage: ${error.message}`);
        if ((count ?? 0) >= n) return { ok: false, limit: n, used: count ?? 0, resetsAt: end.toISOString() };
    }
    const { data, error: insertError } = await admin.from('ai_usage').insert({ user_id: userId, kind }).select('id').single();
    if (insertError || !data) throw new Error(`Could not record usage: ${insertError?.message}`);
    return { ok: true, id: data.id as number };
}

/** Fills in what a use cost, in dollars. Never throws. */
export async function costUsage(id: number, costUsd: number): Promise<void> {
    const { error } = await getSupabaseAdmin().from('ai_usage').update({ cost_usd: costUsd }).eq('id', id);
    if (error) console.error('[usage] could not record cost', error.message);
}

/** The 429 the routes answer when a limit is reached. */
export function limitResponse(r: Extract<UsageResult, { ok: false }>, what: string): Response {
    return Response.json({ error: `You’ve used your ${r.limit} ${what} for now.`, limit: r.limit, used: r.used, resetsAt: r.resetsAt }, { status: 429 });
}
