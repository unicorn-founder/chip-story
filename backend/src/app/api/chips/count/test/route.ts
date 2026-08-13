// app/api/chips/count/route.ts
//
// Assigns each detected stack box a DENOMINATION (and a human colour name) by
// asking Claude to read the value printed on its top-facing chip, and a COUNT
// from the per-chip segmentation. Denomination resolution is tiered:
//   1. OCR  — the printed value, read clearly. Trusted UNLESS it fails the
//      colour-consistency gate (see below).
//   2. colorName — Claude's holistic colour read, accepted only when that name
//      uniquely identifies a registered denomination (flagged needsReview).
//   3. colorMatch — Delta-E edge sampling fallback for whatever's left (flagged
//      needsReview).
//
// Colour-consistency gate:
//   An OCR-read value implies a colour — the registered colour of that
//   denomination in event_chips. If Claude's reported colorName for the same
//   face CONTRADICTS that implied colour, the read is flagged for review (the
//   OCR value is kept).
//
// Pipeline per stack box:
//   1. crop + DESKEW the top-face region of the box (colour JPEG).
//   2. Claude reads { value?, colorName } off it
//   3. resolve value via the tiers above (+ colour-consistency gate)
//   4. count = number of detected chips whose centre falls in the box
// A stack whose value can't be resolved by any tier returns value=null +
// needsReview=true.
//
// Contract:
//   POST { imageUrl, eventId } | { imageBase64, eventId } | multipart(image,eventId)
//   -> { eventId, total, denominations[], count, stackCount, image, references[],
//        summary, chips[], debug? }
//
// Image input: the photo may be supplied directly in the request body instead
// of as a Storage URL. Accepted forms:
//   - multipart/form-data with an "image" file (+ "eventId", optional "debug")
//   - application/json with { imageBase64, eventId }   (data: prefix tolerated)
//   - application/json with { imageUrl, eventId }       (original Storage path)

import {NextRequest, NextResponse} from 'next/server';
import sharp from 'sharp';
import {generateText, Output} from 'ai';
import {z} from 'zod';
import {runSegmentation, RoboflowResponse} from '@/app/lib/roboflow';
import {decodeImage, sampleColorInPolygon, DecodedImage} from '@/app/lib/color';
import {classifyChips, StackBox, DetectedChip, EventChip} from '@/app/lib/match';
import {getSupabaseAdmin} from '@/app/lib/supabase';
import {STACK_COUNT_MODEL_ID, STACK_COUNT_VERSION} from '@/app/lib/count-pipeline';

export const runtime = 'nodejs';
export const maxDuration = 45;

const MAX_DIM = 1600;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

const FRAMING_MODEL_ID = 'framing-detector';
const FRAMING_VERSION = '2';
const FRAMING_STACK_CLASS = 'Framing-Detector';
const FRAMING_MIN_CONF = 0.40;

const FACE_HEIGHT_FRAC = 0.85;
const FACE_PAD_FRAC = 0.06;
const FACE_WIDTH_FRAC = 0.7;
const FACE_OUT_WIDTH = 384;
const SNAP_MAX_LOG_RATIO = 0.4;

const FACE_DESKEW_MIN = 1.0;
const FACE_DESKEW_MAX = 2.4;

const labelSchema = z.object({
    value: z.number().int().positive().optional(),
    colorName: z.string(),
});

/** Loose truthiness for body/form/query flags ("1", "true", "on", "yes", true, 1). */
function isTruthy(v: unknown): boolean {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v === 1;
    if (typeof v === 'string') return ['1', 'true', 'on', 'yes'].includes(v.trim().toLowerCase());
    return false;
}

function assertAllowedUrl(rawUrl: string): URL {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        throw new Error('Invalid imageUrl.');
    }
    if (url.protocol !== 'https:') throw new Error('imageUrl must use https.');
    const projectUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
    const allowedHost = projectUrl ? new URL(projectUrl).host : null;
    if (allowedHost) {
        if (url.host !== allowedHost) throw new Error('imageUrl host not allowed.');
    } else if (!url.host.endsWith('.supabase.co')) {
        throw new Error('imageUrl host not allowed.');
    }
    if (!url.pathname.startsWith('/storage/v1/object/')) {
        throw new Error('imageUrl must point to a Supabase Storage object.');
    }
    return url;
}

async function fetchImage(url: URL): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(url, {signal: controller.signal});
        if (!res.ok) throw new Error(`Failed to fetch photo (${res.status}).`);
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.startsWith('image/')) {
            throw new Error(`imageUrl did not return an image (${contentType || 'unknown'}).`);
        }
        const declared = Number(res.headers.get('content-length') ?? 0);
        if (declared > MAX_SOURCE_BYTES) throw new Error('Photo exceeds maximum size.');
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength > MAX_SOURCE_BYTES) throw new Error('Photo exceeds maximum size.');
        return buf;
    } finally {
        clearTimeout(timer);
    }
}

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** Crop the top-face region of a stack box to a colour JPEG, base64-encoded.
 *  Applies a per-stack vertical deskew to un-foreshorten the elliptical face. */
async function cropTopFaceB64(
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
        .extract({left, top, width, height})
        .resize({width: FACE_OUT_WIDTH, height: outHeight, fit: 'fill'})
        .sharpen()
        .jpeg({quality: 85})
        .toBuffer();
    return out.toString('base64');
}

/** Ask Claude only for the denomination + human colour name of one chip face.
 *  Prompt is unchanged; called concurrently across all stacks via Promise.all. */
async function readLabel(
    base64: string,
    knownValues: number[]
): Promise<{value?: number; colorName: string} | null> {
    const allowed = [...knownValues]
        .sort((a, b) => a - b)
        .map((v) => v.toLocaleString('en-US'))
        .join(', ');
    try {
        const {output} = await generateText({
            model: 'anthropic/claude-sonnet-4.6',
            messages: [
                {
                    role: 'user',
                    content: [
                        {type: 'image', image: base64, mediaType: 'image/jpeg'},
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
            output: Output.object({schema: labelSchema}),
        });
        return output;
    } catch (e) {
        console.error('[chips/count] label read failed', e);
        return null;
    }
}

/** Map a read value to one of the event's registered denominations. */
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
    eventChips: {value: number; color_name: string | null}[]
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

/** The registered colour name(s) for a given denomination value. A denom is
 *  normally one colour, but we return a set to be safe against duplicate rows. */
function colorNamesForValue(
    value: number,
    eventChips: {value: number; color_name: string | null}[]
): Set<string> {
    return new Set(
        eventChips
            .filter((c) => Number(c.value) === value)
            .map((c) => (c.color_name ?? '').trim().toLowerCase())
            .filter(Boolean)
    );
}

/** Colour-consistency gate for an OCR-read value.
 *
 *  Given an OCR value and the colour Claude actually reported for the face,
 *  decide whether the read is trustworthy. The OCR value implies a colour (the
 *  registered colour of that denomination). If the seen colour contradicts it,
 *  the read is a misread.
 *
 *  Returns one of:
 *    { ok: true }                       — colours agree (or no colour info), trust OCR
 *    { ok: false, value, source }       — re-resolved via colour name to a different denom
 *    { ok: false, value: null }         — read rejected, can't re-resolve; fall through
 */
function gateOcrByColor(
    ocrValue: number,
    seenColorName: string | null | undefined,
    eventChips: {value: number; color_name: string | null}[]
): {ok: true} | {ok: false; value: number | null; source: 'colorName' | null} {
    const seen = (seenColorName ?? '').trim().toLowerCase();
    if (!seen) return {ok: true}; // no colour to check against — trust the read

    const expected = colorNamesForValue(ocrValue, eventChips);
    if (expected.size === 0) return {ok: true}; // no registered colour for this denom
    if (expected.has(seen)) return {ok: true}; // colours agree — trust OCR

    // Conflict: OCR value's colour doesn't match what Claude saw.
    // Prefer the seen colour name if it uniquely names a DIFFERENT denomination.
    const byName = snapByColorName(seenColorName, eventChips);
    if (byName != null && byName !== ocrValue) {
        return {ok: false, value: byName, source: 'colorName'};
    }
    // Can't confidently re-resolve — drop the read and let later tiers try.
    return {ok: false, value: null, source: null};
}

/** Assign each detected chip centre to a box (containment, else nearest box).
 *  Returns the box index per chip (-1 if there are no boxes). */
function assignToBoxes(centers: {x: number; y: number}[], boxes: StackBox[]): number[] {
    const d2 = (cx: number, cy: number, b: StackBox) =>
        (cx - b.x) * (cx - b.x) + (cy - b.y) * (cy - b.y);
    return centers.map((c) => {
        let containedIdx = -1;
        let containedD = Infinity;
        let nearestIdx = -1;
        let nearestD = Infinity;
        boxes.forEach((b, bi) => {
            const dist = d2(c.x, c.y, b);
            const inside =
                c.x >= b.x - b.width / 2 && c.x <= b.x + b.width / 2 &&
                c.y >= b.y - b.height / 2 && c.y <= b.y + b.height / 2;
            if (inside && dist < containedD) {
                containedD = dist;
                containedIdx = bi;
            }
            if (dist < nearestD) {
                nearestD = dist;
                nearestIdx = bi;
            }
        });
        return containedIdx >= 0 ? containedIdx : nearestIdx;
    });
}

interface DenominationTally {
    eventChipId: string | null;
    value: number;
    colorName: string | null;
    color: string | null;
    count: number;
    subtotal: number;
    needsReview: boolean;
    alternative: null;
}

interface StackSummary {
    totalChips: number;
    matched: number;
    unmatched: number;
    totalValue: number;
    byDenomination: DenominationTally[];
}

function buildSummary(
    stacks: {value: number | null; count: number; needsReview?: boolean}[],
    eventChips: {id: string; value: number; color: string | null; color_name: string | null}[]
): StackSummary {
    const metaByValue = new Map<number, {id: string; color: string | null; colorName: string | null}>();
    for (const ec of eventChips) {
        if (!metaByValue.has(ec.value)) {
            metaByValue.set(ec.value, {id: ec.id, color: ec.color, colorName: ec.color_name});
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

/** Colour-consistency check for an OCR-read value.
 *
 *  A confidently-read OCR value is trusted. If the colour Claude reported for
 *  the face contradicts the registered colour of that denomination, we DON'T
 *  drop the read — we keep the value and just flag it for human review.
 *
 *  Returns:
 *    { needsReview: false }  — colours agree (or no colour info)
 *    { needsReview: true }   — colour conflict; OCR value kept but flagged
 */
function checkOcrColor(
    ocrValue: number,
    seenColorName: string | null | undefined,
    eventChips: {value: number; color_name: string | null}[]
): {needsReview: boolean} {
    const seen = (seenColorName ?? '').trim().toLowerCase();
    if (!seen) return {needsReview: false}; // no colour to check against

    const expected = colorNamesForValue(ocrValue, eventChips);
    if (expected.size === 0) return {needsReview: false}; // no registered colour
    if (expected.has(seen)) return {needsReview: false}; // colours agree

    // Conflict: trust the OCR value but flag for review.
    return {needsReview: true};
}

export async function POST(req: NextRequest) {
    try {
        const contentType = req.headers.get('content-type') ?? '';

        // Two ways to send the photo:
        //   (a) multipart/form-data with an "image" file -> uploaded directly in the body
        //   (b) application/json with { imageUrl }        -> fetched from Supabase Storage
        //       (also accepts { imageBase64 } for a body-encoded image)
        let eventId = '';
        let imageUrl: string | null = null;
        let directImage: Buffer | null = null;
        let debug = false;
        let primaryStack = false;

        if (contentType.includes('multipart/form-data')) {
            const form = await req.formData();
            const file = form.get('image');
            eventId = (form.get('eventId') ?? '').toString().trim();
            debug = isTruthy(form.get('debug'));
            primaryStack = isTruthy(form.get('primaryStack')) || isTruthy(form.get('single'));

            if (!(file instanceof File) || file.size === 0) {
                return NextResponse.json({error: 'An "image" file is required.'}, {status: 400});
            }
            const fileType = file.type || 'image/jpeg';
            if (!fileType.startsWith('image/')) {
                return NextResponse.json(
                    {error: `Uploaded file is not an image (${fileType}).`},
                    {status: 415}
                );
            }
            if (file.size > MAX_SOURCE_BYTES) {
                return NextResponse.json({error: 'Photo exceeds maximum size.'}, {status: 413});
            }
            directImage = Buffer.from(await file.arrayBuffer());
        } else {
            const body = await req.json();
            eventId = (body?.eventId ?? '').toString().trim();
            debug = isTruthy(body?.debug);
            primaryStack = isTruthy(body?.primaryStack) || isTruthy(body?.single);

            if (typeof body?.imageBase64 === 'string' && body.imageBase64.length > 0) {
                const b64 = body.imageBase64.replace(/^data:image\/\w+;base64,/, '');
                directImage = Buffer.from(b64, 'base64');
                if (directImage.byteLength > MAX_SOURCE_BYTES) {
                    return NextResponse.json({error: 'Photo exceeds maximum size.'}, {status: 413});
                }
            } else {
                imageUrl = body?.imageUrl ?? null;
            }
        }

        if (!eventId) return NextResponse.json({error: 'eventId is required.'}, {status: 400});
        if (!directImage && !imageUrl) {
            return NextResponse.json(
                {error: 'Provide an image: an "image" file, "imageBase64", or "imageUrl".'},
                {status: 400}
            );
        }

        // Allow ?debug=1 / ?primaryStack=1 (alias ?single=1) regardless of body form.
        try {
            const sp = new URL(req.url, 'http://localhost').searchParams;
            if (['1', 'true'].includes((sp.get('debug') ?? '').toLowerCase())) debug = true;
            const pq = (sp.get('primaryStack') ?? sp.get('single') ?? '').toLowerCase();
            if (['1', 'true'].includes(pq)) primaryStack = true;
        } catch {
            /* req.url not absolute — body/form flag still applies */
        }

        const supabase = getSupabaseAdmin();

        // 1. Load event denominations + acquire the image concurrently.
        //    Direct uploads are already in hand; only URLs need a fetch, which
        //    then overlaps with the event_chips query.
        const eventChipsPromise = supabase
            .from('event_chips')
            .select('id, value, color, color_name')
            .eq('event_id', eventId);

        const original: Buffer = directImage ?? (await fetchImage(assertAllowedUrl(imageUrl!)));
        const eventChipsResult = await eventChipsPromise;

        const {data: eventChips, error: chipsErr} = eventChipsResult;
        if (chipsErr) return NextResponse.json({error: chipsErr.message}, {status: 500});
        if (!eventChips || eventChips.length === 0) {
            return NextResponse.json({error: 'No event_chips defined for this event.'}, {status: 400});
        }
        const knownValues: number[] = [...new Set(eventChips.map((c) => Number(c.value)))];

        // 2. Normalize the photo.
        const normalized = await sharp(original)
            .rotate()
            .resize({width: MAX_DIM, height: MAX_DIM, fit: 'inside', withoutEnlargement: true})
            .jpeg({quality: 90})
            .toBuffer();
        const normalizedB64 = normalized.toString('base64');

        // 3. Segmentation + framing + image decode — all three fire concurrently.
        const [seg, frameSeg, img]: [RoboflowResponse, RoboflowResponse, DecodedImage] =
            await Promise.all([
                runSegmentation(normalizedB64, {
                    // Was pinned inline to v23. Imported now so it cannot drift
                    // from the live pipeline again. Note the confidence here is
                    // 0.8, not the pipeline's tuned 0.75 — left as-is because
                    // this route is an unreferenced snapshot, but it means its
                    // counts are NOT comparable to production.
                    modelId: STACK_COUNT_MODEL_ID,
                    version: STACK_COUNT_VERSION,
                    confidence: 0.8,
                    overlap: 0.8,
                }),
                runSegmentation(normalizedB64, {
                    modelId: FRAMING_MODEL_ID,
                    version: FRAMING_VERSION,
                    confidence: Math.round(FRAMING_MIN_CONF * 100),
                }),
                decodeImage(normalized),
            ]);

        // 3a. Detected chips in decoded-image space.
        const sx = seg.image.width ? img.width / seg.image.width : 1;
        const sy = seg.image.height ? img.height / seg.image.height : 1;
        const needsScale = Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6;
        const detected = seg.predictions.map((p, i) => ({
            id: p.detection_id ?? String(i),
            class: p.class,
            confidence: p.confidence,
            center: {x: p.x * sx, y: p.y * sy},
            bbox: {width: p.width * sx, height: p.height * sy},
            polygon: needsScale ? p.points.map((pt) => ({x: pt.x * sx, y: pt.y * sy})) : p.points,
        }));

        // 3b. Stack boxes in the same decoded-image space.
        const fx = frameSeg.image.width ? img.width / frameSeg.image.width : 1;
        const fy = frameSeg.image.height ? img.height / frameSeg.image.height : 1;
        let stackBoxes: StackBox[] = frameSeg.predictions
            .filter((p) => p.class === FRAMING_STACK_CLASS && p.confidence >= FRAMING_MIN_CONF)
            .map((p) => ({x: p.x * fx, y: p.y * fy, width: p.width * fx, height: p.height * fy}));

        // 3b-i. Single-stack mode (opt-in via primaryStack / single).
        //   When the photo is a crop framed around ONE target stack, the framing
        //   detector still finds neighbouring stacks that leak into the frame —
        //   the flankers to the left/right of the target — and their chips get
        //   counted. Keep only the stack nearest the image centre (area as the
        //   tiebreak) and drop the rest. Off by default, so multi-stack table
        //   photos are unaffected.
        if (primaryStack && stackBoxes.length > 1) {
            const cxImg = img.width / 2;
            const cyImg = img.height / 2;
            stackBoxes = [
                [...stackBoxes]
                    .map((b) => ({
                        b,
                        d: (b.x - cxImg) ** 2 + (b.y - cyImg) ** 2,
                        area: b.width * b.height,
                    }))
                    .sort((p, q) => p.d - q.d || q.area - p.area)[0].b,
            ];
        }

        const chipBox = assignToBoxes(detected.map((c) => c.center), stackBoxes);

        // In single-stack mode, assignToBoxes' nearest-box fallback would re-home
        // flanker chips onto the one surviving box (inflating its count and mis-
        // valuing them). Require true containment so chips outside the selected
        // stack are dropped (stackId null) rather than reassigned.
        if (primaryStack && stackBoxes.length === 1) {
            const b = stackBoxes[0];
            detected.forEach((c, i) => {
                const inside =
                    c.center.x >= b.x - b.width / 2 && c.center.x <= b.x + b.width / 2 &&
                    c.center.y >= b.y - b.height / 2 && c.center.y <= b.y + b.height / 2;
                if (!inside) chipBox[i] = -1;
            });
        }

        const counts = stackBoxes.map((_, bi) => chipBox.filter((b) => b === bi).length);

        // 4. Crop all stack faces in parallel (pure CPU/sharp), then fire all
        //    Claude label reads concurrently.
        const crops = await Promise.all(
            stackBoxes.map((box) => cropTopFaceB64(normalized, box, img.width, img.height))
        );
        const labels = await Promise.all(
            crops.map((b64) => readLabel(b64, knownValues))
        );

        // 4a. Resolve denominations via the tiered logic
        //     (OCR → colour-consistency gate → colorName → colorMatch).
        const stacks = stackBoxes.map((box, i) => {
            const label = labels[i];

            // Tier 1: clearly-read printed value.
            let value = snapToKnownValue(label?.value, knownValues);
            let source: 'ocr' | 'colorName' | 'colorMatch' | null =
                value != null ? 'ocr' : null;

            // Colour-consistency check: a confident OCR read is kept even when the
            // reported colour disagrees with the denomination's registered colour —
            // the mismatch only flags the stack for review.
            let colorConflict = false;
            if (value != null) {
                const check = checkOcrColor(value, label?.colorName, eventChips);
                colorConflict = check.needsReview;
            }

            // Tier 2: OCR abstained — accept colour NAME iff it uniquely names a denom.
            if (value == null) {
                const byName = snapByColorName(label?.colorName, eventChips);
                if (byName != null) {
                    value = byName;
                    source = 'colorName';
                }
            }

            const count = counts[i];
            return {
                box,
                value,
                colorName: label?.colorName ?? null,
                rawValue: label?.value ?? null,
                count,
                subtotal: value != null ? value * count : 0,
                needsReview: source !== 'ocr' || colorConflict,
                source,
                cropB64: crops[i],
            };
        });

        // 4b. Colour-match fallback (tier 3) — only runs if at least one stack is
        //     still unresolved after OCR + colorName. Skipped entirely on clean
        //     shots where the first two tiers handled everything.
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
                const {chips: classified} = classifyChips(
                    fbDetected,
                    eventChips as EventChip[],
                    {stackBoxes: onlyUnreadBoxes}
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
                    for (const [val, n] of m) if (n > bestN) {bestN = n; bestVal = val;}
                    fallbackValue[bi] = bestVal;
                }
            }
        }

        // Merge fallback into stacks.
        stacks.forEach((s, i) => {
            if (s.value == null && fallbackValue[i] != null) {
                s.value = fallbackValue[i];
                s.subtotal = s.value! * s.count;
                s.needsReview = true;

                // @ts-ignore
                s.source = 'colorMatch';
            }
        });

        // 5. Assemble response (unchanged).
        const metaByValue = new Map<number, {id: string; color: string | null; colorName: string | null}>();
        for (const ec of eventChips) {
            if (!metaByValue.has(ec.value)) {
                metaByValue.set(ec.value, {id: ec.id, color: ec.color, colorName: ec.color_name});
            }
        }
        const stackValue = stacks.map((s) => s.value);

        const chips = detected.map((c, i) => {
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

        const denomMap = new Map<number, {value: number; count: number; color: string | null; needsReview: boolean}>();
        for (const s of stacks) {
            if (s.value == null) continue;
            const meta = metaByValue.get(s.value);
            const cur = denomMap.get(s.value);
            if (cur) {
                cur.count += s.count;
                if (s.needsReview) cur.needsReview = true;
            } else {
                denomMap.set(s.value, {value: s.value, count: s.count, color: meta?.color ?? null, needsReview: s.needsReview});
            }
        }
        const denominations = [...denomMap.values()].sort((a, b) => b.value - a.value);
        const total = denominations.reduce((t, d) => t + d.value * d.count, 0);

        const references = eventChips.map((c) => ({
            id: c.id,
            value: c.value,
            colorName: c.color_name,
            color: c.color,
        }));

        const summary = buildSummary(stacks, eventChips);

        const debugStacks = debug
            ? stacks.map((s, i) => ({
                stackId: i,
                box: s.box,
                count: s.count,
                rawValue: s.rawValue,
                colorName: s.colorName,
                value: s.value,
                source: s.source,
                needsReview: s.needsReview,
                cropDataUrl: `data:image/jpeg;base64,${s.cropB64}`,
            }))
            : undefined;

        return NextResponse.json({
            eventId,
            total,
            denominations,
            count: detected.length,
            stackCount: stackBoxes.length,
            image: {width: img.width, height: img.height},
            references,
            summary,
            chips,
            ...(debugStacks ? {debug: debugStacks} : {}),
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({error: message}, {status: 500});
    }
}