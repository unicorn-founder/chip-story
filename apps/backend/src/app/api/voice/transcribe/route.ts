// app/api/voice/transcribe/route.ts
//
// A hand told aloud, as text (app/lib/voice.ts transcribe): the phone's Tell a
// hand records while "Hold to talk" is held, sends the recording here, and
// puts the words in the box to check before the hand is read
// (/api/hand/replay).
//
//   POST { audio: <base64>, mediaType }  →  { text }
//
// At most two minutes or so (3 MB of base64). One Ask message (ai_usage kind
// 'ask'); one that heard nothing is given back.
//
// Auth: the app's Supabase session, or the eval secret.

import { NextRequest } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import { signedInUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, refundUsage, takeUsage } from '@/app/lib/usage';
import { VoiceError, transcribe } from '@/app/lib/voice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const MAX_BASE64 = 3_000_000;
const TYPES = new Set(['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/wav', 'audio/webm']);

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const audio = typeof body.audio === 'string' ? body.audio : '';
    const mediaType = typeof body.mediaType === 'string' && TYPES.has(body.mediaType) ? body.mediaType : 'audio/mp4';
    if (audio.length < 100) return Response.json({ error: 'Nothing was recorded.' }, { status: 400 });
    if (audio.length > MAX_BASE64) return Response.json({ error: 'That was too long. Tell the hand in under two minutes.' }, { status: 400 });

    const use = userId ? await takeUsage(userId, 'ask', await planOf(req, userId), clientOf(req)) : null;
    if (use && !use.ok) return limitResponse(use, 'chat messages today');
    try {
        const { text, cost } = await transcribe(Buffer.from(audio, 'base64'), mediaType);
        if (!text) {
            if (use?.ok) await refundUsage(use.id, 'error');
            return Response.json({ error: 'No words could be heard. Try again closer to the microphone.' }, { status: 422 });
        }
        if (use?.ok) await costUsage(use.id, cost);
        return Response.json({ text });
    } catch (e) {
        if (use?.ok) await refundUsage(use.id, 'error');
        const status = e instanceof VoiceError ? e.status : 502;
        if (status >= 500) console.error('[voice/transcribe]', e instanceof Error ? e.message : e);
        return Response.json({ error: e instanceof VoiceError ? e.message : 'That couldn’t be heard. Try once more.' }, { status });
    }
}
