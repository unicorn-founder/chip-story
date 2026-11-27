// app/api/runout/cancel/route.ts
//
// Stops a hand read the user cancelled (the X on the app's reading screen):
//
//   POST { jobId }  →  { ok: true, stopped: boolean }
//
// Marks the read's row in runout_reads cancelled (app/lib/runout/cancel.ts);
// /api/runout/read sees it within a couple of seconds, aborts the model call in
// flight, gives the use back and sends no push. A read that already finished is
// left as it is (`stopped: false`). A cancel that arrives before the read has
// marked its row still counts: the read checks for it as it starts. The clip the
// app may have uploaded for the hand (hand-clips, with its hand_clips row) is
// deleted either way: the user called the hand off, and only this role may
// delete one.
//
// Auth: the app's Supabase session; a user can only cancel their own reads.

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { signedInUser } from '@/app/lib/user-auth';
import { CANCELLED } from '@/app/lib/runout/cancel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
    const userId = await signedInUser(req, { guests: true });
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const jobId = typeof body.jobId === 'string' && UUID.test(body.jobId) ? body.jobId : null;
    if (!jobId) return Response.json({ error: 'jobId is required.' }, { status: 400 });

    const db = getSupabaseAdmin();
    const { data, error } = await db.from('runout_reads').select('user_id, result').eq('job_id', jobId).maybeSingle();
    if (error) return Response.json({ error: error.message }, { status: 500 });
    if (data && data.user_id !== userId) return Response.json({ error: 'Not found' }, { status: 404 });

    const { error: clipError } = await db.storage.from('hand-clips').remove([`${userId}/${jobId}.mp4`]);
    if (clipError) console.error('[runout/cancel] could not delete the clip', clipError.message);
    const { error: rowError } = await db.from('hand_clips').delete().eq('user_id', userId).eq('draft_id', jobId);
    if (rowError) console.error('[runout/cancel] could not delete the clip row', rowError.message);

    if (data?.result) return Response.json({ ok: true, stopped: false });

    const { error: markError } = await db.from('runout_reads').upsert({ job_id: jobId, user_id: userId, result: null, error: CANCELLED });
    if (markError) return Response.json({ error: markError.message }, { status: 500 });
    return Response.json({ ok: true, stopped: true });
}
