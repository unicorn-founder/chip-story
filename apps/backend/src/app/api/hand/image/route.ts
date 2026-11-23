// app/api/hand/image/route.ts
//
// Draws an image for the hand chat (app/lib/hand-chat), with Nano Banana: a
// sticker or a picture the chat placed on the reel ("add a crying chip
// sticker on the river").
//
//   POST { description, look: 'sticker' | 'picture' | 'background' | 'felt' | 'cardback' | 'room', kitId? }  →  { url, w, h }
//
// 'background' is an end card's, 9:16 (app/lib/end-card-chat).
//
// With the user's own style kit a sticker is drawn in its style (as
// /api/stickers); otherwise in the chat's own sticker look, cut out, or as a
// full picture. Waits for the drawing (about 15 s); it counts as one drawing
// (app/lib/usage.ts).

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { drawChatImage, drawSticker } from '@/app/lib/kits/build';
import { KitRefused } from '@/app/lib/kits/draw';
import type { Brief } from '@/app/lib/kits/prompts';
import type { KitPieces } from '@/app/lib/kits/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';
    // felt, cardback and room are a table replay's own pieces (Table tool → Draw your own).
    const look = (['picture', 'background', 'felt', 'cardback', 'room'] as const).find((l) => l === body.look) ?? 'sticker';
    if (description.length < 2) return Response.json({ error: 'Say what the image should be.' }, { status: 400 });

    // A built-in kit ("builtin:…") has no brief to draw from: the chat's own look then.
    const kitId = typeof body.kitId === 'string' && UUID.test(body.kitId) && look === 'sticker' ? body.kitId : null;
    const kit = kitId
        ? (await getSupabaseAdmin().from('reel_kits').select('user_id, status, pieces, brief').eq('id', kitId).maybeSingle()).data
        : null;
    const inKit = kit && kit.user_id === userId && kit.status === 'ready' && kit.brief;

    const use = await takeUsage(userId, 'drawing', await planOf(req, userId), clientOf(req));
    if (!use.ok) return limitResponse(use, 'drawings this month');
    try {
        const { image, cost } = inKit
            ? await drawSticker({ kitId: kitId!, userId }, kit.brief as Brief, kit.pieces as KitPieces, description).then((r) => ({ image: r.sticker, cost: r.cost }))
            : await drawChatImage(userId, description, look);
        await costUsage(use.id, cost);
        return Response.json(image);
    } catch (e) {
        console.error('[hand/image]', e instanceof Error ? e.message : e);
        const message = e instanceof KitRefused ? e.message : 'Drawing the image failed. Try once more.';
        return Response.json({ error: message }, { status: e instanceof KitRefused ? 422 : 502 });
    }
}
