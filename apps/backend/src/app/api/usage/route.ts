// app/api/usage/route.ts
//
// The caller's plan and what they've used of each limit (app/lib/usage.ts),
// for the client they call from (x-pc-client: web, or the phone).
//
//   POST  →  { plan: 'free' | 'pro',
//              limits: { reel | export | ask | drawing | style:
//                        { used, limit: number | null (unlimited), per: 'day' | 'month' | 'ever' } } }
//
// Auth: the app's Supabase session (a guest's too: they're 'free'), or the eval secret with x-user-id (Pro).

import { NextRequest } from 'next/server';
import { requestUser } from '@/app/lib/user-auth';
import { planOf } from '@/app/lib/plan';
import { usageSummary } from '@/app/lib/usage';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const plan = await planOf(req, userId);
    try {
        return Response.json({ plan: plan === 'guest' ? 'free' : plan, limits: await usageSummary(userId, plan) }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
        console.error('[usage]', e);
        return Response.json({ error: 'Could not read usage.' }, { status: 500 });
    }
}
