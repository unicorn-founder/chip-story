// app/api/chips/count/route.ts
//
// Assigns each detected stack box a DENOMINATION (and a human colour name) by
// asking Claude to read the value printed on its top-facing chip, and a COUNT
// from the per-chip segmentation. Denomination resolution is now tiered:
//   1. OCR  — the printed value, read clearly (trusted blind).
//   2. colorName — Claude's holistic colour read, accepted only when that name
//      uniquely identifies a registered denomination (flagged needsReview).
//   3. colorMatch — Delta-E edge sampling fallback for whatever's left (flagged
//      needsReview).
//
// Pipeline per stack box:
//   1. crop + DESKEW the top-face region of the box (colour JPEG). The deskew
//      vertically un-foreshortens the elliptical face to recover reads Claude
//      would otherwise abstain on.
//   2. Claude reads { value?, colorName } off it
//   3. resolve value via the tiers above
//   4. count = number of detected chips whose centre falls in the box
// A stack whose value can't be resolved by any tier returns value=null +
// needsReview=true.
//
// Contract (unchanged from the colour-matching version, so the review page and
// app screen keep working):
//   POST { imageUrl: string, eventId: string }
//   -> { eventId, total, denominations[], count, stackCount, image, references[],
//        summary, chips[] }
// `chips[].match` is reconstructed from the chip's STACK value (OCR has no
// per-chip match); `match.score` is always null. Unread stacks contribute no
// denomination and their chips get match=null.

import {NextRequest, NextResponse} from 'next/server';
import sharp from 'sharp';
import {generateText, Output} from 'ai';
import {z} from 'zod';
import {runSegmentation, RoboflowResponse} from '@/app/lib/roboflow';
import {decodeImage, sampleColorInPolygon, DecodedImage} from '@/app/lib/color';
import {classifyChips, StackBox, DetectedChip, EventChip} from '@/app/lib/match';
import {getSupabaseAdmin} from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const maxDuration = 45;

const MAX_DIM = 1600;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

const FRAMING_MODEL_ID = 'framing-detector';
const FRAMING_VERSION = '2';
const FRAMING_STACK_CLASS = 'Framing-Detector';
const FRAMING_MIN_CONF = 0.40;

// Top-face crop geometry. The facing chip's face is a foreshortened ellipse at
// the TOP of the stack box; its height is ~this fraction of the box WIDTH (not
// box height, which is the whole edge-on stack). Tune these if Claude can't read
// the value: widen FACE_HEIGHT_FRAC if the number is clipped, shrink it if the
// rim/second chip bleeds in.
const FACE_HEIGHT_FRAC = 0.85;
const FACE_PAD_FRAC = 0.06;
// Crop only the central band of the box width. The printed value sits in the
// CENTRE of the chip face, so a narrower centred crop keeps the number while
// excluding neighbouring stacks when boxes sit close or overlap (otherwise a
// tall stack's crop bleeds into the flat readable face of a shorter neighbour
// and Claude reads the wrong value). Shrink toward ~0.6 if neighbours still
// bleed in; widen toward 1.0 if the value itself gets clipped.
const FACE_WIDTH_FRAC = 0.7;
const FACE_OUT_WIDTH = 384;     // resize crop to this width before sending (cost/clarity balance)
const SNAP_MAX_LOG_RATIO = 0.4; // accept a non-exact value only within ~1.5x of a known denom

// Deskew: the top face is a foreshortened ellipse (minor axis = viewing depth).
// We vertically stretch the crop to push that ellipse back toward a circle,
// which un-foreshortens the printed number and recovers reads Claude would
// otherwise abstain on. Stretch is derived per-stack from box geometry and
// clamped so a near-flat face doesn't just get upscale-blurred.
const FACE_DESKEW_MIN = 1.0;
const FACE_DESKEW_MAX = 2.4;

const labelSchema = z.object({
    value: z.number().int().positive().optional(),
    colorName: z.string(),
});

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
    const cropW = box.width * FACE_WIDTH_FRAC; // central band only — no sideways bleed
    const padY = box.height * FACE_PAD_FRAC;
    const left = clampInt(box.x - cropW / 2, 0, W - 1);
    const top = clampInt(box.y - box.height / 2 - padY, 0, H - 1);
    const width = clampInt(cropW, 1, W - left);
    const height = clampInt(
        Math.min(box.height, box.width * FACE_HEIGHT_FRAC) + 2 * padY,
        1,
        H - top
    );

    // Estimate foreshortening: major axis ~ box.width (chip diameter), minor axis
    // ~ visible face height. stretch maps minor back up toward major.
    const faceMinor = Math.min(box.height, box.width * FACE_HEIGHT_FRAC);
    const stretch = Math.max(
        FACE_DESKEW_MIN,
        Math.min(FACE_DESKEW_MAX, faceMinor > 0 ? box.width / faceMinor : 1)
    );

    // Scale horizontally to FACE_OUT_WIDTH, apply the extra vertical stretch on
    // top (fit:'fill' => non-uniform resize). Sharpen to claw back upscale softness.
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

/** Ask Claude only for the denomination + human colour name of one chip face. */
async function readLabel(
    base64: string,
    knownValues: number[]
): Promise<{value?: number; colorName: string} | null> {
    // Present the allowed denominations as a closed set so the model must choose
    // one rather than free-reading digits — this is what stops the repeatable
    // "5,000 read as 500" digit-drop, since 500 and 5000 sit side by side as
    // distinct choices and the model has to commit to the digit count.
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
 *  uniquely identifies one registered chip. Sits between OCR (printed value) and
 *  Delta-E edge sampling: it trusts the model's holistic read of the chip
 *  ("White") over noisy rim-pixel sampling, while refusing to commit when a
 *  colour is shared by multiple denominations (e.g. two Oranges). */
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
    alternative: null; // OCR has no runner-up; kept for shape compatibility
}

interface StackSummary {
    totalChips: number;
    matched: number;   // chips in stacks whose value was read
    unmatched: number; // chips in stacks whose value couldn't be read (needsReview)
    totalValue: number;
    byDenomination: DenominationTally[];
}

/** Rebuild the legacy summary block from per-stack results. A stack with a
 *  resolved value contributes its whole count to that denomination; an unresolved
 *  stack (value=null) contributes only to `unmatched` and appears in no
 *  denomination. */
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

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const {imageUrl, eventId} = body;
        if (!imageUrl) return NextResponse.json({error: 'imageUrl is required.'}, {status: 400});
        if (!eventId) return NextResponse.json({error: 'eventId is required.'}, {status: 400});

        // Debug flag: from the JSON body ({ debug: true }) OR a ?debug=1 query
        // param. Body is the reliable path since callers POST without a query
        // string; the query parse is wrapped because req.url may be relative.
        let debug = body?.debug === true || body?.debug === 1 || body?.debug === '1';
        try {
            const qp = new URL(req.url, 'http://localhost').searchParams.get('debug') ?? '';
            if (['1', 'true'].includes(qp.toLowerCase())) debug = true;
        } catch {
            /* req.url not absolute — body flag still applies */
        }

        const supabase = getSupabaseAdmin();

        // 1. Load the event's registered denominations (the snap-to set).
        const {data: eventChips, error: chipsErr} = await supabase
            .from('event_chips')
            .select('id, value, color, color_name')
            .eq('event_id', eventId);
        if (chipsErr) return NextResponse.json({error: chipsErr.message}, {status: 500});
        if (!eventChips || eventChips.length === 0) {
            return NextResponse.json({error: 'No event_chips defined for this event.'}, {status: 400});
        }
        const knownValues: number[] = [...new Set(eventChips.map((c) => Number(c.value)))];

        // 2. Fetch + normalize the photo.
        const url = assertAllowedUrl(imageUrl);
        const original = await fetchImage(url);
        const normalized = await sharp(original)
            .rotate()
            .resize({width: MAX_DIM, height: MAX_DIM, fit: 'inside', withoutEnlargement: true})
            .jpeg({quality: 90})
            .toBuffer();
        const normalizedB64 = normalized.toString('base64');

        // 3. Per-chip segmentation (counts) + framing-detector stacks + decode.
        const [seg, frameSeg, img]: [RoboflowResponse, RoboflowResponse, DecodedImage] =
            await Promise.all([
                runSegmentation(normalizedB64, {
                    modelId: 'stack-count-inzqf',
                    version: '23',
                    confidence: 0.75,
                    overlap: 0.8,
                }),
                runSegmentation(normalizedB64, {
                    modelId: FRAMING_MODEL_ID,
                    version: FRAMING_VERSION,
                    confidence: Math.round(FRAMING_MIN_CONF * 100),
                }),
                decodeImage(normalized),
            ]);

        // 3a. Detected chips in decoded-image space (centre + bbox, for counting
        //     and the review overlay).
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

        // 3b. Stack boxes in the SAME decoded-image space.
        const fx = frameSeg.image.width ? img.width / frameSeg.image.width : 1;
        const fy = frameSeg.image.height ? img.height / frameSeg.image.height : 1;
        const stackBoxes: StackBox[] = frameSeg.predictions
            .filter((p) => p.class === FRAMING_STACK_CLASS && p.confidence >= FRAMING_MIN_CONF)
            .map((p) => ({x: p.x * fx, y: p.y * fy, width: p.width * fx, height: p.height * fy}));

        // Each chip -> its stack box; counts per box derived from that.
        const chipBox = assignToBoxes(detected.map((c) => c.center), stackBoxes);
        const counts = stackBoxes.map((_, bi) => chipBox.filter((b) => b === bi).length);

        // 4. Read each stack's top face with Claude (concurrent — independent calls),
        //    then resolve a denomination via the tiered logic:
        //      tier 1 OCR -> tier 2 colorName -> (tier 3 colorMatch runs in 4b).
        const stacks = await Promise.all(
            stackBoxes.map(async (box, i) => {
                const b64 = await cropTopFaceB64(normalized, box, img.width, img.height);
                const label = await readLabel(b64, knownValues);

                // Tier 1: a clearly-read printed value.
                let value = snapToKnownValue(label?.value, knownValues);
                let source: 'ocr' | 'colorName' | 'colorMatch' | null =
                    value != null ? 'ocr' : null;

                // Tier 2: OCR abstained — accept Claude's colour NAME iff it
                // uniquely names a denomination. (Tier 3, Delta-E, runs later.)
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
                    // Only a read printed value is trusted blind; name/Delta-E are
                    // inferences the user confirms.
                    needsReview: source !== 'ocr',
                    source,
                    cropB64: b64, // kept for ?debug=1; stripped from the normal response
                };
            })
        );

        // 4b. Colour-match fallback (tier 3) for stacks still unresolved
        // (value == null after OCR + colorName). Only those stacks' chips are
        // sampled + classified, against ALL references. The per-chip dominant
        // match within each unread box votes (majority value) for the stack's
        // denomination. Every fallback stack is flagged needsReview.
        const fallbackValue = new Array<number | null>(stacks.length).fill(null);
        const unreadBoxes = stacks
            .map((s, i) => (s.value == null ? i : -1))
            .filter((i) => i >= 0);

        if (unreadBoxes.length > 0) {
            // Sample colour for chips in unread stacks only.
            const fbDetected: DetectedChip[] = [];
            const fbChipBoxIdx: number[] = []; // parallel: which stack box each fb chip is in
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
                // Per stack box, tally the value its chips matched to (majority).
                const votes = new Map<number, Map<number, number>>(); // boxIdx -> value -> count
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

        // Merge fallback into the stacks: an unresolved stack adopts its
        // colour-matched value (if any) and stays needsReview=true.
        stacks.forEach((s, i) => {
            if (s.value == null && fallbackValue[i] != null) {
                s.value = fallbackValue[i];
                s.subtotal = s.value! * s.count;
                s.needsReview = true; // colour fallback is never trusted blind
                s.source = 'colorMatch';
            }
        });

        // 5. Assemble the ORIGINAL response contract from the resolved results.
        // `event_chips` row keyed by value -> id/colour/colour_name for each denom.
        const metaByValue = new Map<number, {id: string; color: string | null; colorName: string | null}>();
        for (const ec of eventChips) {
            if (!metaByValue.has(ec.value)) {
                metaByValue.set(ec.value, {id: ec.id, color: ec.color, colorName: ec.color_name});
            }
        }
        const stackValue = stacks.map((s) => s.value); // resolved denom per stack (or null)

        // chips[]: per-chip box for the review overlay. `match` is reconstructed
        // from the chip's STACK value (OCR has no per-chip match); `score` is null
        // by design. Chips in an unread stack get match=null (drawn neutral).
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

        // denominations[]: aggregate stacks by value (descending). A denomination
        // is flagged needsReview if ANY contributing stack came from a non-OCR
        // tier (stack.needsReview true).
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

        // Per-stack diagnostics. Only included when ?debug=1, and the heavy
        // base64 crop is ONLY attached in that case — the normal response never
        // carries it. Open `debug[i].cropDataUrl` in a browser to see exactly
        // what Claude was shown for that stack.
        const debugStacks = debug
            ? stacks.map((s, i) => ({
                stackId: i,
                box: s.box,
                count: s.count,
                rawValue: s.rawValue,        // what Claude actually read (pre-snap)
                colorName: s.colorName,
                value: s.value,              // after snap + colorName + fallback
                source: s.source,            // which tier resolved this stack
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
