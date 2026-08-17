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
// orientation changes a horizontal-arrangement verdict), the same 9:16
// canonicalisation (autoFitApparentSize, which since 2026-08-17 runs BEFORE
// framing), the same framing model, the same filterStacks, the same
// validateArrangement. Anything less and the eval would measure a lookalike
// rather than the shipped decision.
//
// Deliberately NOT reusing /api/chips/frame-validity: that route feeds the
// detector the RAW bytes with no normalisation, so it can disagree with the
// pipeline on any photo carrying rotation metadata.
//
// Cost: one framing inference. No per-stack segmentation, no Claude — so
// sweeping the whole set is cheap next to a counting run.
import { NextRequest, NextResponse } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import {
    normalizeForPipeline,
    autoFitApparentSize,
    MAX_SOURCE_BYTES,
} from '@/app/lib/count-pipeline';
import sharp from 'sharp';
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
        const body = await req.json();
        const { imageUrl } = body;
        if (!imageUrl) return NextResponse.json({ error: 'imageUrl is required.' }, { status: 400 });

        const res = await fetch(assertStorageUrl(imageUrl));
        if (!res.ok) throw new Error(`Failed to fetch photo (${res.status}).`);
        const original = Buffer.from(await res.arrayBuffer());
        if (original.byteLength > MAX_SOURCE_BYTES) throw new Error('Photo exceeds maximum size.');

        const normalized = await normalizeForPipeline(original);

        // The 9:16 canonicalisation runs BEFORE framing in the pipeline as of
        // 2026-08-17, so it has to run here too or this endpoint measures the
        // pre-change decision. Same function, same default target.
        //
        // `autoFit: false` judges the unpadded frame — the pre-change arm. It is
        // the only way to attribute a change in these figures to the pad, since
        // the illegal population has grown since the 97.0%/5.9% in pipeline.md
        // and those numbers are not a comparable baseline.
        const meta = await sharp(normalized).metadata();
        const fitted =
            body?.autoFit === false
                ? { b64: normalized.toString('base64'), padFactor: 1, top: 0 }
                : await autoFitApparentSize(normalized, [], {
                      width: meta.width ?? 0,
                      height: meta.height ?? 0,
                  });

        const seg = await runSegmentation(fitted.b64, {
            modelId: FRAMING_MODEL_ID,
            version: FRAMING_VERSION,
            confidence: Math.round(FRAMING_MIN_CONF * 100),
        });

        // Judged in the detector's own pixel space, before any scaling — the
        // space runChipCount uses, so all callers agree on a given photo.
        // Against the CONTENT area, not the padded frame — see the same
        // reasoning in detectStackBoxes. Padding grows the area without changing
        // any box, so judging MIN_BOX_AREA_FRAC on the padded frame would
        // tighten it by the pad factor.
        const area = seg.image.width * (seg.image.height / (fitted.padFactor || 1));
        const stacks = filterStacks(seg.predictions, area);
        const validity = validateArrangement(stacks);

        return NextResponse.json({
            valid: validity.valid,
            reason: validity.reason ?? null,
            stackCount: stacks.length,
            rawDetections: seg.predictions.length,
            // Marker, so a stored framing result says which frame it judged.
            autoFitPad: Number(fitted.padFactor.toFixed(3)),
        });
    } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
}
