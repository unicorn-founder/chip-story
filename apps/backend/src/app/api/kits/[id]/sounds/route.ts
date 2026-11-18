// app/api/kits/[id]/sounds/route.ts
//
// Draws a ready kit's sound pack (app/lib/kits/sounds.ts): all of it for a kit
// drawn before sound packs, or just the sounds named, keeping the rest.
//
//   POST { slots? }  →  { sounds }
//
// `slots` is any of pop, whoosh, card, card-2, impact, riser, win, lose; unset
// draws them all. Waits for the drawing (about 30 s for a whole pack) and
// answers with the kit's sounds as they now are; it counts as one drawing
// (app/lib/usage.ts).

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, takeUsage } from '@/app/lib/usage';
import { drawSounds } from '@/app/lib/kits/build';
import { SOUNDS, type Brief } from '@/app/lib/kits/prompts';
import type { KitPieces, SoundSlot } from '@/app/lib/kits/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const known = SOUNDS.map((s) => s.id);
    const slots = Array.isArray(body.slots) ? (body.slots as unknown[]).filter((s): s is SoundSlot => known.includes(s as SoundSlot)) : undefined;
    if (slots && !slots.length) return Response.json({ error: 'Unknown sounds.' }, { status: 400 });

    const admin = getSupabaseAdmin();
    const { data: kit } = await admin.from('reel_kits').select('user_id, status, pieces, brief').eq('id', id).maybeSingle();
    if (!kit || kit.user_id !== userId) return Response.json({ error: 'Not found' }, { status: 404 });
    if (kit.status !== 'ready' || !kit.brief) return Response.json({ error: 'The style isn’t finished yet.' }, { status: 409 });

    const use = await takeUsage(userId, 'drawing', await planOf(req, userId), clientOf(req));
    if (!use.ok) return limitResponse(use, 'drawings this month');
    let cost = 0;
    const pieces = kit.pieces as KitPieces;
    const sounds = await drawSounds({ kitId: id, userId }, kit.brief as Brief, (usd) => { cost += usd; }, async () => {},
        { keep: slots ? pieces.sounds : {}, only: slots });
    await costUsage(use.id, cost);
    if (!Object.keys(sounds).length) return Response.json({ error: 'The sounds couldn’t be drawn. Try again in a moment.' }, { status: 502 });
    const { error } = await admin.from('reel_kits').update({ pieces: { ...pieces, sounds }, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return Response.json({ error: 'Could not save the sounds.' }, { status: 500 });
    return Response.json({ sounds });
}
