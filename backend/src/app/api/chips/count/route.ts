// app/api/chips/count/route.ts
//
// Assigns each detected stack box a DENOMINATION (and a human colour name) by
// asking Claude to read the value printed on its top-facing chip, and a COUNT
// from the per-chip segmentation. Colour MATCHING has been removed: denomination
// comes from the lit, printed top face, not the shadowed rim.
//
// Pipeline per stack box:
//   1. crop the top-face region of the box (colour JPEG)
//   2. Claude reads { value?, colorName } off it
//   3. snap the value to one of the event's registered denominations
//   4. count = number of detected chips whose centre falls in the box
// A stack whose value can't be read returns value=null + needsReview=true.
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

/** Crop the top-face region of a stack box to a colour JPEG, base64-encoded. */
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

    const out = await sharp(normalized)
        .extract({left, top, width, height})
        .resize({width: FACE_OUT_WIDTH, withoutEnlargement: false})
        .jpeg({quality: 85})
        .toBuffer();
    return out.toString('base64');
}

/** Ask Claude only for the denomination + human colour name of one chip face. */
async function readLabel(
    base64: string
): Promise<{value?: number; colorName: string} | null> {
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
This image shows a single poker chip. Return:
- "value": the printed denomination as an integer (omit it if not clearly readable).
- "colorName": a simple English name for the chip's dominant edge/rim color
  (e.g. Red, Orange, Pink, Gold, Yellow, Green, Blue, Purple, Black, White, Gray).
Do NOT return a hex color. Be conservative: if the value is blurred or cropped, omit it.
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

/** Rebuild the legacy summary block from per-stack OCR results. A stack with a
 *  read value contributes its whole count to that denomination; an unread stack
 *  (value=null) contributes only to `unmatched` and appears in no denomination. */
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
        const {imageUrl, eventId} = await req.json();
        if (!imageUrl) return NextResponse.json({error: 'imageUrl is required.'}, {status: 400});
        if (!eventId) return NextResponse.json({error: 'eventId is required.'}, {status: 400});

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
                    version: '20',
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

        // 4. Read each stack's top face with Claude (concurrent — independent calls).
        const stacks = await Promise.all(
            stackBoxes.map(async (box, i) => {
                const b64 = await cropTopFaceB64(normalized, box, img.width, img.height);
                const label = await readLabel(b64);
                const value = snapToKnownValue(label?.value, knownValues);
                const count = counts[i];
                return {
                    box,
                    value,
                    colorName: label?.colorName ?? null,
                    rawValue: label?.value ?? null,
                    count,
                    subtotal: value != null ? value * count : 0,
                    needsReview: value == null, // unread -> review (no colour fallback for now)
                };
            })
        );

        // 4b. Colour-match fallback for stacks OCR couldn't read (value == null).
        // Only those stacks' chips are sampled + classified, against ALL
        // references. The per-chip dominant match within each unread box votes
        // (majority value) for the stack's denomination. Every fallback stack is
        // flagged needsReview so the user confirms it.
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

        // Merge fallback into the stacks: an unread stack adopts its colour-matched
        // value (if any) and stays needsReview=true.
        stacks.forEach((s, i) => {
            if (s.value == null && fallbackValue[i] != null) {
                s.value = fallbackValue[i];
                s.subtotal = s.value! * s.count;
                s.needsReview = true; // colour fallback is never trusted blind
            }
        });

        // 5. Assemble the ORIGINAL response contract from the OCR results.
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
        // is flagged needsReview if ANY contributing stack came from the colour
        // fallback (stack.needsReview true).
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
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        console.log(message)
        return NextResponse.json({error: message}, {status: 500});
    }
}
