// app/api/hand/replay/route.ts
//
// A hand the player wrote or dictated, read into a ToldHand for a table replay
// (app/lib/hand-replay.ts). The web app turns it into the replay itself
// (apps/web lib/reel/replay.ts fromTold), filling in and showing what wasn't said.
//
//   POST { text, lang? }  →  { told, reply }
//
// Auth: the app's Supabase session (Authorization: Bearer <access_token>), or
// the eval secret in x-eval-key. A signed-in user's read is one Ask message
// (ai_usage kind 'ask'), with its gateway cost: reading a hand costs about the
// same as a chat turn, and a replay has no clip to read.

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { readHand } from '@/app/lib/hand-replay';
import { chatFailure } from '@/app/lib/chat-retry';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 100;

const MAX_TEXT = 2000;

async function signedInUser(req: NextRequest): Promise<string | null> {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    if (!m) return null;
    const { data, error } = await getSupabaseAdmin().auth.getUser(m[1]);
    return !error && data.user ? data.user.id : null;
}

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (text.length < 12) return Response.json({ error: 'Tell the hand in a sentence or two: positions, cards, the board and the betting.' }, { status: 400 });
    if (text.length > MAX_TEXT) return Response.json({ error: `Keep it under ${MAX_TEXT} characters.` }, { status: 400 });

    const use = userId ? await takeUsage(userId, 'ask', await planOf(req, userId), clientOf(req)).catch((e) => { console.error('[hand/replay] could not record usage', e); return null; }) : null;
    if (use && !use.ok) return limitResponse(use, 'chat messages today');

    try {
        const lang = typeof body.lang === 'string' ? body.lang : 'en';
        const { told, reply, costUsd } = await readHand(text, lang);
        if (use?.ok) await costUsage(use.id, costUsd);
        return Response.json({ told: { ...told, text }, reply });
    } catch (e) {
        return chatFailure('hand/replay', e);
    }
}
