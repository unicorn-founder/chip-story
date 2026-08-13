// app/lib/count-pipeline.ts
//
// The chip counting pipeline, lifted verbatim out of app/api/chips/count/route.ts
// so the internal (event-backed) route and the public API (/api/v1/count, where
// denominations arrive inline) run exactly the same code. Nothing about the
// algorithm or its tuned constants changed in the move — only the I/O at the
// edges, which now lives in the callers.
//
// Assigns each detected stack box a DENOMINATION (and a human colour name) by
// asking Claude to read the value printed on its top-facing chip, and a COUNT
// from per-chip segmentation. Denomination resolution is tiered:
//   1. OCR  — the printed value, read clearly. Trusted UNLESS it fails the
//      colour-consistency gate.
//   2. colorName — Claude's holistic colour read, accepted only when that name
//      uniquely identifies a registered denomination (flagged needsReview).
//   3. colorMatch — Delta-E edge sampling fallback for whatever's left (flagged
//      needsReview).
//
// COUNTING (per-stack inference):
//   Rather than running the chip segmentation once over the whole frame, each
//   stack is cropped into its own isolated band and segmented on its own. The
//   crop's horizontal extent is clamped to the midpoint between this stack's
//   near edge and its nearest neighbour's near edge on each side, so a stack's
//   crop never reaches into the stack beside it. Each crop is then composited
//   onto a black canvas the size of the whole normalised frame, with the stack
//   SCALED so its height occupies a fixed target fraction of the canvas (~18%),
//   centred. This reproduces the standalone black image that counts correctly:
//   the model fires on "a small stack in a large frame" at a consistent apparent
//   size, regardless of the stack's physical height. Native scale tied apparent
//   size to physical height, so short stacks (~11%) fell under the model's
//   detection threshold and returned 0 even when OCR read the face fine; the
//   per-stack scale normalises that out. Detections are mapped back to
//   full-image coordinates (undo scale + paste offset) and merged; a chip's
//   stack is known by construction (the crop it came from).

import sharp from 'sharp';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { runSegmentation, RoboflowResponse } from '@/app/lib/roboflow';
import { decodeImage, sampleColorInPolygon, DecodedImage } from '@/app/lib/color';
import { classifyChips, StackBox, DetectedChip, EventChip } from '@/app/lib/match';
import {
    filterStacks,
    validateArrangement,
    FRAMING_MODEL_ID,
    FRAMING_VERSION,
    FRAMING_STACK_CLASS,
    FRAMING_MIN_CONF,
} from '@/app/lib/framing';

export const MAX_DIM = 1600;
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

/**
 * Thrown when `framingCheck: 'strict'` and the photo isn't a single row of
 * side-by-side stacks. Raised BEFORE the per-stack segmentation and OCR calls,
 * so a rejected photo costs one framing inference rather than a full count.
 */
export class FramingError extends Error {
    readonly code = 'invalid_framing';
    constructor(
        message: string,
        readonly stackCount: number
    ) {
        super(message);
        this.name = 'FramingError';
    }
}

const FACE_HEIGHT_FRAC = 0.85;
const FACE_PAD_FRAC = 0.06;
const FACE_WIDTH_FRAC = 0.7;
const FACE_OUT_WIDTH = 384;
const SNAP_MAX_LOG_RATIO = 0.4;

const FACE_DESKEW_MIN = 1.0;
const FACE_DESKEW_MAX = 2.4;

// Per-stack chip segmentation.
//
// EXPORTED as the single source of truth for which counting model is live.
// Two older routes used to name the model inline and had silently drifted to
// v18 and v23 while this one moved on; importing from here means a version bump
// lands everywhere at once instead of relying on someone grepping for it.
export const STACK_COUNT_MODEL_ID = 'felixs-workspace-cvkfl';
export const STACK_COUNT_VERSION = 'stack-count-inzqf-50-yolov8s-seg-t1';
// Tuned default. Overridable per call ONLY so the eval can sweep it — see
// `segConfidence` in runChipCount's options. Recall (94.7%) is well below
// precision (98.2%), which is the signature of a threshold set too high: there
// is precision headroom to spend buying back missed chips.
export const STACK_SEG_CONFIDENCE = 0.65;
const STACK_SEG_OVERLAP = 0.8;
const STACK_CROP_PAD_X_FRAC = 0.1; // horizontal padding, capped by neighbour midpoint
const STACK_CROP_PAD_Y_FRAC = 0.28; // vertical headroom so top/bottom chips aren't clipped

// Apparent-size normalisation. Each stack crop is composited onto a black canvas
// the size of the whole normalised frame, but first SCALED so the stack box's
// height is STACK_TARGET_HEIGHT_FRAC of the canvas height — the apparent size at
// which the model counts reliably (measured from the standalone that worked).
// The scale is clamped to [1, STACK_SCALE_MAX]: never downscale, and cap upscale
// so short stacks don't blur into mush. If counts drop, these are the two knobs —
// nudge TARGET toward 0.15 if 0.18 overshoots; lower SCALE_MAX if short stacks
// over-segment when blown up.
const STACK_TARGET_HEIGHT_FRAC = 0.18;
const STACK_SCALE_MAX = 2.5;

/**
 * Counting-confidence gate for needsReview.
 *
 * `needsReview` used to key off denomination provenance alone
 * (`source !== 'ocr' || colorConflict`) and never looked at the count. That made
 * the whole counting half of every stack unauditable by construction: measured
 * on the eval set, 165 of 411 wrong stacks (40%) were wrong ONLY in their count
 * with the denomination right, and every single unflagged error was of that
 * shape — OCR-sourced, value correct, count wrong. On stacks where OCR works,
 * four out of five errors were invisible to the rule.
 *
 * Two signals close most of that, both computable from data already in hand:
 *
 *  1. A detected stack box that segmented to ZERO chips. The box exists because
 *     something was there, so zero is self-contradictory. 55 of 57 such stacks
 *     had chips in ground truth — 96.5% precision, and they carried 26% of all
 *     missed chips.
 *  2. Chips in a stack sit at near-constant pitch, so the largest vertical gap
 *     between consecutive chip centres should be close to the median gap. A
 *     ratio well above 1 means a chip was skipped in the middle. At 1.6 this
 *     ran 86.2% precision; loosening to 1.5 or 1.4 multiplied false alarms
 *     (1 → 2 → 5) for little extra recall.
 *
 * Together, on the stacks the old rule left unflagged, they caught 19 of 43
 * errors for a single false alarm across 62 clean stacks. Needs 3+ chips for a
 * median gap to exist, which is the structural ceiling on this signal.
 */
const COUNT_GAP_RATIO_MAX = 1.6;
const COUNT_GAP_MIN_CHIPS = 3;

/** Largest consecutive gap over the median, for chips stacked along y. Null when
 *  there are too few chips for a median gap to mean anything. */
function chipGapRatio(chipCentresY: number[]): number | null {
    if (chipCentresY.length < COUNT_GAP_MIN_CHIPS) return null;
    const sorted = [...chipCentresY].sort((a, b) => a - b);
    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i] - sorted[i - 1]);
    const ordered = [...gaps].sort((a, b) => a - b);
    const mid = Math.floor(ordered.length / 2);
    const median = ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
    if (!(median > 0)) return null;
    return Math.max(...gaps) / median;
}

const labelSchema = z.object({
    value: z.number().int().positive().optional(),
    colorName: z.string(),
});

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/**
 * Step 1 of the pipeline, extracted so callers can reproduce it exactly.
 *
 * `.rotate()` is the load-bearing part: it applies EXIF orientation, and the
 * framing check judges a HORIZONTAL arrangement, so a photo carrying rotation
 * metadata gets a different verdict depending on whether this ran. Anything
 * evaluating the framing decision must normalise the same way or it is
 * measuring a different function than the one in production.
 */
export async function normalizeForPipeline(original: Buffer): Promise<Buffer> {
    return sharp(original)
        .rotate()
        .resize({ width: MAX_DIM, height: MAX_DIM, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 90 })
        .toBuffer();
}

/** Crop the top-face region of a stack box to a colour JPEG, base64-encoded.
 *  Applies a per-stack vertical deskew to un-foreshorten the elliptical face.
 *
 *  Exported so the eval harness can regenerate the exact crop the OCR step saw
 *  for a stored run, rather than keeping every base64 crop in Postgres. Used
 *  read-only there — the pipeline's own call is unchanged. */
export async function cropTopFaceB64(
    normalized: Buffer,
    box: StackBox,
    W: number,
    H: number
): Promise<string> {
    const cropW = box.width * FACE_WIDTH_FRAC;
    const padY = box.height * FACE_PAD_FRAC;
    const left = clampInt(box.x - cropW / 2, 0, W - 1);
    const top = clampInt(box.y - box.height / 2 - padY, 0, H - 1);
    const width = clampInt(cropW, 1, W - left);
    const height = clampInt(
        Math.min(box.height, box.width * FACE_HEIGHT_FRAC) + 2 * padY,
        1,
        H - top
    );

    const faceMinor = Math.min(box.height, box.width * FACE_HEIGHT_FRAC);
    const stretch = Math.max(
        FACE_DESKEW_MIN,
        Math.min(FACE_DESKEW_MAX, faceMinor > 0 ? box.width / faceMinor : 1)
    );

    const baseScale = FACE_OUT_WIDTH / width;
    const outHeight = clampInt(height * baseScale * stretch, 1, 4096);

    const out = await sharp(normalized)
        .extract({ left, top, width, height })
        .resize({ width: FACE_OUT_WIDTH, height: outHeight, fit: 'fill' })
        .sharpen()
        .jpeg({ quality: 85 })
        .toBuffer();
    return out.toString('base64');
}

export interface CropRegion {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** Compute an isolated crop band for one stack: its framing box plus padding,
 *  with the horizontal extent clamped to the midpoint between this stack's NEAR
 *  edge and its nearest neighbour's NEAR edge on each side, so adjacent stacks
 *  never share pixels. Edge-midpoints (not centre-midpoints): when two boxes are
 *  separated this splits the gap, giving each crop breathing room; when they
 *  overlap it splits the overlap, which is the closest each can get without
 *  leaking. This avoids the artefact where a centre-midpoint clamp cut a few px
 *  INTO a stack's own box when neighbours overlapped. */
function stackCropRegion(
    box: StackBox,
    boxes: StackBox[],
    selfIdx: number,
    W: number,
    H: number
): CropRegion {
    const cx = box.x;
    const ownLeftEdge = box.x - box.width / 2;
    const ownRightEdge = box.x + box.width / 2;

    let left = ownLeftEdge - box.width * STACK_CROP_PAD_X_FRAC;
    let right = ownRightEdge + box.width * STACK_CROP_PAD_X_FRAC;
    const top = box.y - box.height / 2 - box.height * STACK_CROP_PAD_Y_FRAC;
    const bottom = box.y + box.height / 2 + box.height * STACK_CROP_PAD_Y_FRAC;

    let leftBound = -Infinity;
    let rightBound = Infinity;
    boxes.forEach((b, j) => {
        if (j === selfIdx) return;
        if (b.x < cx) {
            // left neighbour: split between its right edge and our left edge
            const bound = ((b.x + b.width / 2) + ownLeftEdge) / 2;
            leftBound = Math.max(leftBound, bound);
        } else if (b.x > cx) {
            // right neighbour: split between our right edge and its left edge
            const bound = (ownRightEdge + (b.x - b.width / 2)) / 2;
            rightBound = Math.min(rightBound, bound);
        }
    });
    left = Math.max(left, leftBound);
    right = Math.min(right, rightBound);

    const L = clampInt(left, 0, W - 1);
    const T = clampInt(top, 0, H - 1);
    const R = clampInt(right, L + 1, W);
    const B = clampInt(bottom, T + 1, H);
    return { left: L, top: T, width: R - L, height: B - T };
}

interface StackCrop {
    seg: RoboflowResponse;
    s: number;  // scale applied to the crop before pasting (crop-px -> canvas-px)
    mx: number; // x offset of the SCALED crop within the full-frame canvas (px)
    my: number; // y offset of the SCALED crop within the full-frame canvas (px)
}

/** Crop one stack band, SCALE it so the stack box's height occupies
 *  STACK_TARGET_HEIGHT_FRAC of the canvas, and composite it centred onto a black
 *  canvas the size of the whole normalised frame (W×H). This reproduces the
 *  standalone black image that counts correctly — a small stack in a large frame
 *  — at a CONSISTENT apparent size across stacks of differing physical height,
 *  which is what native-scale pasting failed to do (short stacks landed too
 *  small to detect). Returns the scale + paste offset so detections map back. */
async function segmentStackCrop(
    normalized: Buffer,
    cr: CropRegion,
    box: StackBox,
    W: number,
    H: number,
    segConfidence: number
): Promise<StackCrop> {
    // Scale so the STACK (box.height, not the padded crop) hits the target
    // fraction. Clamp to [1, SCALE_MAX] and to whatever still fits the canvas.
    const targetH = STACK_TARGET_HEIGHT_FRAC * H;
    const sByStack = box.height > 0 ? targetH / box.height : 1;
    const sFit = Math.min(W / cr.width, H / cr.height);
    const s = Math.max(1, Math.min(sByStack, STACK_SCALE_MAX, sFit));

    const sw = Math.max(1, Math.round(cr.width * s));
    const sh = Math.max(1, Math.round(cr.height * s));

    const scaledCrop = await sharp(normalized)
        .extract({ left: cr.left, top: cr.top, width: cr.width, height: cr.height })
        .resize({ width: sw, height: sh, fit: 'fill' })
        .png()
        .toBuffer();

    const mx = Math.round((W - sw) / 2);
    const my = Math.round((H - sh) / 2);

    const canvas = await sharp({
        create: { width: W, height: H, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
        .composite([{ input: scaledCrop, left: mx, top: my }])
        .jpeg({ quality: 90 })
        .toBuffer();

    const seg = await runSegmentation(canvas.toString('base64'), {
        modelId: STACK_COUNT_MODEL_ID,
        version: STACK_COUNT_VERSION,
        confidence: segConfidence,
        overlap: STACK_SEG_OVERLAP,
    });
    return { seg, s, mx, my };
}

/**
 * Outcome of one OCR read. THREE outcomes, not two.
 *
 * `abstained` is the model doing its job — the prompt tells it to omit a value
 * it cannot read cleanly, so a lower tier can pick the stack up flagged.
 * `failed` is the call never happening: a gateway 402, a timeout, a bad key.
 *
 * These used to collapse into a single `null`. That made an OUTAGE look exactly
 * like caution: every stack fell through to the colour fallbacks, the response
 * looked normal, and the eval counted thousands of infrastructure errors as
 * deliberate abstentions. Keeping them apart is what makes the difference
 * observable — from the API response and from stored eval data alike.
 */
export type OcrStatus = 'read' | 'abstained' | 'failed';

type LabelRead =
    | { ok: true; value?: number; colorName: string }
    | { ok: false; error: string };

/** Ask Claude only for the denomination + human colour name of one chip face.
 *  Called concurrently across all stacks via Promise.all. */
async function readLabel(
    base64: string,
    knownValues: number[]
): Promise<LabelRead> {
    const allowed = [...knownValues]
        .sort((a, b) => a - b)
        .map((v) => v.toLocaleString('en-US'))
        .join(', ');
    try {
        const { output } = await generateText({
            model: 'anthropic/claude-sonnet-4.6',
            messages: [
                {
                    role: 'user',
                    content: [
                        { type: 'image', image: base64, mediaType: 'image/jpeg' },
                        {
                            type: 'text',
                            text: `
This image shows the printed face of a single poker chip, cropped from a photo of
a stack on a table. Read its denomination.

The denomination is EXACTLY ONE of these allowed values: ${allowed}.
Return that value as an integer with no commas (e.g. 5000, not "5,000").

The face may be hard to read, and that is expected:
- It may be ROTATED — sideways or fully upside-down. Read the number in whatever
  orientation it appears; do not assume it is upright.
- It may have GLARE or a specular highlight covering part of the number. Read only
  the digits you can actually see.
- It may be too blurred, too angled, too small, or too obscured to read at all.

Read the full printed number carefully, including EVERY trailing zero. These
values differ only by digit count — 500 vs 5000 vs 25000 — so count the zeros and
commas before deciding. "5,000" is 5000, not 500.

Do NOT guess. It is correct and expected to leave the value out when you are not
sure. OMIT "value" entirely if: glare or blur hides any digit, the number is only
partially visible, you are inferring digits you cannot clearly see, or you would
otherwise be picking between two allowed values. A confident wrong number is far
worse than no number — when in doubt, omit it. Only return "value" when you can
clearly read the whole number and it matches one of the allowed values.

Always return "colorName": a simple English name for the chip's dominant edge/rim
colour (e.g. Red, Orange, Pink, Gold, Yellow, Green, Blue, Purple, Black, White,
Gray). Do NOT return a hex colour.
              `.trim(),
                        },
                    ],
                },
            ],
            output: Output.object({ schema: labelSchema }),
        });
        return { ok: true, value: output.value, colorName: output.colorName };
    } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        console.error('[count-pipeline] label read failed', e);
        return { ok: false, error };
    }
}

/** Map a read value to one of the registered denominations. */
function snapToKnownValue(parsed: number | undefined | null, known: number[]): number | null {
    if (parsed == null || !Number.isFinite(parsed) || parsed <= 0) return null;
    if (known.includes(parsed)) return parsed;
    let best: number | null = null;
    let bestErr = Infinity;
    for (const k of known) {
        const err = Math.abs(Math.log(parsed / k));
        if (err < bestErr) {
            bestErr = err;
            best = k;
        }
    }
    return bestErr <= SNAP_MAX_LOG_RATIO ? best : null;
}

/** Map Claude's read colour NAME to a denomination, but only when that name
 *  uniquely identifies one registered chip. */
function snapByColorName(
    name: string | null | undefined,
    eventChips: { value: number; color_name: string | null }[]
): number | null {
    if (!name) return null;
    const target = name.trim().toLowerCase();
    const values = new Set(
        eventChips
            .filter((c) => (c.color_name ?? '').trim().toLowerCase() === target)
            .map((c) => Number(c.value))
    );
    return values.size === 1 ? [...values][0] : null;
}

/** The registered colour name(s) for a given denomination value. */
function colorNamesForValue(
    value: number,
    eventChips: { value: number; color_name: string | null }[]
): Set<string> {
    return new Set(
        eventChips
            .filter((c) => Number(c.value) === value)
            .map((c) => (c.color_name ?? '').trim().toLowerCase())
            .filter(Boolean)
    );
}

/** Colour-consistency check for an OCR-read value (flag-only). */
function checkOcrColor(
    ocrValue: number,
    seenColorName: string | null | undefined,
    eventChips: { value: number; color_name: string | null }[]
): { needsReview: boolean } {
    const seen = (seenColorName ?? '').trim().toLowerCase();
    if (!seen) return { needsReview: false };

    const expected = colorNamesForValue(ocrValue, eventChips);
    if (expected.size === 0) return { needsReview: false };
    if (expected.has(seen)) return { needsReview: false };

    return { needsReview: true };
}

export interface DenominationTally {
    eventChipId: string | null;
    value: number;
    colorName: string | null;
    color: string | null;
    count: number;
    subtotal: number;
    needsReview: boolean;
    alternative: null;
}

export interface StackSummary {
    totalChips: number;
    matched: number;
    unmatched: number;
    totalValue: number;
    byDenomination: DenominationTally[];
}

function buildSummary(
    stacks: { value: number | null; count: number; needsReview?: boolean }[],
    eventChips: { id: string; value: number; color: string | null; color_name: string | null }[]
): StackSummary {
    const metaByValue = new Map<number, { id: string; color: string | null; colorName: string | null }>();
    for (const ec of eventChips) {
        if (!metaByValue.has(ec.value)) {
            metaByValue.set(ec.value, { id: ec.id, color: ec.color, colorName: ec.color_name });
        }
    }

    const tallies = new Map<number, DenominationTally>();
    let totalChips = 0;
    let unmatched = 0;
    let totalValue = 0;

    for (const st of stacks) {
        totalChips += st.count;
        if (st.value == null) {
            unmatched += st.count;
            continue;
        }
        totalValue += st.value * st.count;
        const cur = tallies.get(st.value);
        if (cur) {
            cur.count += st.count;
            cur.subtotal += st.value * st.count;
            if (st.needsReview) cur.needsReview = true;
        } else {
            const meta = metaByValue.get(st.value);
            tallies.set(st.value, {
                eventChipId: meta?.id ?? null,
                value: st.value,
                colorName: meta?.colorName ?? null,
                color: meta?.color ?? null,
                count: st.count,
                subtotal: st.value * st.count,
                needsReview: !!st.needsReview,
                alternative: null,
            });
        }
    }

    return {
        totalChips,
        matched: totalChips - unmatched,
        unmatched,
        totalValue,
        byDenomination: [...tallies.values()].sort((a, b) => b.value - a.value),
    };
}

/** A registered denomination. Shaped like a row of `event_chips` because that is
 *  where the internal caller gets them; the public API synthesises the same
 *  shape from the caller's inline `denominations` array. */
export interface PipelineChip {
    id: string;
    value: number;
    color: string | null;
    color_name: string | null;
}

export interface CountedChip {
    id: string;
    class: string;
    confidence: number;
    center: { x: number; y: number };
    bbox: { width: number; height: number };
    stackId: number | null;
    match: {
        eventChipId: string;
        value: number;
        colorName: string | null;
        color: string | null;
        score: number | null;
    } | null;
}

export interface DebugStack {
    stackId: number;
    box: StackBox;
    chipCropRegion: CropRegion;
    count: number;
    rawValue: number | null;
    colorName: string | null;
    value: number | null;
    source: 'ocr' | 'colorName' | 'colorMatch' | null;
    /** Whether OCR read a value, declined to, or never ran. `failed` means the
     *  denomination fell to a colour fallback for an infrastructure reason, not
     *  because the chip face was hard to read. */
    ocrStatus: OcrStatus;
    needsReview: boolean;
    /** Why the flag fired. Empty when it did not. Lets triage tell a weak
     *  denomination apart from a suspicious count instead of guessing. */
    reviewReasons: string[];
    /** Largest chip gap over the median, or null with fewer than 3 chips. */
    gapRatio: number | null;
    cropDataUrl: string;
}

/**
 * How the OCR tier fared across this image.
 *
 * `failed > 0` means the result is DEGRADED: those stacks were resolved by
 * colour matching, which is materially less accurate and exists only as a
 * fallback. Surfaced on every response so a caller — or an eval — can tell a
 * normal count from one produced while the primary path was down, instead of
 * inferring it from an unexplained collapse in accuracy.
 */
export interface OcrHealth {
    attempted: number;
    read: number;
    abstained: number;
    failed: number;
    /** First error seen, for diagnosis. Same message repeats across stacks. */
    error: string | null;
}

export interface CountResult {
    total: number;
    denominations: { value: number; count: number; color: string | null; needsReview: boolean }[];
    /** Number of individual chips detected across every stack. */
    count: number;
    stackCount: number;
    /** OCR tier health. `failed > 0` means this count is degraded — see OcrHealth. */
    ocr: OcrHealth;
    image: { width: number; height: number };
    summary: StackSummary;
    chips: CountedChip[];
    /** Per-stack resolution, for the internal review tooling only. */
    debug?: DebugStack[];
    /** Per-stack breakdown — the shape the public API returns. */
    stacks: {
        stackId: number;
        value: number | null;
        count: number;
        subtotal: number;
        colorName: string | null;
        source: 'ocr' | 'colorName' | 'colorMatch' | null;
        needsReview: boolean;
        reviewReasons: string[];
        box: StackBox;
    }[];
}

/**
 * Count and value a photographed set of chip stacks.
 *
 * @param original   Raw image bytes (any format sharp reads). Normalised here.
 * @param eventChips The denominations in play. Must be non-empty — the OCR
 *                   prompt is constrained to exactly these values.
 */
export async function runChipCount(
    original: Buffer,
    eventChips: PipelineChip[],
    opts: {
        debug?: boolean;
        /**
         * 'strict' — drop sub-threshold specks and require a single row of
         *   side-by-side stacks, throwing FramingError otherwise. What the
         *   public API uses: the counting model is calibrated for that
         *   arrangement, and on anything else it returns a confident wrong
         *   number rather than an obvious failure.
         *
         * 'none' (default) — no arrangement check and no minimum-area filter.
         *   Preserves the historical behaviour of /api/chips/count, which the
         *   review tooling relies on to inspect deliberately awkward shots.
         */
        framingCheck?: 'none' | 'strict';
        /**
         * Fired once framing has passed, immediately before the expensive phase
         * (per-stack segmentation + OCR, several seconds). /api/chips/scan uses
         * it to flush a "framing ok" line to the app so the UI can flip from
         * "Checking framing…" to "Counting chips…" at the moment it's true,
         * rather than guessing.
         *
         * Rejections do not call this — they throw FramingError instead, which
         * carries the same stackCount.
         */
        onFramingPassed?: (stackCount: number) => void;
        /**
         * Per-chip segmentation confidence, 0-1. Defaults to the tuned
         * STACK_SEG_CONFIDENCE. Exists so the eval can sweep it against ground
         * truth rather than the constant being changed blind; production
         * callers should leave it alone.
         */
        segConfidence?: number;
    } = {}
): Promise<CountResult> {
    const framingCheck = opts.framingCheck ?? 'none';
    const segConfidence = Math.min(1, Math.max(0.01, opts.segConfidence ?? STACK_SEG_CONFIDENCE));
    if (eventChips.length === 0) {
        throw new Error('At least one denomination is required.');
    }
    const knownValues: number[] = [...new Set(eventChips.map((c) => Number(c.value)))];

    // 1. Normalize the photo.
    const normalized = await normalizeForPipeline(original);
    const normalizedB64 = normalized.toString('base64');

    // 2. Framing + image decode concurrently. Chip segmentation runs PER STACK
    //    (3–5 below), not once over the whole frame.
    const [frameSeg, img]: [RoboflowResponse, DecodedImage] = await Promise.all([
        runSegmentation(normalizedB64, {
            modelId: FRAMING_MODEL_ID,
            version: FRAMING_VERSION,
            confidence: Math.round(FRAMING_MIN_CONF * 100),
        }),
        decodeImage(normalized),
    ]);

    // 3. Stack boxes in decoded-image space.
    //
    //    Under 'strict', filterStacks additionally drops boxes below
    //    MIN_BOX_AREA_FRAC — specks and chip stacks on a neighbouring table
    //    that would otherwise be counted as if they were the subject.
    const frameArea = frameSeg.image.width * frameSeg.image.height;
    const framePreds =
        framingCheck === 'strict'
            ? filterStacks(frameSeg.predictions, frameArea)
            : frameSeg.predictions.filter(
                  (p) => p.class === FRAMING_STACK_CLASS && p.confidence >= FRAMING_MIN_CONF
              );

    if (framingCheck === 'strict') {
        // Judge arrangement in the detector's own pixel space, before scaling —
        // the same space frame-validity and /api/chips/scan use, so all three
        // agree on a given photo.
        const validity = validateArrangement(framePreds);
        if (!validity.valid) {
            throw new FramingError(
                validity.reason ?? 'The photo is not a single row of side-by-side stacks.',
                framePreds.length
            );
        }
    }

    const fx = frameSeg.image.width ? img.width / frameSeg.image.width : 1;
    const fy = frameSeg.image.height ? img.height / frameSeg.image.height : 1;
    const stackBoxes: StackBox[] = framePreds.map((p) => ({
        x: p.x * fx,
        y: p.y * fy,
        width: p.width * fx,
        height: p.height * fy,
    }));

    // Everything above is one framing inference; everything below is N stack
    // segmentations plus N OCR reads. This is the seam a streaming caller wants.
    opts.onFramingPassed?.(stackBoxes.length);

    // 4. Per-stack crop bands (neighbour-edge-midpoint clamped — see stackCropRegion).
    const cropRegions = stackBoxes.map((b, i) =>
        stackCropRegion(b, stackBoxes, i, img.width, img.height)
    );

    // Top-face crops (CPU/sharp) for OCR — needed before we fire the reads.
    const crops = await Promise.all(
        stackBoxes.map((box) => cropTopFaceB64(normalized, box, img.width, img.height))
    );

    // 5. Counting segmentations (per stack, scaled + black-padded) and OCR label
    //    reads run CONCURRENTLY — two network phases overlapped into one round trip.
    const [cropSegs, labels] = await Promise.all([
        Promise.all(
            cropRegions.map((cr, i) =>
                segmentStackCrop(normalized, cr, stackBoxes[i], img.width, img.height, segConfidence)
            )
        ),
        Promise.all(crops.map((b64) => readLabel(b64, knownValues))),
    ]);

    // 6. Map each crop's detections back into full decoded-image space and merge.
    //    Coordinates come back in the W×H black canvas, so we undo the resize to
    //    img-px (sc/scy), remove the paste offset (mx/my), undo the per-stack
    //    scale (/s) to land in crop-local px, then offset by the crop's position.
    //    A chip's stack is known by construction (its crop).
    const detected: {
        id: string;
        class: string;
        confidence: number;
        center: { x: number; y: number };
        bbox: { width: number; height: number };
        polygon: { x: number; y: number }[];
    }[] = [];
    const chipStack: number[] = [];
    cropSegs.forEach(({ seg: cseg, s, mx, my }, si) => {
        const cr = cropRegions[si];
        const sc = cseg.image.width ? img.width / cseg.image.width : 1;
        const scy = cseg.image.height ? img.height / cseg.image.height : 1;
        cseg.predictions.forEach((p, k) => {
            // canvas (sent) -> img-px -> paste offset removed -> unscale -> crop-local
            const lx = (p.x * sc - mx) / s;
            const ly = (p.y * scy - my) / s;
            // Drop anything whose centre lands in the black border (a spurious
            // detection, or a sliver of a neighbour) rather than on the stack.
            if (lx < -2 || ly < -2 || lx > cr.width + 2 || ly > cr.height + 2) return;
            detected.push({
                id: `${si}-${p.detection_id ?? k}`,
                class: p.class,
                confidence: p.confidence,
                center: { x: cr.left + lx, y: cr.top + ly },
                bbox: { width: (p.width * sc) / s, height: (p.height * scy) / s },
                polygon: (p.points ?? []).map((pt) => ({
                    x: cr.left + (pt.x * sc - mx) / s,
                    y: cr.top + (pt.y * scy - my) / s,
                })),
            });
            chipStack.push(si);
        });
    });

    // Stack membership by construction; counts are per-crop tallies.
    const chipBox = chipStack;
    const counts = stackBoxes.map((_, bi) => chipStack.filter((s) => s === bi).length);

    // Chip centres per stack, for the gap-ratio counting-confidence signal.
    const chipCentresByStack: number[][] = stackBoxes.map(() => []);
    detected.forEach((c, i) => {
        const bi = chipStack[i];
        if (bi >= 0) chipCentresByStack[bi].push(c.center.y);
    });

    // 7a. Resolve denominations via the tiered logic.
    const stacks = stackBoxes.map((box, i) => {
        const read = labels[i];
        const label = read.ok ? read : null;
        // Three-way, so an outage is never mistaken for caution downstream.
        const ocrStatus: OcrStatus = !read.ok ? 'failed' : read.value == null ? 'abstained' : 'read';

        let value = snapToKnownValue(label?.value, knownValues);
        let source: 'ocr' | 'colorName' | 'colorMatch' | null = value != null ? 'ocr' : null;

        let colorConflict = false;
        if (value != null) {
            colorConflict = checkOcrColor(value, label?.colorName, eventChips).needsReview;
        }

        if (value == null) {
            const byName = snapByColorName(label?.colorName, eventChips);
            if (byName != null) {
                value = byName;
                source = 'colorName';
            }
        }

        const count = counts[i];

        // Counting confidence — the half of every stack the old rule never
        // looked at. See COUNT_GAP_RATIO_MAX.
        const gapRatio = chipGapRatio(chipCentresByStack[i]);
        const reviewReasons: string[] = [];
        if (source !== 'ocr') reviewReasons.push(`denomination_from_${source ?? 'nothing'}`);
        if (colorConflict) reviewReasons.push('colour_conflicts_with_ocr');
        // A box was drawn because something was there; zero chips inside it is
        // self-contradictory, not a low count.
        if (count === 0) reviewReasons.push('zero_chips_in_detected_stack');
        if (gapRatio != null && gapRatio > COUNT_GAP_RATIO_MAX) reviewReasons.push('uneven_chip_spacing');

        // Explicit annotation: without it TS narrows `source` to whatever was
        // assigned above, and tier 3 below can't widen it back to 'colorMatch'.
        const stack: {
            box: StackBox;
            value: number | null;
            colorName: string | null;
            rawValue: number | null;
            ocrStatus: OcrStatus;
            count: number;
            subtotal: number;
            needsReview: boolean;
            reviewReasons: string[];
            gapRatio: number | null;
            source: 'ocr' | 'colorName' | 'colorMatch' | null;
            cropB64: string;
        } = {
            box,
            value,
            colorName: label?.colorName ?? null,
            rawValue: label?.value ?? null,
            ocrStatus,
            count,
            subtotal: value != null ? value * count : 0,
            needsReview: reviewReasons.length > 0,
            reviewReasons,
            gapRatio,
            source,
            cropB64: crops[i],
        };
        return stack;
    });

    // 7b. Colour-match fallback (tier 3) — only for stacks still unresolved.
    const unreadBoxes = stacks
        .map((s, i) => (s.value == null ? i : -1))
        .filter((i) => i >= 0);

    const fallbackValue = new Array<number | null>(stacks.length).fill(null);

    if (unreadBoxes.length > 0) {
        const fbDetected: DetectedChip[] = [];
        const fbChipBoxIdx: number[] = [];
        detected.forEach((c, i) => {
            const bi = chipBox[i];
            if (bi < 0 || !unreadBoxes.includes(bi)) return;
            fbDetected.push({
                id: c.id,
                class: c.class,
                confidence: c.confidence,
                center: c.center,
                bbox: c.bbox,
                color: sampleColorInPolygon(img, c.polygon),
            });
            fbChipBoxIdx.push(bi);
        });

        if (fbDetected.length > 0) {
            const onlyUnreadBoxes = unreadBoxes.map((bi) => stackBoxes[bi]);
            const { chips: classified } = classifyChips(
                fbDetected,
                eventChips as EventChip[],
                { stackBoxes: onlyUnreadBoxes }
            );
            const votes = new Map<number, Map<number, number>>();
            classified.forEach((cc, k) => {
                if (!cc.match) return;
                const bi = fbChipBoxIdx[k];
                const m = votes.get(bi) ?? new Map<number, number>();
                m.set(cc.match.value, (m.get(cc.match.value) ?? 0) + 1);
                votes.set(bi, m);
            });
            for (const [bi, m] of votes) {
                let bestVal: number | null = null;
                let bestN = -1;
                for (const [val, n] of m) if (n > bestN) { bestN = n; bestVal = val; }
                fallbackValue[bi] = bestVal;
            }
        }
    }

    stacks.forEach((s, i) => {
        if (s.value == null && fallbackValue[i] != null) {
            s.value = fallbackValue[i];
            s.subtotal = s.value! * s.count;
            s.needsReview = true;
            // Was already flagged for having no OCR value; restate the reason
            // now that the tier is known, so the list stays accurate.
            s.reviewReasons = s.reviewReasons.filter((r) => !r.startsWith('denomination_from_'));
            s.reviewReasons.unshift('denomination_from_colorMatch');
            s.source = 'colorMatch';
        }
    });

    // 8. Assemble result.
    const metaByValue = new Map<number, { id: string; color: string | null; colorName: string | null }>();
    for (const ec of eventChips) {
        if (!metaByValue.has(ec.value)) {
            metaByValue.set(ec.value, { id: ec.id, color: ec.color, colorName: ec.color_name });
        }
    }
    const stackValue = stacks.map((s) => s.value);

    const chips: CountedChip[] = detected.map((c, i) => {
        const bi = chipBox[i];
        const value = bi >= 0 ? stackValue[bi] : null;
        const meta = value != null ? metaByValue.get(value) : undefined;
        const match =
            value != null && meta
                ? {
                    eventChipId: meta.id,
                    value,
                    colorName: meta.colorName,
                    color: meta.color,
                    score: null as number | null,
                }
                : null;
        return {
            id: c.id,
            class: c.class,
            confidence: c.confidence,
            center: c.center,
            bbox: c.bbox,
            stackId: bi >= 0 ? bi : null,
            match,
        };
    });

    const denomMap = new Map<number, { value: number; count: number; color: string | null; needsReview: boolean }>();
    for (const s of stacks) {
        if (s.value == null) continue;
        const meta = metaByValue.get(s.value);
        const cur = denomMap.get(s.value);
        if (cur) {
            cur.count += s.count;
            if (s.needsReview) cur.needsReview = true;
        } else {
            denomMap.set(s.value, {
                value: s.value,
                count: s.count,
                color: meta?.color ?? null,
                needsReview: s.needsReview,
            });
        }
    }
    const denominations = [...denomMap.values()].sort((a, b) => b.value - a.value);
    const total = denominations.reduce((t, d) => t + d.value * d.count, 0);

    const ocrHealth: OcrHealth = {
        attempted: labels.length,
        read: stacks.filter((s) => s.ocrStatus === 'read').length,
        abstained: stacks.filter((s) => s.ocrStatus === 'abstained').length,
        failed: stacks.filter((s) => s.ocrStatus === 'failed').length,
        error: labels.find((l) => !l.ok)?.error ?? null,
    };
    if (ocrHealth.failed > 0) {
        // Loud in the log, because the response on its own still looks normal:
        // every failed stack quietly became a colour-match guess.
        console.error(
            `[count-pipeline] DEGRADED — OCR failed on ${ocrHealth.failed}/${ocrHealth.attempted} stacks; ` +
            `denominations fell back to colour matching. First error: ${ocrHealth.error}`
        );
    }

    return {
        total,
        denominations,
        count: detected.length,
        stackCount: stackBoxes.length,
        ocr: ocrHealth,
        image: { width: img.width, height: img.height },
        summary: buildSummary(stacks, eventChips),
        chips,
        stacks: stacks.map((s, i) => ({
            stackId: i,
            value: s.value,
            count: s.count,
            subtotal: s.subtotal,
            colorName: s.colorName,
            source: s.source,
            needsReview: s.needsReview,
            reviewReasons: s.reviewReasons,
            box: s.box,
        })),
        ...(opts.debug
            ? {
                debug: stacks.map((s, i) => ({
                    stackId: i,
                    box: s.box,
                    chipCropRegion: cropRegions[i],
                    count: s.count,
                    rawValue: s.rawValue,
                    colorName: s.colorName,
                    value: s.value,
                    source: s.source,
                    ocrStatus: s.ocrStatus,
                    needsReview: s.needsReview,
                    reviewReasons: s.reviewReasons,
                    gapRatio: s.gapRatio,
                    cropDataUrl: `data:image/jpeg;base64,${s.cropB64}`,
                })),
            }
            : {}),
    };
}
