// app/api/kits/[id]/redraw/route.ts
//
// Draws one piece of a ready kit again, keeping the rest of the style.
//
//   POST { piece }  →  { pieces }
//
// `piece` is any of the kit's pieces but the mascot (every other piece is drawn
// from it). Waits for the drawing (about 15 s) and answers with the kit's
// pieces as they now are; it counts as one drawing (app/lib/usage.ts).

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { redrawPiece } from '@/app/lib/kits/build';
import { KitRefused } from '@/app/lib/kits/draw';
import type { Brief } from '@/app/lib/kits/prompts';
import type { KitPieces } from '@/app/lib/kits/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const REDRAWABLE = ['board', 'nameplate', 'check', 'bet', 'allin', 'cardBack', 'cutaway', 'stickers', 'endcard'] as const;
type Redrawable = (typeof REDRAWABLE)[number];

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const piece = body.piece as Redrawable;
    if (!REDRAWABLE.includes(piece)) return Response.json({ error: 'Unknown piece.' }, { status: 400 });

    const admin = getSupabaseAdmin();
    const { data: kit } = await admin.from('reel_kits').select('user_id, status, pieces, brief').eq('id', id).maybeSingle();
    if (!kit || kit.user_id !== userId) return Response.json({ error: 'Not found' }, { status: 404 });
    if (kit.status !== 'ready' || !kit.brief) return Response.json({ error: 'The style isn’t finished yet.' }, { status: 409 });

    const use = await takeUsage(userId, 'drawing', await planOf(req, userId), clientOf(req));
    if (!use.ok) return limitResponse(use, 'drawings this month');
    try {
        const { pieces, cost } = await redrawPiece({ kitId: id, userId }, kit.brief as Brief, kit.pieces as KitPieces, piece);
        await costUsage(use.id, cost);
        const { error } = await admin.from('reel_kits').update({ pieces, updated_at: new Date().toISOString() }).eq('id', id);
        if (error) throw new Error(error.message);
        return Response.json({ pieces });
    } catch (e) {
        console.error('[kits/redraw]', e instanceof Error ? e.message : e);
        const message = e instanceof KitRefused ? e.message : 'Drawing it again failed. Try once more.';
        return Response.json({ error: message }, { status: e instanceof KitRefused ? 422 : 502 });
    }
}
