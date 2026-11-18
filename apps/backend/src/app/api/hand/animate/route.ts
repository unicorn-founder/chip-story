// app/api/hand/animate/route.ts
//
// Brings an end card's background to life (app/lib/end-card-animate).
//
//   POST { image: base64 PNG/JPEG, motion }  →  { url, seconds }
//
// The image is the art on the player's phone: a drawn background or their
// kit's end card art. Waits for the clip (one to three minutes); it counts as
// one drawing (app/lib/usage.ts), at video cost.

import { NextRequest } from 'next/server';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { animateArt } from '@/app/lib/end-card-animate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** The largest art accepted, decoded: a 9:16 PNG at 1K is about 2 MB. */
const MAX_BYTES = 8 * 1024 * 1024;

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const motion = typeof body.motion === 'string' ? body.motion.trim().slice(0, 300) : '';
    const image = typeof body.image === 'string' ? Buffer.from(body.image, 'base64') : null;
    if (motion.length < 2) return Response.json({ error: 'Say how it should move.' }, { status: 400 });
    if (!image?.length || image.length > MAX_BYTES) return Response.json({ error: 'The background is missing or too large.' }, { status: 400 });

    const use = await takeUsage(userId, 'drawing', await planOf(req, userId), clientOf(req));
    if (!use.ok) return limitResponse(use, 'drawings this month');
    try {
        const { url, seconds, cost } = await animateArt(userId, image, motion);
        await costUsage(use.id, cost);
        return Response.json({ url, seconds });
    } catch (e) {
        console.error('[hand/animate]', e instanceof Error ? e.message : e);
        return Response.json({ error: 'Bringing the background to life failed. Try once more.' }, { status: 502 });
    }
}
