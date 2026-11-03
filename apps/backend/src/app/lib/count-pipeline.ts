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
// COUNTING — three modes, switchable per call via `countMode`:
//
//   'fullImage' — THE DEFAULT since 2026-08-15. ONE segmentation over the whole
//     normalised frame; each detection is attributed to the framing box that
//     contains its centre, and anything outside every box is not counted. This
//     is what the counting model was trained on (whole table photos). Over all
//     258 labelled images it beat per-stack crops on stacks exact (77.4% ->
//     86.0%), images chip-exact (47.4% -> 68.6%), recall AND precision at once,
//     with chip MAE 0.429 -> 0.205 and zero-detects eliminated. It is also one
//     inference call per image instead of one per stack.
//
//   'hybrid' — full-image, then RE-SEGMENT the tall stacks through the staged
//     per-stack crop and replace their counts. MEASURED AND NOT SHIPPED: on the
//     311 stacks it escalated it fixed 44 and broke 31, left 212 counts
//     unchanged, and flipped money-weighted bias from +0.01% to +1.18% for a
//     value-error change inside noise. It does win +5.0pp on the 11-20 band and
//     lose 5.6pp on 21+, so a narrower trigger may yet be worth measuring.
//
//   'perStack' — the former default, kept for rollback and used by 'hybrid' for
//     its re-scan. Described below.
//
//   THRESHOLDS DO NOT TRANSFER between modes. STACK_SEG_CONFIDENCE is 0.7 for
//     'fullImage' and was 0.75 for 'perStack'; under 'fullImage' 0.75 is the
//     WORST of six thresholds swept. Move mode and threshold together, always.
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

/**
 * Longest edge every upload is resized to before anything looks at it.
 *
 * This is the ceiling on all resolution work: measured on the eval set, EVERY
 * stored photo is larger than this (typically 1920 on the long edge, some
 * 3264), so ~17% of linear resolution is discarded on a normal upload before
 * the first inference. That matters because counting accuracy tracks apparent
 * chip size closely — stacks at 12-14 px per chip run 76% exact against 94% at
 * 22+ — and 17% of linear size moves stacks between those bands.
 *
 * Overridable per call via `maxDim` so the eval can sweep it; production
 * callers should leave it alone until a sweep says otherwise.
 */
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
export const STACK_COUNT_VERSION = 'stack-count-inzqf-52-yolov8s-seg-t1';
// Tuned default, for the CURRENT default mode ('fullImage'). Overridable per
// call only so the eval can sweep it — see `segConfidence` in runChipCount.
//
// 0.6 sits in the money-optimal band. Swept over 240 images / 896 stacks:
// value error 3.3% (against 4.7% at 0.75 and 3.7% at 0.70) and a bias of
// +0.0%, i.e. essentially unbiased on total value — the live full-image run at
// this setting measured +0.01%. 85.9% stacks exact and 68.8% images exact are
// within a point of the exactness peak at 0.70 (86.4% / 70.8%), which is the
// trade: 0.70 wins slightly more perfect images, 0.60 is the one that does not
// systematically under-report money. It also matches what the /review page
// shows qualitatively.
//
// It was 0.75 under 'perStack', where that value is correct and was separately
// swept. The two do not transfer: under 'fullImage', 0.75 is the WORST of the
// six. Never move one of these without the other.
export const STACK_SEG_CONFIDENCE = 0.6;

/**
 * NMS threshold handed to Roboflow. SWEPT 2026-08-17 and 0.80 is the optimum —
 * this was the last constant in the file that had never been measured.
 *
 * Higher means LESS suppression, so more boxes survive. Full labelled set, 249
 * images, confidence held at 0.6, NMS replayed offline from one candidate fetch
 * per image (scripts/overlap-sweep.mjs):
 *
 *     thr     stacks exact   under   over    net
 *     0.70          78.1%      393     52   -341
 *     0.76          83.2%      257     67   -190
 *     0.78          83.8%      243     75   -168
 *     0.80          83.4%      224     97   -127   <- shipped
 *     0.82          81.5%      200    127    -73
 *     0.84          77.1%      179    206    +27
 *     0.88          62.9%      124    612   +488
 *
 * A plateau across 0.76-0.80 falling away on both sides. 0.78 leads by 0.4pp,
 * inside the ~0.6pp run-to-run noise, so it is not a real difference.
 *
 * THE USEFUL FINDING IS THE SHAPE, NOT THE WINNER. Undercount really does fall
 * as suppression loosens — 224 -> 179 -> 124 — so the missing chips ARE in the
 * candidate set being suppressed. But overcount rises faster at every step, 97
 * -> 206 -> 612. There is no threshold that recovers a missed chip without
 * inventing more than it gains: duplicate proposals and genuinely adjacent chips
 * are not separable by IoU at ~13px of chip band. The undercount is a
 * resolution/training problem and cannot be tuned away here.
 *
 * A live 0.9 run confirmed the top of that curve on real inference: 51.3% stacks
 * exact, undercount 206 -> 73 but overcount 77 -> 1,260.
 */
export const STACK_SEG_OVERLAP = 0.8;

/**
 * Which input framing the counting model sees. See the header comment.
 *
 * DEFAULT MOVED TO 'fullImage' 2026-08-15, with STACK_SEG_CONFIDENCE to 0.7 in
 * the same change — they are one decision, not two. Measured over all 258
 * labelled images against the matched per-stack run:
 *
 *     stacks exact   77.4% -> 86.0%      images chip-exact  47.4% -> 68.6%
 *     count recall   95.7% -> 97.8%      chip MAE           0.429 -> 0.205
 *     money-weighted count bias, full-image: +0.01% (per-stack undercounts)
 *
 * WHAT IS STILL UNMEASURED: denomination and value under this mode. Every
 * full-image run to date was degraded by AI Gateway failures (181-568 of ~957
 * stacks), so counting is settled and money is not. The counting figures above
 * are weighted with GROUND-TRUTH denominations, which is why they survive that.
 *
 * ROLLBACK. For the internal route and the eval, it is a request parameter:
 * pass `countMode: 'perStack'` WITH `segConfidence: 0.75` to /api/chips/count.
 * For the PUBLIC API and the mobile scan path it is a deploy — neither passes
 * countMode, by design (no tuning knobs on a customer-facing endpoint), so
 * reverting them means moving these two constants back together.
 */
export type CountMode = 'perStack' | 'fullImage' | 'hybrid';
export const DEFAULT_COUNT_MODE: CountMode = 'fullImage';

/**
 * 'hybrid' trigger defaults — which stacks get a second, staged look.
 *
 * 11 is where the measured bands cross: below it full-image wins by 2-22pp, at
 * 11-20 per-stack leads by ~1pp. It is a starting point from a band boundary,
 * NOT a swept optimum — sweep it (`--hybrid-min-count`) before it is trusted.
 *
 * The confidence arm is OFF by default (1 = every tall stack escalates), so the
 * first measurement isolates one variable: stack height. Lower it to escalate
 * only tall stacks the counter was also unsure about.
 */
/**
 * Aspect canonicalisation for 'fullImage'. Pads HEIGHT until the frame is at
 * least this tall relative to its width, i.e. 9:16 portrait.
 *
 * WHY HEIGHT, AND WHY ASPECT. Roboflow fits whatever it is handed into its
 * model's square input, so the LONG EDGE sets the downscale and therefore how
 * thick a chip is in model pixels — and chip thickness is what the counter
 * segments. A close-up photo lands with chips too thick, the model emits
 * several overlapping proposals each, STACK_SEG_OVERLAP = 0.8 fails to collapse
 * them, and the count inflates.
 *
 * Padding height lengthens the long edge and thins the chips. Padding width, or
 * padding symmetrically, does not — measured on the same photo:
 *
 *     original 3:4          30   (hand count 25)
 *     pad HEIGHT -> 9:16    25   exact
 *     pad BOTH, same area   28
 *     pad WIDTH only        26
 *
 * A second close-up went 33 -> 20 the same way, while symmetric padding left it
 * at 33. An earlier version of this function padded symmetrically against a
 * box-width target and was reverted for exactly that reason: it was measuring
 * chip diameter when chip THICKNESS is the vertical quantity that matters.
 *
 * SAFE ON WHAT ALREADY WORKS. 17 of 18 sampled labelled photos are already
 * taller than 9:16 (0.489-0.502, the app's own capture shape) so this is a
 * no-op on them; the one exception at 0.750 was unchanged, error 0 before and
 * after.
 *
 * Landscape input is capped rather than trusted: a 16:9 frame would need its
 * height tripled to reach 9:16 and nothing in the eval set is landscape, so the
 * pad is bounded and such photos simply get part of the correction.
 */
export const AUTOFIT_MIN_ASPECT = 9 / 16;
export const AUTOFIT_MAX_PAD_FACTOR = 2;

export const HYBRID_MIN_STACK_COUNT = 11;
export const HYBRID_MAX_MEAN_CONFIDENCE = 1;
/** Uncapped by default — the trigger was originally "≥ HYBRID_MIN_STACK_COUNT,
 *  no ceiling", which escalates 21+ along with 11-20 even though the re-scan
 *  measurably HURTS 21+ (-5.6pp) while helping 11-20 (+5.0pp). See docs/pipeline.md,
 *  Open work #6, for the band figures this is meant to let someone reproduce. */
export const HYBRID_MAX_STACK_COUNT = 20;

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
export async function normalizeForPipeline(original: Buffer, maxDim: number = MAX_DIM): Promise<Buffer> {
    return sharp(original)
        .rotate()
        .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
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

/** Per-stack counting: one crop-and-composite segmentation per stack, with each
 *  crop's detections mapped back into full decoded-image space. A chip's stack
 *  is known by construction — the crop it came from.
 *
 *  `only` restricts the work to a subset of stacks, which is what 'hybrid' mode
 *  needs: re-segmenting three tall stacks should cost three calls, not N. The
 *  crop bands are still computed from ALL boxes, because the horizontal clamp is
 *  defined by a stack's neighbours — narrowing that input would silently widen
 *  the crops and change what the model sees. */
export async function countPerStack(
    normalized: Buffer,
    stackBoxes: StackBox[],
    img: { width: number; height: number },
    segConfidence: number,
    only?: number[]
): Promise<CountedDetections> {
    // Crop bands (neighbour-edge-midpoint clamped — see stackCropRegion).
    const cropRegions = stackBoxes.map((b, i) =>
        stackCropRegion(b, stackBoxes, i, img.width, img.height)
    );

    const targets = only ?? stackBoxes.map((_, i) => i);
    const segByStack = new Map<number, StackCrop>();
    await Promise.all(
        targets.map(async (i) => {
            segByStack.set(
                i,
                await segmentStackCrop(
                    normalized, cropRegions[i], stackBoxes[i], img.width, img.height, segConfidence
                )
            );
        })
    );
    const cropSegs = [...segByStack.entries()];

    // Coordinates come back in the W×H black canvas, so we undo the resize to
    // img-px (sc/scy), remove the paste offset (mx/my), undo the per-stack scale
    // (/s) to land in crop-local px, then offset by the crop's position.
    const detected: RawDetection[] = [];
    const chipStack: number[] = [];
    let dropped = 0;
    cropSegs.forEach(([si, { seg: cseg, s, mx, my }]) => {
        const cr = cropRegions[si];
        const sc = cseg.image.width ? img.width / cseg.image.width : 1;
        const scy = cseg.image.height ? img.height / cseg.image.height : 1;
        cseg.predictions.forEach((p, k) => {
            // canvas (sent) -> img-px -> paste offset removed -> unscale -> crop-local
            const lx = (p.x * sc - mx) / s;
            const ly = (p.y * scy - my) / s;
            // Drop anything whose centre lands in the black border (a spurious
            // detection, or a sliver of a neighbour) rather than on the stack.
            if (lx < -2 || ly < -2 || lx > cr.width + 2 || ly > cr.height + 2) {
                dropped++;
                return;
            }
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

    return { detected, chipStack, cropRegions, dropped };
}

/** A chip detection in decoded-image space, before it is matched or valued. */
export interface RawDetection {
    id: string;
    class: string;
    confidence: number;
    center: { x: number; y: number };
    bbox: { width: number; height: number };
    polygon: { x: number; y: number }[];
}

/** What a counting mode hands back: detections in image space, the stack each
 *  belongs to (index into stackBoxes), the region each stack's chips were read
 *  from (debug only), and how many detections were thrown away. */
export interface CountedDetections {
    detected: RawDetection[];
    /** chipStack[i] is the stack index of detected[i]. Never -1: unattributable
     *  detections are dropped rather than parked on a stack. */
    chipStack: number[];
    cropRegions: CropRegion[];
    /** Detections dropped for landing outside every stack — the black border in
     *  'perStack', outside every framing box in 'fullImage'. */
    dropped: number;
    /** 'hybrid' only: stack indices whose count came from a per-stack re-scan
     *  rather than the full-image pass. */
    escalated?: number[];
}

/** Assign a chip centre to the framing box containing it; -1 when none does.
 *  Overlapping boxes are broken by nearest box centre.
 *
 *  Containment WITHOUT a nearest-box fallback is deliberate, and is exactly
 *  what the measured A/B did: a detection outside every stack is a chip lying
 *  on the felt, a neighbouring table, or a phantom, and attributing it to the
 *  closest stack is how counts get inflated. Only 2-4 chips in the 79-image
 *  sample landed outside every box, and full-image precision measured HIGHER
 *  than per-stack (99.6% vs 98.4%) with them dropped. `match.ts`'s
 *  `groupByBoxes` deliberately does the opposite (nearest box always) because
 *  it grades an already-cropped row; do not swap one for the other. */
export function stackForCentre(cx: number, cy: number, boxes: StackBox[]): number {
    const containing: number[] = [];
    boxes.forEach((b, bi) => {
        if (
            cx >= b.x - b.width / 2 &&
            cx <= b.x + b.width / 2 &&
            cy >= b.y - b.height / 2 &&
            cy <= b.y + b.height / 2
        ) {
            containing.push(bi);
        }
    });
    if (containing.length === 0) return -1;
    if (containing.length === 1) return containing[0];
    const d2 = (b: StackBox) => (cx - b.x) ** 2 + (cy - b.y) ** 2;
    return containing.reduce((best, bi) => (d2(boxes[bi]) < d2(boxes[best]) ? bi : best), containing[0]);
}

/** Whole-frame counting: one segmentation call, detections attributed to stacks
 *  by centre containment. The model is trained on whole table photos, so this
 *  hands it the distribution it knows instead of a synthetic per-stack canvas. */
export async function countFullImage(
    normalizedB64: string,
    stackBoxes: StackBox[],
    img: { width: number; height: number },
    segConfidence: number,
    /** NMS threshold. Defaults to STACK_SEG_OVERLAP; exposed so the eval can
     *  sweep the one constant in this file that has never been measured.
     *  Higher = less suppression = more boxes kept: 0.9 turned 206 undercounted
     *  chips into 73, and 77 overcounted into 1,260. */
    segOverlap: number = STACK_SEG_OVERLAP
): Promise<CountedDetections> {
    const seg = await runSegmentation(normalizedB64, {
        modelId: STACK_COUNT_MODEL_ID,
        version: STACK_COUNT_VERSION,
        confidence: segConfidence,
        overlap: segOverlap,
    });

    // Roboflow reports its own working resolution; scale back to decoded-image
    // space, the coordinate system every consumer below expects.
    const sc = seg.image.width ? img.width / seg.image.width : 1;
    const scy = seg.image.height ? img.height / seg.image.height : 1;

    const detected: RawDetection[] = [];
    const chipStack: number[] = [];
    let dropped = 0;

    seg.predictions.forEach((p, k) => {
        const cx = p.x * sc;
        const cy = p.y * scy;
        const bi = stackForCentre(cx, cy, stackBoxes);
        if (bi < 0) {
            dropped++;
            return;
        }
        detected.push({
            id: `full-${p.detection_id ?? k}`,
            class: p.class,
            confidence: p.confidence,
            center: { x: cx, y: cy },
            bbox: { width: p.width * sc, height: p.height * scy },
            polygon: (p.points ?? []).map((pt) => ({ x: pt.x * sc, y: pt.y * scy })),
        });
        chipStack.push(bi);
    });

    // No crop band exists in this mode; the region a stack's chips came from IS
    // its framing box, which is what debug/review wants to draw.
    const cropRegions = stackBoxes.map((b) => {
        const left = clampInt(b.x - b.width / 2, 0, img.width - 1);
        const top = clampInt(b.y - b.height / 2, 0, img.height - 1);
        return {
            left,
            top,
            width: clampInt(b.width, 1, img.width - left),
            height: clampInt(b.height, 1, img.height - top),
        };
    });

    return { detected, chipStack, cropRegions, dropped };
}

/**
 * Pad the frame's HEIGHT until it is at least AUTOFIT_MIN_ASPECT tall, and
 * shift the boxes to match. Returns the original untouched when the photo is
 * already at least that tall, which is the common case.
 *
 * BOTH Roboflow models — framing and counting — were trained on 9:16 frames, so
 * this is the canonical shape for either of them and the pad belongs BEFORE any
 * inference. `detectStackBoxes` calls it with no boxes to obtain that frame,
 * runs framing against it, and translates the boxes back; `runChipCount` then
 * reuses the same buffer for counting. Called once per photo, not twice.
 *
 * `top` is returned because the translation has to be undone by the caller:
 * everything the pipeline reports — boxes, chip polygons, the colour sampling —
 * stays in unpadded coordinates.
 *
 * Padding colour is sampled from the frame itself rather than being black: a
 * black surround is the synthetic staging that made per-stack mode worse,
 * whereas extending the felt keeps the scene plausible.
 */
export async function autoFitApparentSize(
    normalized: Buffer,
    stackBoxes: StackBox[],
    img: { width: number; height: number },
    minAspect: number = AUTOFIT_MIN_ASPECT
): Promise<{ b64: string; boxes: StackBox[]; padFactor: number; top: number }> {
    const aspect = img.height > 0 ? img.width / img.height : 1;
    if (!(aspect > minAspect + 0.005)) {
        return { b64: normalized.toString('base64'), boxes: stackBoxes, padFactor: 1, top: 0 };
    }
    const wantedH = Math.round(img.width / minAspect);
    const newH = Math.min(wantedH, Math.round(img.height * AUTOFIT_MAX_PAD_FACTOR));
    const dv = newH - img.height;
    if (dv < 2) return { b64: normalized.toString('base64'), boxes: stackBoxes, padFactor: 1, top: 0 };
    const top = Math.round(dv / 2);

    // Mean colour of a heavily downsampled copy — the felt, in nearly every photo.
    const edge = await sharp(normalized).resize({ width: 8, height: 8, fit: 'fill' }).raw().toBuffer();
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < 64; i++) { r += edge[i * 3]; g += edge[i * 3 + 1]; b += edge[i * 3 + 2]; }
    const bg = { r: Math.round(r / 64), g: Math.round(g / 64), b: Math.round(b / 64) };

    const padded = await sharp(normalized)
        .extend({ top, bottom: dv - top, left: 0, right: 0, background: bg })
        .jpeg({ quality: 90 })
        .toBuffer();

    // Padding is a pure translation: box sizes unchanged, centres shift down.
    return {
        b64: padded.toString('base64'),
        boxes: stackBoxes.map((s) => ({ ...s, y: s.y + top })),
        padFactor: newH / img.height,
        top,
    };
}

/**
 * Hybrid counting: full-image first, then re-segment the stacks that mode is
 * measurably worst at, using the staged per-stack crop.
 *
 * WHY. Measured over 240 images / 896 stacks, full-image wins everywhere except
 * one band. At each mode's best threshold, stacks of 11-20 chips run 76.6%
 * exact under full-image against 77.6% under per-stack, while 1-2 and 3-5 run
 * 95%/93% against 79%/73%. The likely mechanism is apparent size: a 11-20 stack
 * has a median framing-box height of 205px in a 1600px frame — about 13px of
 * chip band — and STACK_TARGET_HEIGHT_FRAC re-presents it at 18% of frame
 * height, roughly 1.4x larger. Short stacks hit the STACK_SCALE_MAX clamp and
 * lose more to the black-canvas staging than they gain, which is why full-image
 * beats per-stack there so decisively.
 *
 * So: take full-image as the base, and pay for a second inference only on the
 * stacks tall enough for the upscale to be real. A five-stack photo with one
 * tall stack is 3 inference calls, against 6 for pure per-stack.
 *
 * NOT YET MEASURED END TO END. The band figures above come from two separate
 * runs; whether re-segmentation wins on the SPECIFIC stacks this trigger
 * selects is exactly what an eval with `--count-mode hybrid` has to answer. It
 * is entirely possible for per-stack to lead a band on average while fixing and
 * breaking roughly equal numbers of individual stacks, which would make the
 * routing worthless. Every escalated stack is marked `countSource: 'perStack'`
 * so that question stays answerable from stored results.
 */
async function countHybrid(
    normalized: Buffer,
    normalizedB64: string,
    stackBoxes: StackBox[],
    img: { width: number; height: number },
    segConfidence: number,
    trigger: { minCount: number; maxCount: number; maxConfidence: number }
): Promise<CountedDetections> {
    const base = await countFullImage(normalizedB64, stackBoxes, img, segConfidence);

    // Decide from the full-image pass which stacks to re-segment. Both signals
    // are read off detections we already have, so the trigger itself is free.
    const counts = stackBoxes.map((_, bi) => base.chipStack.filter((s) => s === bi).length);
    const meanConf = stackBoxes.map((_, bi) => {
        const cs = base.detected.filter((_d, i) => base.chipStack[i] === bi).map((d) => d.confidence);
        return cs.length ? cs.reduce((a, b) => a + b, 0) / cs.length : 0;
    });
    const escalated = stackBoxes
        .map((_, bi) => bi)
        .filter((bi) =>
            counts[bi] >= trigger.minCount &&
            counts[bi] <= trigger.maxCount &&
            meanConf[bi] <= trigger.maxConfidence
        );

    if (escalated.length === 0) return { ...base, escalated: [] };

    const rescan = await countPerStack(normalized, stackBoxes, img, segConfidence, escalated);

    // Replace, never merge. An escalated stack's count comes wholly from the
    // re-scan: unioning two detection sets would invent chips at the seams, and
    // overcount lands on tall stacks, which is where the money is.
    const keep = new Set(escalated);
    const detected: RawDetection[] = [];
    const chipStack: number[] = [];
    base.detected.forEach((d, i) => {
        if (keep.has(base.chipStack[i])) return;
        detected.push(d);
        chipStack.push(base.chipStack[i]);
    });
    rescan.detected.forEach((d, i) => {
        detected.push(d);
        chipStack.push(rescan.chipStack[i]);
    });

    return {
        detected,
        chipStack,
        // The re-scan's crop bands are the regions its chips actually came from;
        // for everything else the framing box still is.
        cropRegions: base.cropRegions.map((cr, i) => (keep.has(i) ? rescan.cropRegions[i] : cr)),
        dropped: base.dropped + rescan.dropped,
        escalated,
    };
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

/**
 * Gateway resilience for the label reads.
 *
 * Measured on eval run 8c06d0ec (2026-08-14), the 70 OCR failures split into
 * exactly two shapes, needing two different defences:
 *
 *   63x  "Invalid error response format: Gateway request failed" — the AI
 *        Gateway's upstream failing FAST. Probes showed recovery within
 *        seconds, so a short backoff and retry recovers these.
 *   7x   "headers timeout after 300000" — a dead connection held open for
 *        five minutes. Retrying alone would DOUBLE that; these need each
 *        attempt capped first. (The 300s hangs are also what dragged degraded
 *        runs to 105-148s/image.)
 *
 * Hence: per-attempt timeout, then bounded retries. A healthy read takes
 * 2-10s, so 25s is generous headroom; worst pathological case is ~78s vs a
 * single 300s hang today. Note the routes set maxDuration=60 — on Vercel the
 * pathological case still dies at 60s, exactly as it would today, but every
 * non-pathological failure now recovers instead of poisoning the stack.
 *
 * Why this matters beyond latency: a failed read drops the stack to
 * colorMatch, which on one degraded run assigned 100,000 to 22-chip stacks
 * and returned a 63x overestimate. Every failure this loop absorbs is a
 * catastrophic-guess opportunity removed.
 */
/**
 * MEASURED 2026-08-17, 40 real calls through the gateway at the eval's own
 * concurrency: p50 6.9s, p90 14.7s, p95 16.0s, max 16.3s, and NOT ONE over 25s.
 * So the old 25s cap was never tight against healthy latency — it has ~1.5x
 * headroom on the worst observed call. 30s keeps that headroom and buys back the
 * band between 25s and 30s, which costs nothing when the gateway is well.
 *
 * What the cap cannot fix: run bb687256 lost 302 of 962 stacks to this timeout,
 * spread evenly across all 32 minutes at concurrency 2 — a steady ~30% of stacks,
 * which at three attempts each means ~67% of individual attempts exceeded 25s.
 * Against a p95 of 16s that is not tightness, it is a degraded gateway. No
 * per-attempt value rescues a call that hangs.
 */
const LABEL_ATTEMPT_TIMEOUT_MS = 30_000;
const LABEL_MAX_ATTEMPTS = 3;
const LABEL_RETRY_BACKOFF_MS = 1_000;
/**
 * Ceiling on ALL attempts for one stack, so the retry loop can never outlive the
 * route that called it.
 *
 * The routes set `maxDuration = 60`. Three 30s attempts plus backoff is 93s, so
 * without a deadline the later retries are unreachable in production — Vercel
 * kills the function first, and the work spent waiting is wasted rather than
 * merely late. 48s leaves ~12s for normalisation, framing, counting and the crop
 * work that runs alongside these reads.
 *
 * The effect is that attempt count becomes a function of how slow the gateway is
 * rather than a constant: three quick attempts when it is healthy, one or two
 * when each is grinding toward the cap. Raise `maxDuration` and this can rise
 * with it — they have to move together.
 */
const LABEL_TOTAL_BUDGET_MS = 48_000;

/**
 * Whether the colour-match tier may SET a stack's denomination, or only advise.
 *
 * ON. Withholding was tried on 2026-08-17 and MEASURED WORSE — the reasoning for
 * it was sound and the result did not follow, so it is recorded here rather than
 * rediscovered.
 *
 * The case for withholding: on the first clean-gateway run colorMatch was 82 of
 * 957 stacks (8.7%) and scored 64.6%, against 92.7% for OCR and 91.1% for colour
 * names. Of the 30 images whose total was off by more than 50%, fourteen held a
 * wrong colorMatch stack; of the 128 exact images, none did.
 *
 * What actually happened, same 258 images, colorMatch advisory only:
 *
 *     images exact       49.6% -> 45.7%
 *     within 10%         72.1% -> 65.5%
 *     median error       0.15% -> 1.17%
 *     blowups >50%          30 -> 38      <- rose
 *     blowups >200%          9 -> 4       <- the one real gain
 *     worst case          1486% -> 900%
 *     MAPE               33.6% -> 24.4%   <- mean only; outlier-driven
 *
 * The flaw in the argument was treating an unvalued stack as neutral. It is not:
 * it makes the total too LOW by that stack's entire value, which is as large a
 * percentage error as a wrong value. Withholding a 5,000 chip on a 20,000 total
 * is a 25% miss. So moderate errors are swapped one-for-one, and only the
 * extreme tail improves — MAPE fell because four 200%+ cases vanished while the
 * median got eight times worse.
 *
 * Worth revisiting only as a TARGETED rule (withhold on tall stacks, or on low
 * Delta-E margin), not as a blanket policy. `colorMatchGuess` stays in the
 * response either way, so a stored run can always show what it would have said.
 */
const COLOR_MATCH_SETS_VALUE = true;
/** Below this much remaining budget a further attempt cannot plausibly land, so
 *  spending the backoff and opening another connection only delays the failure. */
const LABEL_MIN_ATTEMPT_MS = 5_000;

/** One enrolled reference photo, downscaled and ready to send. */
export interface ChipReference {
    value: number;
    b64: string;
}

/** Longest edge for a reference photo. They are whole-table shots, not crops, so
 *  they need enough resolution to make out one chip's edge pattern — but each one
 *  is ~350 image tokens at this size and there are 4-5 per event, so this is the
 *  dominant cost of the feature. */
const REFERENCE_MAX_PX = 640;

/**
 * Fetch and downscale the enrolled reference photo for each denomination.
 *
 * ONE per value: duplicate rows for the same denomination add cost and no
 * information. Failures are dropped rather than thrown — a missing reference
 * degrades the read to what it would have been anyway, and an enrolment gap must
 * not take down a count.
 */
async function loadReferenceBytes(c: PipelineChip): Promise<Buffer | null> {
    if (c.photo_b64) return Buffer.from(c.photo_b64, 'base64');
    if (c.photo_url) {
        const res = await fetch(c.photo_url);
        if (!res.ok) return null;
        return Buffer.from(await res.arrayBuffer());
    }
    return null;
}

async function loadChipReferences(eventChips: PipelineChip[]): Promise<ChipReference[]> {
    const seen = new Set<number>();
    const wanted = eventChips.filter((c) => {
        const v = Number(c.value);
        if ((!c.photo_url && !c.photo_b64) || seen.has(v)) return false;
        seen.add(v);
        return true;
    });

    const loaded = await Promise.all(
        wanted.map(async (c) => {
            try {
                const buf = await loadReferenceBytes(c);
                if (!buf) return null;
                const out = await sharp(buf)
                    .rotate()
                    .resize({ width: REFERENCE_MAX_PX, height: REFERENCE_MAX_PX, fit: 'inside', withoutEnlargement: true })
                    .jpeg({ quality: 82 })
                    .toBuffer();
                return { value: Number(c.value), b64: out.toString('base64') };
            } catch {
                return null;
            }
        })
    );
    return loaded.filter((r): r is ChipReference => r !== null).sort((a, b) => a.value - b.value);
}

/** Ask Claude only for the denomination + human colour name of one chip face.
 *  Called concurrently across all stacks via Promise.all. */
async function readLabel(
    base64: string,
    knownValues: number[],
    references: ChipReference[] = []
): Promise<LabelRead> {
    const allowed = [...knownValues]
        .sort((a, b) => a - b)
        .map((v) => v.toLocaleString('en-US'))
        .join(', ');
    let lastError = 'unknown';
    const deadline = Date.now() + LABEL_TOTAL_BUDGET_MS;
    for (let attempt = 1; attempt <= LABEL_MAX_ATTEMPTS; attempt++) {
        // Each attempt gets whichever is smaller: its own cap, or the budget that
        // is actually left. Without this the loop can promise more time than the
        // route has, and the last attempt is abandoned mid-flight for nothing.
        const remaining = deadline - Date.now();
        if (remaining < LABEL_MIN_ATTEMPT_MS) {
            lastError = `label budget exhausted after ${attempt - 1} attempt(s): ${lastError}`;
            break;
        }
        try {
            return await readLabelOnce(
                base64,
                allowed,
                Math.min(LABEL_ATTEMPT_TIMEOUT_MS, remaining),
                references
            );
        } catch (e) {
            lastError = e instanceof Error ? e.message : String(e);
            if (attempt < LABEL_MAX_ATTEMPTS) {
                console.warn(
                    `[count-pipeline] label read attempt ${attempt}/${LABEL_MAX_ATTEMPTS} failed ` +
                    `(${lastError.slice(0, 90)}); ${Math.round((deadline - Date.now()) / 1000)}s budget left, retrying`
                );
                await new Promise((r) => setTimeout(r, LABEL_RETRY_BACKOFF_MS * attempt));
            }
        }
    }
    console.error('[count-pipeline] label read failed after retries', lastError);
    return { ok: false, error: lastError };
}

/** One attempt: the model call, capped so a dead connection cannot hold the
 *  stack hostage for the gateway's five-minute HTTP/2 timeout. The cap is passed
 *  in rather than read from the constant, because the last attempt in a slow run
 *  gets only the budget that remains — see readLabel. */
async function readLabelOnce(
    base64: string,
    allowed: string,
    timeoutMs: number = LABEL_ATTEMPT_TIMEOUT_MS,
    references: ChipReference[] = []
): Promise<LabelRead> {
    {
        const { output } = await generateText({
            abortSignal: AbortSignal.timeout(timeoutMs),
            model: 'anthropic/claude-sonnet-4.6',
            messages: [
                {
                    role: 'user',
                    content: [
                        /**
                         * Enrolled reference photos first, when the caller has
                         * them. The task and the schema below are UNCHANGED —
                         * this adds context, it does not replace reading with
                         * matching, because `colorName` still has to come back
                         * for snapByColorName and checkOcrColor.
                         */
                        ...references.flatMap((r) => ([
                            { type: 'image' as const, image: r.b64, mediaType: 'image/jpeg' as const },
                            {
                                type: 'text' as const,
                                text: `Reference photo for the ${r.value.toLocaleString('en-US')} chip.`,
                            },
                        ])),
                        { type: 'image', image: base64, mediaType: 'image/jpeg' },
                        {
                            type: 'text',
                            text: `
${references.length ? `The ${references.length} images above are the registered reference photos for this
event's chips, each labelled with its denomination. The image below is the one to
read.

` : ''}This image shows the printed face of a single poker chip, cropped from a photo of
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
${references.length ? `
Use the reference photos to settle exactly that ambiguity. Compare the whole
appearance — rim and edge colour, the pattern and colour of the edge spots, the
inlay design — against each registered chip, not the digits alone. On this data
the printed number is the LEAST reliable single feature when two denominations
differ only by a trailing zero, and colour or edge pattern separates them far
more clearly. Each reference photo may contain several chips; the one that
matters is the one printed with that photo's stated denomination, and some
references are photographs of a screen.

If the close-up matches one registered chip's appearance but you read a different
number on it, trust the appearance and say so by returning the matched chip's
value. If it could plausibly be two of them, omit the value.
` : ''}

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
    /** Reference photo of this denomination, when the caller has enrolled one.
     *  Only used by `referenceMatch` — see the option on runChipCount. */
    photo_url?: string | null;
    /** Reference photo as base64 bytes, for callers who attach it inline on the
     *  request instead of enrolling a URL — the public API's only option, since
     *  it does not fetch caller-supplied URLs. Takes precedence over `photo_url`
     *  when both are set. Only used by `referenceMatch`. */
    photo_b64?: string | null;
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
    /** Which counting pass produced this stack's count. */
    countSource: CountMode;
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
    /** Which counting path produced this. A marker, not a knob: without it a
     *  stored eval run cannot be attributed to a mode after the fact, which is
     *  exactly how four full evals were spent to untangle one bundle. */
    countMode: CountMode;
    /** Detections thrown away for landing outside every stack — the black
     *  border in 'perStack', outside every framing box in 'fullImage'. Not
     *  included in `count`. A spike here means the framing boxes and the chips
     *  disagree, which reads as an undercount with no other symptom. */
    unassignedChips: number;
    /** 'hybrid' only: how many stacks were re-scanned per-stack. 0 means the
     *  trigger never fired and the result is identical to 'fullImage'. */
    escalatedStacks: number;
    /** How much the frame was padded before counting, to bring the stacks into
     *  the model's preferred apparent size. 1 means untouched. */
    autoFitPad: number;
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
        /** Which counting pass produced this stack's count. Only varies within
         *  an image in 'hybrid'. */
        countSource: CountMode;
        box: StackBox;
    }[];
}

/**
 * Steps 1-3 of the pipeline: normalise, one framing inference, stack boxes in
 * decoded-image space. Throws FramingError under `framingCheck: 'strict'`.
 *
 * Extracted and exported so measurement tooling can obtain the EXACT boxes a
 * count would have used without paying for the counting or OCR that follows —
 * `/api/eval/count-probe` is the caller. Duplicating these thirty lines in a
 * script is how an eval quietly ends up measuring a different function than
 * production runs; the same reasoning that put `cropTopFaceB64` and
 * `normalizeForPipeline` on the exports list.
 */
export async function detectStackBoxes(
    original: Buffer,
    framingCheck: 'none' | 'strict' = 'none',
    maxDim: number = MAX_DIM,
    opts: { autoFit?: boolean; autoFitTarget?: number } = {}
): Promise<{
    normalized: Buffer;
    normalizedB64: string;
    img: DecodedImage;
    stackBoxes: StackBox[];
    /** The 9:16 frame the framing model was actually given. Reused verbatim for
     *  counting so the pad is computed once and both models see one frame. */
    canonicalB64: string;
    canonicalPad: { top: number; padFactor: number; height: number };
}> {
    const normalized = await normalizeForPipeline(original, maxDim);
    const normalizedB64 = normalized.toString('base64');

    // Dimensions for the pad decision, from the header rather than a full
    // decode — decodeImage still runs concurrently with the framing call below.
    const meta = await sharp(normalized).metadata();
    const size = { width: meta.width ?? 0, height: meta.height ?? 0 };

    // Canonicalise the aspect BEFORE the framing inference. Both models were
    // trained on 9:16, and the framing detector is at least as sensitive to
    // apparent size as the counter: on a 1024x506 close-up it returned ZERO
    // boxes at 0.75 unpadded, and two at 0.92/0.91 once the height was padded.
    // Padding after framing — where this used to sit — cannot help a photo the
    // detector never found a stack in, because there is no box to pad around.
    const fitted = (opts.autoFit ?? true)
        ? await autoFitApparentSize(normalized, [], size, opts.autoFitTarget ?? AUTOFIT_MIN_ASPECT)
        : { b64: normalizedB64, boxes: [] as StackBox[], padFactor: 1, top: 0 };
    const canonicalHeight = Math.round(size.height * fitted.padFactor);

    // Framing + image decode concurrently.
    const [frameSeg, img]: [RoboflowResponse, DecodedImage] = await Promise.all([
        runSegmentation(fitted.b64, {
            modelId: FRAMING_MODEL_ID,
            version: FRAMING_VERSION,
            confidence: Math.round(FRAMING_MIN_CONF * 100),
        }),
        decodeImage(normalized),
    ]);

    // Under 'strict', filterStacks additionally drops boxes below
    // MIN_BOX_AREA_FRAC — specks and chip stacks on a neighbouring table that
    // would otherwise be counted as if they were the subject.
    // MIN_BOX_AREA_FRAC is a fraction of IMAGE area, and the pad grows that area
    // without changing any box — so measuring against the padded frame would
    // tighten the filter by exactly the pad factor and silently drop borderline
    // stacks. Measured on two labelled photos it cost a real stack each (5 boxes
    // -> 4) at padFactor 2. Divide the pad back out: the filter judges boxes
    // against the CONTENT, which is what it was calibrated against.
    const frameArea =
        frameSeg.image.width * (frameSeg.image.height / (fitted.padFactor || 1));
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

    // Detector space -> CANONICAL image space (the padded frame it was given),
    // then subtract the pad so every box leaves here in unpadded coordinates.
    // Everything downstream — OCR crops, colour sampling, the boxes reported to
    // the caller — is expressed against the unpadded frame, and stays that way.
    const fx = frameSeg.image.width ? size.width / frameSeg.image.width : 1;
    const fy = frameSeg.image.height ? canonicalHeight / frameSeg.image.height : 1;
    const stackBoxes: StackBox[] = framePreds.map((p) => ({
        x: p.x * fx,
        y: p.y * fy - fitted.top,
        width: p.width * fx,
        height: p.height * fy,
    }));

    return {
        normalized,
        normalizedB64,
        img,
        stackBoxes,
        canonicalB64: fitted.b64,
        canonicalPad: { top: fitted.top, padFactor: fitted.padFactor, height: canonicalHeight },
    };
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
        /**
         * Where the counting model looks — one segmentation over the whole
         * frame ('fullImage'), one per synthetic stack crop ('perStack', the
         * default), or full-image with tall stacks re-scanned ('hybrid'). See
         * CountMode and the header comment.
         *
         * Exists so the modes can be A/B'd on the same images in the same run,
         * and so a regression is a request parameter away from being undone
         * rather than a deploy. NOTE segConfidence does NOT auto-adjust with
         * it: 0.75 was tuned under 'perStack' and the full-image optimum
         * measured ~0.55-0.65, so a sweep must set both explicitly. Keeping
         * them independent is what makes a one-variable A/B possible at all.
         */
        countMode?: CountMode;
        /** 'hybrid' only: re-scan a stack when the full-image pass counted at
         *  least this many chips in it. Defaults to HYBRID_MIN_STACK_COUNT. */
        hybridMinCount?: number;
        /** 'hybrid' only: and at most this many — the re-scan measurably HELPS
         *  11-20 (+5.0pp) and HURTS 21+ (-5.6pp), so the untested, narrower
         *  trigger this caps at is 11-20 rather than "11 and up". Defaults to
         *  HYBRID_MAX_STACK_COUNT (Infinity — off, matching the original
         *  uncapped trigger). See docs/pipeline.md, Open work #6. */
        hybridMaxCount?: number;
        /** 'hybrid' only: and when that stack's mean detection confidence is at
         *  or below this. Defaults to HYBRID_MAX_MEAN_CONFIDENCE (1 — off, so
         *  height alone decides). */
        hybridMaxConfidence?: number;
        /**
         * Longest edge to resize the upload to, defaulting to MAX_DIM. Eval-only
         * knob: it is the ceiling on every downstream resolution effect, and it
         * has never been measured. Raising it cannot recover detail the camera
         * did not capture, but every eval photo is larger than 1600, so there is
         * real detail to give back.
         */
        maxDim?: number;
        /**
         * Canonicalise the frame to 9:16 before ANY inference — see
         * autoFitApparentSize. Both Roboflow models were trained on that shape,
         * so framing and counting both see it. The OCR face crops are still
         * taken from the unpadded frame, at full resolution.
         *
         * Until 2026-08-17 this ran after framing and affected counting only,
         * which meant it could never help a photo the framing detector failed
         * on — the case it was built for.
         *
         * ON by default. It is a no-op on any photo already at least 9:16
         * tall, which is 241 of the 258 labelled images and every capture the
         * mobile app produces. Pass false to disable it.
         */
        autoFit?: boolean;
        /** Minimum width/height ratio to pad up to. Defaults to
         *  AUTOFIT_MIN_ASPECT (9:16); exposed so the eval can sweep it. */
        autoFitTarget?: number;
        /**
         * Send each denomination's reference photo alongside the face crop, so
         * the label read can match on appearance rather than digits alone. Reads
         * `photo_url` (fetched — internal route, enrolled via `event_chips`) or
         * `photo_b64` (already in hand — public API, attached inline per call)
         * on each `eventChips` row; see `PipelineChip`.
         *
         * Measured on the full labelled set 2026-08-17 against the `f370d26e`
         * baseline: abstentions 263 -> 50, value accounted 86.0% -> 88.7%,
         * denomination 89.4% -> 90.8%, misread rate flat (~7.4%). Counting
         * untouched (84.5% -> 84.6%), the correct signature — this option only
         * changes the label read. See docs/pipeline.md for the full table.
         *
         * COST: 4-5 extra images per stack, roughly tripling the label read
         * (~$0.0115 -> ~$0.030 per request). The public route turns this on
         * only when the caller actually attached a reference image, so the cost
         * is opt-in per request rather than a global flag.
         */
        referenceMatch?: boolean;
    } = {}
): Promise<CountResult> {
    const framingCheck = opts.framingCheck ?? 'none';
    const countMode: CountMode = opts.countMode ?? DEFAULT_COUNT_MODE;
    const segConfidence = Math.min(1, Math.max(0.01, opts.segConfidence ?? STACK_SEG_CONFIDENCE));
    if (eventChips.length === 0) {
        throw new Error('At least one denomination is required.');
    }
    const knownValues: number[] = [...new Set(eventChips.map((c) => Number(c.value)))];

    // 1-3. Normalize, canonicalise the aspect, then find the stack boxes (one
    //      framing inference, against the 9:16 frame both models expect).
    const { normalized, normalizedB64, img, stackBoxes, canonicalB64, canonicalPad } =
        await detectStackBoxes(original, framingCheck, opts.maxDim ?? MAX_DIM, {
            autoFit: opts.autoFit,
            autoFitTarget: opts.autoFitTarget,
        });

    // Everything above is one framing inference; everything below is N stack
    // segmentations plus N OCR reads. This is the seam a streaming caller wants.
    opts.onFramingPassed?.(stackBoxes.length);

    // 4a. Enrolled reference photos, when asked for. Fetched ONCE per request and
    //     shared by every stack's read; an event with 5 chips is 5 downloads, not
    //     5 per stack. Empty when the option is off or nothing is enrolled, in
    //     which case the label prompt is byte-identical to before.
    const chipReferences = (opts.referenceMatch ?? false)
        ? await loadChipReferences(eventChips)
        : [];
    if (chipReferences.length) {
        console.log(`[count-pipeline] referenceMatch: ${chipReferences.length} enrolled chip photo(s)`);
    }

    // 4. Top-face crops (CPU/sharp) for OCR — needed before we fire the reads.
    const crops = await Promise.all(
        stackBoxes.map((box) => cropTopFaceB64(normalized, box, img.width, img.height))
    );

    // 5. Counting and the OCR label reads run CONCURRENTLY — two network phases
    //    overlapped into one round trip. Counting is ONE segmentation call in
    //    'fullImage' mode and one per stack in 'perStack'; both hand back
    //    detections in decoded-image space with a stack index each, so
    //    everything downstream is mode-agnostic.
    // The canonical frame the framing model already saw, reused verbatim — the
    // pad is computed once per photo and both models see the same pixels. Boxes
    // came back in unpadded space, so they go back into canonical space here.
    // Everything else — OCR crops, the boxes reported to the caller — stays
    // unpadded.
    const fitted = {
        b64: canonicalB64,
        boxes: canonicalPad.top
            ? stackBoxes.map((s) => ({ ...s, y: s.y + canonicalPad.top }))
            : stackBoxes,
        padFactor: canonicalPad.padFactor,
    };
    // Only the height grew.
    const countImg = fitted.padFactor > 1
        ? { width: img.width, height: canonicalPad.height }
        : img;
    if (fitted.padFactor > 1) {
        console.log(
            `[count-pipeline] autoFit padded the frame ${fitted.padFactor.toFixed(2)}x ` +
            `before framing and counting`
        );
    }

    const [counted, labels] = await Promise.all([
        countMode === 'fullImage'
            ? countFullImage(fitted.b64, fitted.boxes, countImg, segConfidence)
            : countMode === 'hybrid'
              ? countHybrid(normalized, normalizedB64, stackBoxes, img, segConfidence, {
                    minCount: opts.hybridMinCount ?? HYBRID_MIN_STACK_COUNT,
                    maxCount: opts.hybridMaxCount ?? HYBRID_MAX_STACK_COUNT,
                    maxConfidence: opts.hybridMaxConfidence ?? HYBRID_MAX_MEAN_CONFIDENCE,
                })
              : countPerStack(normalized, stackBoxes, img, segConfidence),
        Promise.all(crops.map((b64) => readLabel(b64, knownValues, chipReferences))),
    ]);
    const { chipStack, cropRegions } = counted;
    // Undo the pad translation so chip coordinates, polygons and the colour
    // sampling below all line up with the original image again.
    const dx = 0;
    const dy = canonicalPad.top;
    const detected = dx || dy
        ? counted.detected.map((d) => ({
              ...d,
              center: { x: d.center.x - dx, y: d.center.y - dy },
              polygon: d.polygon.map((p) => ({ x: p.x - dx, y: p.y - dy })),
          }))
        : counted.detected;
    const escalated = new Set(counted.escalated ?? []);

    if (counted.dropped > 0) {
        console.log(
            `[count-pipeline] countMode=${countMode}: dropped ${counted.dropped} detection(s) ` +
            `outside every stack across ${stackBoxes.length} stack(s)`
        );
    }

    // Stack membership by construction; counts are per-stack tallies.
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

        if (value == null) {
            const byName = snapByColorName(label?.colorName, eventChips);
            if (byName != null) {
                value = byName;
                source = 'colorName';
            }
        }

        let count = counts[i];

        /**
         * Zero-count floor, gated on OCR evidence.
         *
         * Segmentation counting ZERO chips in a box whose face OCR just READ a
         * printed denomination is a contradiction — a value cannot be read off
         * a chip that is not there — so it is resolved in favour of the
         * stronger evidence, with the minimum claim: one chip. Inspection of
         * the failures shows why segmentation misses these: they are mostly
         * single chips lying FLAT, face-up, with almost no rim band for a
         * rim-segmentation model to find (24 of 34 zero-detects on the eval
         * set were expected-count-1 stacks).
         *
         * Simulated EXACTLY against stored run 0967de32 (clean, 258 images),
         * using each stack's own assigned denomination: MAPE 26.3% -> 24.8%,
         * exact images 87 -> 94, 3 images made worse. The ungated variant
         * (floor every zero-count box) buys 0.9pp more MAPE but doubles the
         * harmed images by also flooring phantom boxes on empty felt, where
         * OCR abstains — which is exactly what this gate excludes.
         */
        const flooredFromZero = count === 0 && ocrStatus === 'read';
        if (flooredFromZero) count = 1;

        // Counting confidence — the half of every stack the old rule never
        // looked at. See COUNT_GAP_RATIO_MAX.
        const gapRatio = chipGapRatio(chipCentresByStack[i]);
        const reviewReasons: string[] = [];
        if (source !== 'ocr') reviewReasons.push(`denomination_from_${source ?? 'nothing'}`);
        // There USED TO be a `colour_conflicts_with_ocr` reason here — flag an
        // OCR read whose colour name didn't match the registry's name for that
        // denomination — removed 2026-08-20 after measuring it against stored
        // run 818254dc: 170 stacks flagged, only 50 actually wrong (29.4%
        // precision), 157 of those flagged for THIS REASON ALONE. Restricting it
        // to only fire when the seen name uniquely resolves to a DIFFERENT
        // registered denomination (ruling out registry-vocabulary noise) barely
        // moved precision (30%) while cutting what it caught by two thirds — so
        // the miscalibration is not about ambiguous names, the model's colour
        // naming is just less trustworthy than its digit read when the two
        // disagree. It was the single largest source of needsReview's false
        // positives: removing it alone moved overall precision 38.3% -> 50.9%
        // (recall 60.7% -> 41.7%) on that run. See docs/pipeline.md.
        // A box was drawn because something was there; zero chips inside it is
        // self-contradictory, not a low count.
        if (count === 0) reviewReasons.push('zero_chips_in_detected_stack');
        // A floored count is asserted from OCR evidence, not observed by the
        // counter — it must stay visible to review/triage, and the zero_chips
        // reason above no longer fires for it once the count is 1.
        if (flooredFromZero) reviewReasons.push('count_floored_from_zero');
        if (gapRatio != null && gapRatio > COUNT_GAP_RATIO_MAX) reviewReasons.push('uneven_chip_spacing');

        // Explicit annotation: without it TS narrows `source` to whatever was
        // assigned above, and tier 3 below can't widen it back to 'colorMatch'.
        const stack: {
            countSource: CountMode;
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
            /** What colour matching WOULD have said, when it is advisory rather
             *  than authoritative. Never contributes to `value` or `subtotal`. */
            colorMatchGuess: number | null;
            cropB64: string;
        } = {
            // Which pass produced this count. In 'hybrid' the two differ per
            // stack, and without the marker a stored run cannot say which.
            countSource: escalated.has(i) ? 'perStack' : countMode === 'hybrid' ? 'fullImage' : countMode,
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
            colorMatchGuess: null,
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
            if (COLOR_MATCH_SETS_VALUE) {
                s.value = fallbackValue[i];
                s.subtotal = s.value! * s.count;
                s.source = 'colorMatch';
            } else {
                // ADVISORY ONLY (2026-08-17). The guess is reported so triage and
                // the eval can still see what it would have said, but it does not
                // become the stack's value and contributes nothing to the total.
                s.colorMatchGuess = fallbackValue[i];
            }
            s.needsReview = true;
            // Was already flagged for having no OCR value; restate the reason
            // now that the tier is known, so the list stays accurate.
            s.reviewReasons = s.reviewReasons.filter((r) => !r.startsWith('denomination_from_'));
            s.reviewReasons.unshift(
                COLOR_MATCH_SETS_VALUE ? 'denomination_from_colorMatch' : 'colorMatch_guess_withheld'
            );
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

    // Floored chips are asserted from OCR evidence, not detected by
    // segmentation, so they are absent from `detected`/`chips`. The top-level
    // `count` must still include them or it disagrees with `total`,
    // `denominations` and `summary.totalChips`, which are all built from
    // per-stack counts.
    const flooredChips = stacks.filter((s) =>
        s.reviewReasons.includes('count_floored_from_zero')
    ).length;

    return {
        total,
        denominations,
        count: detected.length + flooredChips,
        stackCount: stackBoxes.length,
        countMode,
        unassignedChips: counted.dropped,
        escalatedStacks: escalated.size,
        autoFitPad: Number(fitted.padFactor.toFixed(3)),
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
            /** Advisory only when colour matching is not allowed to set the
             *  value — see COLOR_MATCH_SETS_VALUE. Null on a valued stack. */
            colorMatchGuess: s.colorMatchGuess,
            needsReview: s.needsReview,
            reviewReasons: s.reviewReasons,
            countSource: s.countSource,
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
                    colorMatchGuess: s.colorMatchGuess,
                    ocrStatus: s.ocrStatus,
                    needsReview: s.needsReview,
                    reviewReasons: s.reviewReasons,
                    gapRatio: s.gapRatio,
                    countSource: s.countSource,
                    cropDataUrl: `data:image/jpeg;base64,${s.cropB64}`,
                })),
            }
            : {}),
    };
}
