// Regenerate the chip-face crops for a stored result.
//
// `eval_results.raw` keeps the stack boxes but not the base64 crops — holding
// four JPEGs per image across hundreds of runs would dwarf the rest of the
// table. The crops are pure image maths over a photo we still have, so the
// label queue asks for them on demand: one sharp pass, no inference, no
// Roboflow or Claude spend.
//
// Normalisation here must match runChipCount step 1 exactly, because the boxes
// in `raw.debug` are in that normalised image's coordinate space.
import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { evalAuthed } from '@/app/lib/eval-auth';
import { cropTopFaceB64, MAX_DIM, MAX_SOURCE_BYTES } from '@/app/lib/count-pipeline';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

interface Box { x: number; y: number; width: number; height: number }

function assertStorageUrl(rawUrl: string): URL {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:') throw new Error('imageUrl must use https.');
    const projectUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
    const allowedHost = projectUrl ? new URL(projectUrl).host : null;
    if (allowedHost ? url.host !== allowedHost : !url.host.endsWith('.supabase.co')) {
        throw new Error('imageUrl host not allowed.');
    }
    if (!url.pathname.startsWith('/storage/v1/object/')) {
        throw new Error('imageUrl must point to a Supabase Storage object.');
    }
    return url;
}

export async function POST(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    try {
        const { imageUrl, boxes } = (await req.json()) as { imageUrl?: string; boxes?: Box[] };
        if (!imageUrl || !Array.isArray(boxes)) {
            return NextResponse.json({ error: 'imageUrl and boxes are required.' }, { status: 400 });
        }
        if (boxes.length > 40) {
            return NextResponse.json({ error: 'Too many boxes.' }, { status: 400 });
        }

        const res = await fetch(assertStorageUrl(imageUrl));
        if (!res.ok) throw new Error(`Failed to fetch photo (${res.status}).`);
        const original = Buffer.from(await res.arrayBuffer());
        if (original.byteLength > MAX_SOURCE_BYTES) throw new Error('Photo exceeds maximum size.');

        const normalized = await sharp(original)
            .rotate()
            .resize({ width: MAX_DIM, height: MAX_DIM, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 90 })
            .toBuffer();
        const meta = await sharp(normalized).metadata();
        const W = meta.width ?? 0;
        const H = meta.height ?? 0;
        if (!W || !H) throw new Error('Could not read image dimensions.');

        const crops = await Promise.all(
            boxes.map(async (b) => `data:image/jpeg;base64,${await cropTopFaceB64(normalized, b, W, H)}`)
        );
        return NextResponse.json({ crops });
    } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
}
