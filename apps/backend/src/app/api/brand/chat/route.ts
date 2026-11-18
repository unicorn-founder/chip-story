// app/api/brand/chat/route.ts
//
// Profile → Your brand: designing the end card by chat (app/lib/end-card-chat).
//
//   POST { card, turns: [{ role, text }], lang? }  →  { change, reply, suggestions }
//
// `card` is the end card as it is now (EndCardNow), `turns` the conversation so
// far ending with the player's message. A drawn background is asked for in
// `change.art` and drawn by the app through /api/hand/image.
//
// Auth: the app's Supabase session, or the eval secret with x-user-id. Each
// message counts as an ask (app/lib/usage.ts).

import { NextRequest } from 'next/server';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { endCardChat, type EndCardNow } from '@/app/lib/end-card-chat';
import { chatFailure } from '@/app/lib/chat-retry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Two tries at most (app/lib/chat-retry), each up to 45 s.
export const maxDuration = 100;

const MAX_TURNS = 30;
const MAX_TEXT = 2000;

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const card = body.card as EndCardNow | undefined;
    if (!card || typeof card.template !== 'string') return Response.json({ error: 'card is required.' }, { status: 400 });
    const turns = Array.isArray(body.turns) ? body.turns as { role: 'user' | 'assistant'; text: string }[] : [];
    if (!turns.length || turns.length > MAX_TURNS) return Response.json({ error: `turns must hold 1 to ${MAX_TURNS} messages.` }, { status: 400 });
    if (turns.some((x) => (x.role !== 'user' && x.role !== 'assistant') || typeof x.text !== 'string' || x.text.length > MAX_TEXT)) return Response.json({ error: 'Each turn needs a role and a text.' }, { status: 400 });

    const use = await takeUsage(userId, 'ask', await planOf(req, userId), clientOf(req)).catch((e) => { console.error('[brand/chat] could not record usage', e); return null; });
    if (use && !use.ok) return limitResponse(use, 'chat messages today');
    try {
        const { costUsd, ...reply } = await endCardChat(card, turns, typeof body.lang === 'string' ? body.lang : 'en');
        if (use?.ok) await costUsage(use.id, costUsd);
        return Response.json(reply);
    } catch (e) {
        return chatFailure('brand/chat', e);
    }
}
