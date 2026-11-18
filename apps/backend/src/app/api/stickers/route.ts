// app/api/stickers/route.ts
//
// Draws one sticker in a kit's style, for Ask in the hand reel editor ("add a
// broken heart sticker on Sam").
//
//   POST { kitId, description }  →  { url, w, h }
//
// The kit's mascot is the reference, so the sticker matches the rest of the
// reel. Waits for the drawing (about 15 s); it counts as one drawing
// (app/lib/usage.ts).

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { drawSticker } from '@/app/lib/kits/build';
import { KitRefused } from '@/app/lib/kits/draw';
import type { Brief } from '@/app/lib/kits/prompts';
import type { KitPieces } from '@/app/lib/kits/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const kitId = typeof body.kitId === 'string' ? body.kitId : '';
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 200) : '';
    if (!kitId || description.length < 2) return Response.json({ error: 'Say what the sticker should be.' }, { status: 400 });

    const { data: kit } = await getSupabaseAdmin().from('reel_kits').select('user_id, status, pieces, brief').eq('id', kitId).maybeSingle();
    if (!kit || kit.user_id !== userId) return Response.json({ error: 'Not found' }, { status: 404 });
    if (kit.status !== 'ready' || !kit.brief) return Response.json({ error: 'The style isn’t finished yet.' }, { status: 409 });

    const use = await takeUsage(userId, 'drawing', await planOf(req, userId), clientOf(req));
    if (!use.ok) return limitResponse(use, 'drawings this month');
    try {
        const { sticker, cost } = await drawSticker({ kitId, userId }, kit.brief as Brief, kit.pieces as KitPieces, description);
        await costUsage(use.id, cost);
        return Response.json(sticker);
    } catch (e) {
        console.error('[stickers]', e instanceof Error ? e.message : e);
        const message = e instanceof KitRefused ? e.message : 'Drawing the sticker failed. Try once more.';
        return Response.json({ error: message }, { status: e instanceof KitRefused ? 422 : 502 });
    }
}
