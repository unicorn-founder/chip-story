// app/api/voice/captions/route.ts
//
// Subtitles for a voice-over already on a reel — one the creator recorded
// themselves, or one made in their voice before: every word heard with its
// times (app/lib/voice.ts hear).
//
//   POST { url }  →  { words: [{ text, from, to }], length }
//
// Only sounds in our own storage (the studio's uploads). One Ask message
// (ai_usage kind 'ask'): it costs about the same.
//
// Auth: the app's Supabase session, or the eval secret.

import { NextRequest } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import { signedInUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, refundUsage, takeUsage } from '@/app/lib/usage';
import { VoiceError, fetchOurAudio, hear } from '@/app/lib/voice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url) return Response.json({ error: 'Which voice-over?' }, { status: 400 });

    const use = userId ? await takeUsage(userId, 'ask', await planOf(req, userId), clientOf(req)) : null;
    if (use && !use.ok) return limitResponse(use, 'chat messages today');
    try {
        const { audio, mediaType } = await fetchOurAudio(url);
        const { words, seconds, cost } = await hear(audio, mediaType);
        if (use?.ok) await costUsage(use.id, cost);
        if (!words.length) return Response.json({ error: 'No words could be heard in that sound.' }, { status: 422 });
        return Response.json({ words, length: seconds });
    } catch (e) {
        // A voice-over or subtitles that never came isn't one of theirs.
        if (use?.ok) await refundUsage(use.id, 'error');
        const status = e instanceof VoiceError ? e.status : 502;
        if (status >= 500) console.error('[voice/captions]', e instanceof Error ? e.message : e);
        return Response.json({ error: e instanceof VoiceError ? e.message : 'The subtitles couldn’t be made. Try once more.' }, { status });
    }
}
