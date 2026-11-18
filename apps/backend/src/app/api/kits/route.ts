// app/api/kits/route.ts
//
// Starts drawing a style kit from the user's description (app/lib/kits).
//
//   POST { prompt }  →  202 { kitId }
//
// Answers at once: the drawing (about a minute) runs after the response and
// fills in the kit's `reel_kits` row piece by piece, which the app reads for
// progress; the user gets a push when it's ready or failed. A new style counts
// against the monthly limit (app/lib/usage.ts) when it starts.
//
// Auth: the app's Supabase session, or the eval secret with x-user-id for
// scripts/kit-draw.mjs.

import { NextRequest, after } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { buildKit } from '@/app/lib/kits/build';
import { pushToUser } from '@/app/lib/push';
import { PIECES } from '@/app/lib/kits/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// The brief, the mascot, then nine pieces at once, a few drawn twice: about a
// minute, well inside the most Vercel allows.
export const maxDuration = 300;

const MAX_PROMPT = 500;

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (prompt.length < 3) return Response.json({ error: 'Describe the look you want.' }, { status: 400 });
    if (prompt.length > MAX_PROMPT) return Response.json({ error: `Keep it under ${MAX_PROMPT} characters.` }, { status: 400 });

    const use = await takeUsage(userId, 'style', await planOf(req, userId), clientOf(req));
    if (!use.ok) return limitResponse(use, 'new styles this month');

    const { data, error } = await getSupabaseAdmin().from('reel_kits').insert({
        user_id: userId, name: 'New style', prompt, status: 'drawing', progress: { done: 0, total: PIECES.length }, pieces: {}, palette: [],
    }).select('id').single();
    if (error || !data) return Response.json({ error: 'Could not start the style.' }, { status: 500 });
    const kitId = data.id as string;

    after(async () => {
        const { ok, cost } = await buildKit({ kitId, userId }, prompt);
        await costUsage(use.id, cost);
        await pushToUser(userId, ok
            ? { title: 'Your style is ready', body: 'Pick it in Style on any hand reel.', data: { kitId } }
            : { title: 'Your style couldn’t be drawn', body: 'Open Poker Creator to see why and try again.', data: { kitId } });
    });
    return Response.json({ kitId }, { status: 202 });
}
