// app/api/hand/chat/route.ts
//
// The hand chat (app/lib/hand-chat): what a player types or dictates about a
// hand, turned into edits on the app's draft — players, stacks, blinds, cards
// and the betting.
//
//   POST { draft, turns: [{ role, text }], lang?, problems? }
//   → { ops, reply, question, headline?, choices, suggestions }
//
// `draft` is the app's summary of the hand (HandChatDraft), `turns` the
// conversation so far ending with the player's message, `problems` the app's
// reasons for refusing the edits of the previous answer (it applies nothing it
// cannot replay).
//
// Auth: the app's Supabase session (Authorization: Bearer <access_token>), or
// the eval secret in x-eval-key. A signed-in user's message is recorded in
// ai_usage (kind 'ask', LIMIT_ASKS_PER_DAY) with its gateway cost.

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { handChat, type HandChatDraft, type HandChatTurn } from '@/app/lib/hand-chat';
import { chatFailure } from '@/app/lib/chat-retry';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Two tries at most (app/lib/chat-retry), each up to 45 s.
export const maxDuration = 100;

const MAX_TURNS = 30;
const MAX_TEXT = 2000;
const MAX_PLAYERS = 10;

/** The signed-in user's id, or null when the bearer token is missing or invalid. */
async function signedInUser(req: NextRequest): Promise<string | null> {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    if (!m) return null;
    const { data, error } = await getSupabaseAdmin().auth.getUser(m[1]);
    return !error && data.user ? data.user.id : null;
}

/** The parts of the body the chat uses, or a reason it can't. */
function parse(body: Record<string, unknown>): { draft: HandChatDraft; turns: HandChatTurn[]; problems: string[] } | string {
    const draft = body.draft as HandChatDraft | undefined;
    if (!draft || !Array.isArray(draft.players) || !draft.blinds || !Array.isArray(draft.actions) || !Array.isArray(draft.board)) return 'draft is required.';
    if (draft.players.length > MAX_PLAYERS) return `At most ${MAX_PLAYERS} players.`;
    const turns = Array.isArray(body.turns) ? (body.turns as HandChatTurn[]) : [];
    if (!turns.length || turns.length > MAX_TURNS) return `turns must hold 1 to ${MAX_TURNS} messages.`;
    if (turns.some((x) => (x.role !== 'user' && x.role !== 'assistant') || typeof x.text !== 'string' || x.text.length > MAX_TEXT)) return 'Each turn needs a role and a text.';
    if (turns[turns.length - 1].role !== 'user') return 'The last turn must be the player’s.';
    const problems = Array.isArray(body.problems) ? (body.problems as unknown[]).filter((p): p is string => typeof p === 'string').slice(0, 10) : [];
    return { draft, turns, problems };
}

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const input = parse(body);
    if (typeof input === 'string') return Response.json({ error: input }, { status: 400 });

    // Bookkeeping never stops a message: if usage can't be recorded, it's logged and the chat goes ahead.
    const use = userId ? await takeUsage(userId, 'ask', await planOf(req, userId), clientOf(req)).catch((e) => { console.error('[hand/chat] could not record usage', e); return null; }) : null;
    if (use && !use.ok) return limitResponse(use, 'chat messages today');

    try {
        const lang = typeof body.lang === 'string' ? body.lang : 'en';
        const { costUsd, ...reply } = await handChat(input.draft, input.turns, lang, input.problems);
        if (use?.ok) await costUsage(use.id, costUsd);
        return Response.json(reply);
    } catch (e) {
        return chatFailure('hand/chat', e);
    }
}
