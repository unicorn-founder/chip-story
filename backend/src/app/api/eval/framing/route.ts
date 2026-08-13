// The strict framing decision, in isolation.
//
// The public API (/api/v1/count) runs the counting pipeline with
// framingCheck: 'strict', which throws FramingError when the photo is not a
// single row of side-by-side stacks. That rejection is a product behaviour with
// no test coverage — this endpoint exposes just that decision so it can be
// evaluated against the images an operator marked `illegal_layout`.
//
// It reproduces steps 1-3 of runChipCount exactly: the SAME normalisation
// (shared via normalizeForPipeline — `.rotate()` matters, since EXIF
// orientation changes a horizontal-arrangement verdict), the same framing
// model, the same filterStacks, the same validateArrangement. Anything less and
// the eval would measure a lookalike rather than the shipped decision.
//
// Deliberately NOT reusing /api/chips/frame-validity: that route feeds the
// detector the RAW bytes with no normalisation, so it can disagree with the
// pipeline on any photo carrying rotation metadata.
//
// Cost: one framing inference. No per-stack segmentation, no Claude — so
// sweeping the whole set is cheap next to a counting run.
import { NextRequest, NextResponse } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import { normalizeForPipeline, MAX_SOURCE_BYTES } from '@/app/lib/count-pipeline';
import { runSegmentation } from '@/app/lib/roboflow';
import {
    filterStacks,
    validateArrangement,
    FRAMING_MODEL_ID,
    FRAMING_VERSION,
    FRAMING_MIN_CONF,
} from '@/app/lib/framing';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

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
        const { imageUrl } = await req.json();
        if (!imageUrl) return NextResponse.json({ error: 'imageUrl is required.' }, { status: 400 });

        const res = await fetch(assertStorageUrl(imageUrl));
        if (!res.ok) throw new Error(`Failed to fetch photo (${res.status}).`);
        const original = Buffer.from(await res.arrayBuffer());
        if (original.byteLength > MAX_SOURCE_BYTES) throw new Error('Photo exceeds maximum size.');

        const normalized = await normalizeForPipeline(original);
        const seg = await runSegmentation(normalized.toString('base64'), {
            modelId: FRAMING_MODEL_ID,
            version: FRAMING_VERSION,
            confidence: Math.round(FRAMING_MIN_CONF * 100),
        });

        // Judged in the detector's own pixel space, before any scaling — the
        // space runChipCount uses, so all callers agree on a given photo.
        const area = seg.image.width * seg.image.height;
        const stacks = filterStacks(seg.predictions, area);
        const validity = validateArrangement(stacks);

        return NextResponse.json({
            valid: validity.valid,
            reason: validity.reason ?? null,
            stackCount: stacks.length,
            rawDetections: seg.predictions.length,
        });
    } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
}
