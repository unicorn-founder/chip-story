// app/api/hand/lift/route.ts
//
// Lifts one element out of an end card's background (app/lib/end-card-lift).
//
//   POST { image: base64 PNG/JPEG, box: { x, y, w, h } (fractions), label? }
//     →  { layer: { url, w, h }, background: { url, w, h } }
//
// Two edits of about fifteen seconds each, at once; they count as one drawing
// (app/lib/usage.ts).

import { NextRequest } from 'next/server';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { liftElement, type Box } from '@/app/lib/end-card-lift';
import { KitRefused } from '@/app/lib/kits/draw';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const MAX_BYTES = 8 * 1024 * 1024;
const frac = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : NaN;

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const image = typeof body.image === 'string' ? Buffer.from(body.image, 'base64') : null;
    const box: Box = { x: frac(body.box?.x), y: frac(body.box?.y), w: frac(body.box?.w), h: frac(body.box?.h) };
    const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
    if (!image?.length || image.length > MAX_BYTES) return Response.json({ error: 'The background is missing or too large.' }, { status: 400 });
    if (Object.values(box).some(Number.isNaN) || box.w < 0.03 || box.h < 0.03) return Response.json({ error: 'Draw a box around what should move.' }, { status: 400 });

    const use = await takeUsage(userId, 'drawing', await planOf(req, userId), clientOf(req));
    if (!use.ok) return limitResponse(use, 'drawings this month');
    try {
        const { layer, background, cost } = await liftElement(userId, image, box, label);
        await costUsage(use.id, cost);
        return Response.json({ layer, background });
    } catch (e) {
        console.error('[hand/lift]', e instanceof Error ? e.message : e);
        const message = e instanceof KitRefused ? e.message : 'Lifting it out failed. Try once more.';
        return Response.json({ error: message }, { status: e instanceof KitRefused ? 422 : 502 });
    }
}
