// app/api/voice/script/route.ts
//
// A voice-over script for a reel, written from its hand (app/lib/voice.ts
// writeScript): first person, sized to the reel, for the creator to change
// before it's spoken.
//
//   POST { story, seconds, lang?, idea? }  →  { script }
//
// `story` is the hand as the studio tells it (the read, or a replay's hand and
// coach notes); `idea` is anything the creator asked for ("make it funny").
// One Ask message (ai_usage kind 'ask').
//
// Auth: the app's Supabase session, or the eval secret.

import { NextRequest } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import { signedInUser } from '@/app/lib/user-auth';
import { chatFailure } from '@/app/lib/chat-retry';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { writeScript } from '@/app/lib/voice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const story = typeof body.story === 'string' ? body.story.trim() : '';
    if (story.length < 12) return Response.json({ error: 'There’s no hand on this reel to tell yet.' }, { status: 400 });
    const seconds = Number.isFinite(body.seconds) ? Number(body.seconds) : 20;
    const lang = typeof body.lang === 'string' ? body.lang : 'en';
    const idea = typeof body.idea === 'string' ? body.idea.trim() : undefined;

    const use = userId ? await takeUsage(userId, 'ask', await planOf(req, userId), clientOf(req)) : null;
    if (use && !use.ok) return limitResponse(use, 'chat messages today');
    try {
        const { script, cost } = await writeScript(story, seconds, lang, idea);
        if (use?.ok) await costUsage(use.id, cost);
        return Response.json({ script });
    } catch (e) {
        return chatFailure('voice/script', e);
    }
}
