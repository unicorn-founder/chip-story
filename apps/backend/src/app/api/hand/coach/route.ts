// app/api/hand/coach/route.ts
//
// The coach's review of a table replay's hand (app/lib/hand-coach.ts): a
// verdict and a note per street, with pot odds and equity worked out in code.
//
//   POST { told, lang? }  →  { streets: CoachStreet[], lesson }
//
// The hand is replayed here from what was told (the web's lib/reel/replay.ts,
// synced into lib/reel-render), so the numbers match the reel exactly.
//
// Auth: the app's Supabase session, or the eval secret in x-eval-key. One Ask
// message (ai_usage kind 'ask') with its gateway cost.

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { coachHand } from '@/app/lib/hand-coach';
import { fromTold, type ToldHand } from '@/app/lib/reel-render/replay';
import { chatFailure } from '@/app/lib/chat-retry';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function signedInUser(req: NextRequest): Promise<string | null> {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    if (!m) return null;
    const { data, error } = await getSupabaseAdmin().auth.getUser(m[1]);
    return !error && data.user ? data.user.id : null;
}

const isTold = (t: ToldHand | undefined): t is ToldHand => !!t && typeof t.text === 'string' && !!t.blinds && !!t.hero && Array.isArray(t.villains) && Array.isArray(t.preflop);

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    if (!isTold(body.told)) return Response.json({ error: 'told is required.' }, { status: 400 });
    let hand;
    try { hand = fromTold(body.told); } catch { return Response.json({ error: 'That hand can’t be played through.' }, { status: 400 }); }
    if (!hand.actions.length) return Response.json({ error: 'Tell the betting first: there’s nothing to review yet.' }, { status: 400 });

    const use = userId ? await takeUsage(userId, 'ask', await planOf(req, userId), clientOf(req)).catch((e) => { console.error('[hand/coach] could not record usage', e); return null; }) : null;
    if (use && !use.ok) return limitResponse(use, 'chat messages today');

    try {
        const lang = typeof body.lang === 'string' ? body.lang : 'en';
        const { streets, lesson, costUsd } = await coachHand(hand, lang);
        if (use?.ok) await costUsage(use.id, costUsd);
        return Response.json({ streets, lesson });
    } catch (e) {
        return chatFailure('hand/coach', e);
    }
}
