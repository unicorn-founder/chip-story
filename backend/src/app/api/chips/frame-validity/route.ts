// app/api/chips/frame-validity/route.ts
//
// Validates that a captured shot is a single horizontal row of side-by-side stacks,
// using the chips-story-framing detector. Arrangement is judged from box geometry --
// the check the on-device pixel heuristic couldn't do, since it needs to localise
// individual stacks.
//
// Contract:
//   POST { imageUrl: string, eventId: string } -> { valid: boolean, reason?: string }
//
// THRESHOLDS below are reasoned starting points, NOT calibrated against this model's
// real output. Run it on your 5 good + 6 bad shots and adjust before trusting it.

import {NextRequest, NextResponse} from 'next/server';
import {runSegmentation, RoboflowPrediction} from '@/app/lib/roboflow';

// Base64 conversion needs the Node runtime (Buffer), not edge.
export const runtime = 'nodejs';

// The detector is a separate model from your segmentation models, hence its own env.
// e.g. ROBOFLOW_FRAMING_MODEL_ID = "chips-story-framing", ROBOFLOW_FRAMING_VERSION = "3"
const FRAMING_MODEL_ID = "framing-detector";
const FRAMING_VERSION = "2";

// -- Tunable thresholds --
const MIN_CONFIDENCE = 0.40;        // drop low-confidence detections (response confidence is 0-1)
const MIN_BOX_AREA_FRAC = 0.004;    // drop specks / distant background chips (frac of image area)
const BASE_SPREAD_FACTOR = 0.7;     // stack bottoms must sit within ~1.2 chip-widths of a common line
const OVERLAP_MAX = 0.6;            // adjacent horizontal overlap beyond this = bunched / behind each other
const WIDTH_CV_MAX = 0.55;          // width spread (perspective) beyond this = receding / mixed distances

interface Validity {
    valid: boolean;
    reason?: string;
}

const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const std = (xs: number[]) => {
    const m = mean(xs);
    return Math.sqrt(mean(xs.map(x => (x - m) * (x - m))));
};

function validateArrangement(stacks: RoboflowPrediction[]): Validity {
    if (stacks.length === 0) {
        return {valid: false, reason: "We couldn't find any chip stacks. Line them up inside the box and retake."};
    }
    // A single side-on stack (any height, incl. one chip on edge) is fine to count.
    if (stacks.length === 1) {
        return {valid: true};
    }

    const widths = stacks.map(s => s.width);
    const medianW = median(widths);

    // 1) Base alignment: side-on stacks in a row sit on a common table line, so their
    //    bottom edges align. A receding / depth arrangement staggers them.
    const bottoms = stacks.map(s => s.y + s.height / 2);
    const baseSpread = Math.max(...bottoms) - Math.min(...bottoms);
    if (baseSpread > BASE_SPREAD_FACTOR * medianW) {
        return {valid: false, reason: 'Lay your stacks in a single row, side by side, then retake.'};
    }

    // 2) Horizontal overlap: side-by-side stacks barely touch; a clump has stacks
    //    sitting in front of / behind each other (heavy x-overlap).
    const sorted = [...stacks].sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1];
        const b = sorted[i];
        const aRight = a.x + a.width / 2;
        const bLeft = b.x - b.width / 2;
        const overlap = aRight - bLeft;                 // > 0 means the boxes overlap in x
        const frac = overlap / Math.min(a.width, b.width);
        if (frac > OVERLAP_MAX) {
            return {valid: false, reason: 'Your stacks are bunched together. Spread them into one row, side by side.'};
        }
    }

    // 3) Width consistency: same-distance chips share a diameter; big perspective size
    //    differences mean some stacks are much closer than others (receding shot).
    const cv = std(widths) / mean(widths);
    if (cv > WIDTH_CV_MAX) {
        return {valid: false, reason: 'Some stacks look closer than others. Line them up at the same distance and retake.'};
    }

    return {valid: true};
}

async function fetchAsBase64(imageUrl: string): Promise<string> {
    const res = await fetch(imageUrl);
    if (!res.ok) throw new Error(`Could not fetch image (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.toString('base64'); // raw base64, no data: prefix (what runSegmentation expects)
}

export async function POST(req: NextRequest) {
    try {
        const {imageUrl} = await req.json();
        console.log(imageUrl)
        if (!imageUrl) {
            return NextResponse.json({error: 'imageUrl is required'}, {status: 400});
        }
        if (!FRAMING_MODEL_ID || !FRAMING_VERSION) {
            return NextResponse.json({error: 'Detector is not configured'}, {status: 500});
        }

        const base64 = await fetchAsBase64(imageUrl);

        // runSegmentation is a generic inference call; for the detection model the
        // predictions carry bbox + class (points will just be empty).
        const detection = await runSegmentation(base64, {
            modelId: FRAMING_MODEL_ID,
            version: FRAMING_VERSION,
            confidence: Math.round(MIN_CONFIDENCE * 100),
        });

        const imageArea = detection.image
            ? detection.image.width * detection.image.height
            : 0;

        // Keep only confident `stack` detections, dropping specks / distant background.
        const stacks = detection.predictions.filter((p) => {
            if (p.confidence < MIN_CONFIDENCE) return false;
            if (imageArea > 0 && (p.width * p.height) / imageArea < MIN_BOX_AREA_FRAC) return false;
            return true;
        });

        console.log(stacks)

        const result = validateArrangement(stacks);

        // stackCount is extra context for logging / the data loop; the app reads valid + reason.
        return NextResponse.json({...result, stackCount: stacks.length});
    } catch (e: any) {
        console.error('frame-validity error:', e);
        // Surface as an error so the app shows retry / enter-manually rather than
        // silently passing or failing the shot.
        return NextResponse.json({error: e?.message ?? 'Validation failed'}, {status: 502});
    }
}