// app/api/voice/speak/route.ts
//
// A voice-over in the creator's own voice, with its words timed for subtitles
// (app/lib/voice.ts): the script spoken from their recorded sample, stored
// with an unlisted link, and heard back word by word.
//
//   POST { script }  →  { url, length, words: [{ text, from, to }] }
//
// One drawing (ai_usage kind 'drawing'), with its gateway cost: it is made
// media, like a picture. 409 when the creator has no voice yet.
//
// Auth: the app's Supabase session. An eval-key script may instead send its
// own `sample` (base64 WAV) and gets the MP3 back inline, nothing stored or
// counted.

import { NextRequest } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import { signedInUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, refundUsage, takeUsage } from '@/app/lib/usage';
import { MAX_SCRIPT, VoiceError, voiceOver } from '@/app/lib/voice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const script = typeof body.script === 'string' ? body.script.replace(/\s+/g, ' ').trim() : '';
    if (script.length < 3) return Response.json({ error: 'Write what the voice-over should say.' }, { status: 400 });
    if (script.length > MAX_SCRIPT) return Response.json({ error: `Keep the script under ${MAX_SCRIPT} characters, about a minute.` }, { status: 400 });
    const sample = evalCaller && typeof body.sample === 'string' ? Buffer.from(body.sample, 'base64') : undefined;
    if (evalCaller && !sample) return Response.json({ error: 'An eval call sends its own sample.' }, { status: 400 });

    const use = userId ? await takeUsage(userId, 'drawing', await planOf(req, userId), clientOf(req)) : null;
    if (use && !use.ok) return limitResponse(use, 'drawings this month');
    try {
        const { url, length, words, cost } = await voiceOver(userId, script, sample);
        if (use?.ok) await costUsage(use.id, cost);
        return Response.json({ url, length, words });
    } catch (e) {
        // A voice-over or subtitles that never came isn't one of theirs.
        if (use?.ok) await refundUsage(use.id, 'error');
        const status = e instanceof VoiceError ? e.status : 502;
        if (status >= 500) console.error('[voice/speak]', e instanceof Error ? e.message : e);
        return Response.json({ error: e instanceof VoiceError ? e.message : 'The voice-over couldn’t be made. Try once more.' }, { status });
    }
}
