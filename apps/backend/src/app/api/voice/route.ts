// app/api/voice/route.ts
//
// The creator's voice, for voice-overs in it (app/lib/voice.ts): whether they
// have one, keeping the one they recorded (with what they agreed to), and
// deleting it.
//
//   POST { }                                   →  { voice: { at, seconds } | null, consent }
//   POST { sample: <base64 WAV>, consent: true } →  { voice }
//   POST { delete: true }                      →  { voice: null }
//
// The sample is a 16-bit WAV the studio recorded and converted (6–30 s); it is
// kept privately and used only to speak this creator's voice-overs. Saving
// needs `consent: true`: the studio's "This is my own voice" box. Free to
// keep; each voice-over counts (app/api/voice/speak).
//
// Auth: the app's Supabase session (or the eval secret with x-user-id).

import { NextRequest } from 'next/server';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf } from '@/app/lib/plan';
import { CONSENT_TEXT, VoiceError, deleteVoice, saveVoice, voiceStatus } from '@/app/lib/voice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BASE64 = 2_600_000;

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    try {
        if (body.delete === true) {
            await deleteVoice(userId);
            return Response.json({ voice: null, consent: CONSENT_TEXT });
        }
        if (typeof body.sample === 'string') {
            if (body.consent !== true) return Response.json({ error: 'Tick “This is my own voice” first.' }, { status: 400 });
            if (body.sample.length > MAX_BASE64) return Response.json({ error: 'That recording is too long. Keep it under 30 seconds.' }, { status: 400 });
            const voice = await saveVoice(userId, Buffer.from(body.sample, 'base64'), clientOf(req));
            return Response.json({ voice, consent: CONSENT_TEXT });
        }
        return Response.json({ voice: await voiceStatus(userId), consent: CONSENT_TEXT });
    } catch (e) {
        const status = e instanceof VoiceError ? e.status : 500;
        if (status >= 500) console.error('[voice]', e instanceof Error ? e.message : e);
        return Response.json({ error: e instanceof VoiceError ? e.message : 'Something went wrong with your voice. Try again.' }, { status });
    }
}
