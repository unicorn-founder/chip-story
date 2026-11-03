// app/api/chips/frame-validity/route.ts
//
// Validates that a captured shot is a single horizontal row of side-by-side
// stacks, using the framing detector. Arrangement is judged from box geometry —
// the check the on-device pixel heuristic couldn't do, since it needs to
// localise individual stacks.
//
// The thresholds and the validation itself live in app/lib/framing.ts, shared
// with /api/chips/scan and the strict mode of the counting pipeline. They used
// to be duplicated inline here; two copies of a calibrated threshold set is a
// drift waiting to happen.
//
// Contract:
//   POST { imageUrl: string } -> { valid: boolean, reason?: string, stackCount: number }

import {NextRequest, NextResponse} from 'next/server';
import {runSegmentation} from '@/app/lib/roboflow';
import {
    filterStacks,
    validateArrangement,
    FRAMING_MODEL_ID,
    FRAMING_VERSION,
    FRAMING_MIN_CONF,
} from '@/app/lib/framing';

// Base64 conversion needs the Node runtime (Buffer), not edge.
export const runtime = 'nodejs';

async function fetchAsBase64(imageUrl: string): Promise<string> {
    const res = await fetch(imageUrl);
    if (!res.ok) throw new Error(`Could not fetch image (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.toString('base64'); // raw base64, no data: prefix (what runSegmentation expects)
}

export async function POST(req: NextRequest) {
    try {
        const {imageUrl} = await req.json();
        if (!imageUrl) {
            return NextResponse.json({error: 'imageUrl is required'}, {status: 400});
        }
        const base64 = await fetchAsBase64(imageUrl);

        // runSegmentation is a generic inference call; for the detection model the
        // predictions carry bbox + class (points will just be empty).
        const detection = await runSegmentation(base64, {
            modelId: FRAMING_MODEL_ID,
            version: FRAMING_VERSION,
            confidence: Math.round(FRAMING_MIN_CONF * 100),
        });

        const imageArea = detection.image
            ? detection.image.width * detection.image.height
            : 0;

        const stacks = filterStacks(detection.predictions, imageArea);
        const result = validateArrangement(stacks);

        // stackCount is extra context for logging / the data loop; the app reads valid + reason.
        return NextResponse.json({...result, stackCount: stacks.length});
    } catch (e) {
        console.error('frame-validity error:', e);
        // Surface as an error so the app shows retry / enter-manually rather than
        // silently passing or failing the shot.
        const message = e instanceof Error ? e.message : 'Validation failed';
        return NextResponse.json({error: message}, {status: 502});
    }
}