// One counting pass over an image, at a LOW confidence, with every detection's
// confidence returned so a threshold sweep can be done offline.
//
// WHY THIS EXISTS. `eval:sweep` runs the whole pipeline once per threshold:
// eight thresholds over 60 images is 480 full counts, and each one pays for
// ~3.8 Claude label reads that a COUNTING verdict never looks at — roughly
// 1,800 gateway calls spent on an answer that does not depend on them. It is
// also hostage to the gateway: three of four full runs on 2026-08-14 were
// poisoned by it, and the run on 2026-08-15 lost 181 of 957 stacks the same way.
//
// This route is the Roboflow-only alternative the pipeline doc's "Step 1"
// describes. Two inferences per image — framing, then ONE full-frame
// segmentation at confidence 25 — and every threshold above that falls out of
// the same detections offline. 60 images costs 120 calls instead of 720, spends
// nothing on the gateway, and cannot be poisoned by it.
//
// CAVEAT, and it is a real one: filtering these detections at 0.75 client-side
// is not guaranteed identical to ASKING Roboflow for 0.75, because server-side
// NMS at `overlap` runs over a larger candidate set when you request at 0.25.
// Relative ranking across thresholds is sound; confirm the winner with a real
// run at that confidence before moving a constant.
//
// Counting-only by construction: no OCR, no denominations, no value. It cannot
// answer a money question, and `docs/pipeline.md` is emphatic that threshold
// decisions must be ranked on value — score these detections against the
// GROUND-TRUTH denominations in `eval_cases`, which need no inference at all.
//
// `rescanStacks: true` additionally probes EVERY framing box with a per-stack
// staged crop (`countPerStack`, the same call `countMode: 'hybrid'` makes for
// its escalated stacks), at the same low probe confidence, and returns those
// detections alongside the full-image ones. Still Roboflow-only. This is what
// lets a hybrid-trigger sweep (`scripts/hybrid-probe-sweep.mjs`) try any
// (minCount, maxCount, maxConfidence) window OFFLINE, against one cached probe
// per image, instead of paying a real per-stack call for every candidate
// window swept.
import { NextRequest, NextResponse } from 'next/server';
import { evalAuthed } from '@/app/lib/eval-auth';
import {
    detectStackBoxes,
    countFullImage,
    countPerStack,
    MAX_SOURCE_BYTES,
    MAX_DIM,
} from '@/app/lib/count-pipeline';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const FETCH_TIMEOUT_MS = 10_000;

/** Same storage restriction as the count routes: we only read our own bucket. */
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
        const { imageUrl } = body as { imageUrl?: string };
        if (!imageUrl) return NextResponse.json({ error: 'imageUrl is required.' }, { status: 400 });

        // The floor the sweep can reach. Anything above it is a client-side
        // filter; anything below was never returned and is unrecoverable, the
        // same silent-vanishing property FRAMING_MIN_CONF has.
        const probeConfidence =
            typeof body?.confidence === 'number' && body.confidence > 0 && body.confidence < 1
                ? body.confidence
                : 0.25;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        let original: Buffer;
        try {
            const res = await fetch(assertStorageUrl(imageUrl), { signal: controller.signal });
            if (!res.ok) throw new Error(`Failed to fetch photo (${res.status}).`);
            original = Buffer.from(await res.arrayBuffer());
            if (original.byteLength > MAX_SOURCE_BYTES) throw new Error('Photo exceeds maximum size.');
        } finally {
            clearTimeout(timer);
        }

        // Both steps are the production functions, not reimplementations — the
        // boxes and the containment assignment are byte-identical to what a real
        // count would have produced, which is the whole point of probing.
        // Sweepable: MAX_DIM is the ceiling on apparent chip size, and apparent
        // chip size is what counting accuracy tracks.
        const maxDim =
            typeof body?.maxDim === 'number' && body.maxDim >= 600 && body.maxDim <= 4096
                ? Math.round(body.maxDim)
                : MAX_DIM;

        // Apparent-size canonicalisation, sweepable. `autoFitTarget` is the
        // minimum width/height ratio to pad up to; absent means the pipeline's
        // own 9:16. Since 2026-08-17 the pad happens BEFORE framing, so it has
        // to be passed into detectStackBoxes — padding afterwards here would
        // measure a frame production no longer uses, and would leave the
        // framing boxes themselves derived from the unpadded frame.
        const target = typeof body?.autoFitTarget === 'number' && body.autoFitTarget > 0 && body.autoFitTarget < 2
            ? body.autoFitTarget : null;

        const { normalized, img, stackBoxes, canonicalB64, canonicalPad } = await detectStackBoxes(
            original,
            'none',
            maxDim,
            { autoFit: body?.autoFit !== false, autoFitTarget: target ?? undefined }
        );

        // Back into canonical space for the counting call, exactly as
        // runChipCount does with the same values.
        const fitted = {
            b64: canonicalB64,
            boxes: canonicalPad.top
                ? stackBoxes.map((s) => ({ ...s, y: s.y + canonicalPad.top }))
                : stackBoxes,
            padFactor: canonicalPad.padFactor,
        };
        const countImg = fitted.padFactor > 1
            ? { width: img.width, height: canonicalPad.height }
            : img;
        /**
         * NMS threshold, sweepable — the one constant in count-pipeline.ts never
         * measured. Unlike confidence, NMS runs SERVER-SIDE and cannot be
         * filtered back out of a response, so a sweep either pays one inference
         * per value or fetches the candidate set with suppression almost off
         * (`overlap` near 1) and replays NMS locally. The second is what
         * scripts/overlap-sweep.mjs does, which is why this parameter exists.
         */
        const overlap =
            typeof body?.overlap === 'number' && body.overlap > 0 && body.overlap <= 1
                ? body.overlap
                : undefined;

        const counted = await countFullImage(
            fitted.b64,
            fitted.boxes,
            countImg,
            probeConfidence,
            overlap
        );

        // Optional: a per-stack staged-crop rescan of EVERY box, at the same
        // probe confidence — exactly what a `hybrid`-mode escalation calls for
        // one stack, done for all of them so a trigger sweep can pick any
        // (minCount, maxCount, maxConfidence) window offline afterwards. Uses
        // the UNPADDED `normalized`/`stackBoxes`/`img`, matching how
        // `countHybrid` calls it in runChipCount — the padded `fitted` frame is
        // a `countFullImage`-only concern.
        const rescan = body?.rescanStacks === true
            ? await countPerStack(normalized, stackBoxes, img, probeConfidence)
            : null;

        return NextResponse.json({
            image: { width: img.width, height: img.height },
            maxDim,
            autoFitTarget: target || null,
            autoFitPad: Number(fitted.padFactor.toFixed(3)),
            probeConfidence,
            boxes: fitted.boxes,
            // One entry per ASSIGNED detection. Sweeping is then: for threshold
            // T, a stack's count is how many of its detections scored >= T.
            overlap: overlap ?? null,
            detections: counted.detected.map((d, i) => ({
                stack: counted.chipStack[i],
                confidence: d.confidence,
                // Geometry is here so NMS can be REPLAYED offline at any
                // threshold from a single fetch at near-zero suppression.
                // Without it an overlap sweep costs one inference per value.
                cx: Number(d.center.x.toFixed(2)),
                cy: Number(d.center.y.toFixed(2)),
                w: Number(d.bbox.width.toFixed(2)),
                h: Number(d.bbox.height.toFixed(2)),
            })),
            // Detections outside every framing box AT THE PROBE CONFIDENCE. An
            // upper bound for higher thresholds, since some of these would
            // themselves be filtered out.
            droppedAtProbe: counted.dropped,
            // Only present when `rescanStacks` was requested. `stack` indexes
            // the SAME `boxes` array as `detections` above, but the geometry
            // here is in the UNPADDED normalized frame (countPerStack's own
            // space) rather than `fitted`'s padded one — fine for a confidence
            // sweep, which never compares the two coordinate spaces, but do not
            // mix cx/cy/w/h between `detections` and `perStackDetections`.
            ...(rescan ? {
                perStackDetections: rescan.detected.map((d, i) => ({
                    stack: rescan.chipStack[i],
                    confidence: d.confidence,
                    cx: Number(d.center.x.toFixed(2)),
                    cy: Number(d.center.y.toFixed(2)),
                    w: Number(d.bbox.width.toFixed(2)),
                    h: Number(d.bbox.height.toFixed(2)),
                })),
            } : {}),
        });
    } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
}
