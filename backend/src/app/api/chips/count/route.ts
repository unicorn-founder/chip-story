// app/api/chips/count/route.ts
//
// Counts + colour-matches a captured stack photo BEFORE any snapshot is saved.
// Re-keyed off { imageUrl, eventId }. Chips come from stack-count-inzqf; stacks
// are grouped by the framing-detector boxes (option A) and matched to the event's
// references.
//
// Contract:
//   POST { imageUrl: string, eventId: string }  (?rederive=1 to force ref re-derive)
//   -> { total, denominations[], ...rich (summary, chips, references) }

import {NextRequest, NextResponse} from 'next/server';
import sharp from 'sharp';
import {runSegmentation, RoboflowResponse} from '@/app/lib/roboflow';
import {decodeImage, sampleColorInPolygon, DecodedImage} from '@/app/lib/color';
import {classifyChips, resolveEventChipColors, DetectedChip, EventChip, StackBox} from '@/app/lib/match';
import {getSupabaseAdmin} from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_DIM = 1600;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

// Framing detector (option A grouping). Same model the frame-validity route uses.
const FRAMING_MODEL_ID = 'framing-detector';
const FRAMING_VERSION = '2';
const FRAMING_STACK_CLASS = 'Framing-Detector';
const FRAMING_MIN_CONF = 0.40;

function assertAllowedUrl(rawUrl: string): URL {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        throw new Error('Invalid imageUrl.');
    }
    if (url.protocol !== 'https:') {
        throw new Error('imageUrl must use https.');
    }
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

export async function POST(req: NextRequest) {
    try {
        const {imageUrl, eventId} = await req.json();
        if (!imageUrl) {
            return NextResponse.json({error: 'imageUrl is required.'}, {status: 400});
        }
        if (!eventId) {
            return NextResponse.json({error: 'eventId is required.'}, {status: 400});
        }

        const rederive = ['1', 'true'].includes(
            (new URL(req.url).searchParams.get('rederive') ?? '').toLowerCase()
        );

        const supabase = getSupabaseAdmin();

        // 1. Load the event's reference chips (by eventId, not via a snapshot).
        const {data: eventChips, error: chipsErr} = await supabase
            .from('event_chips')
            .select('id, value, color, color_name, photo_url')
            .eq('event_id', eventId);

        if (chipsErr) {
            return NextResponse.json({error: chipsErr.message}, {status: 500});
        }
        if (!eventChips || eventChips.length === 0) {
            return NextResponse.json({error: 'No event_chips defined for this event.'}, {status: 400});
        }

        // 1b. Resolve reference colours (concurrent with inference).
        const refsPromise = resolveEventChipColors(eventChips as EventChip[], {
            modelId: 'chip-references',
            version: '2',
            onlyMissing: !rederive,
        });

        // 2. Fetch + normalize the photo.
        const url = assertAllowedUrl(imageUrl);
        const original = await fetchImage(url);
        const normalized = await sharp(original)
            .rotate()
            .resize({width: MAX_DIM, height: MAX_DIM, fit: 'inside', withoutEnlargement: true})
            .jpeg({quality: 90})
            .toBuffer();
        const normalizedB64 = normalized.toString('base64');

        // 3. Per-chip segmentation + framing-detector stacks + pixel decode, concurrent.
        const [seg, frameSeg, img]: [RoboflowResponse, RoboflowResponse, DecodedImage] = await Promise.all([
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

        // 4. Sample colour per detected chip (scaled into decoded-image space).
        const sx = seg.image.width ? img.width / seg.image.width : 1;
        const sy = seg.image.height ? img.height / seg.image.height : 1;
        const needsScale = Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6;

        const detected: DetectedChip[] = seg.predictions.map((p, i) => {
            const polygon = needsScale
                ? p.points.map((pt) => ({x: pt.x * sx, y: pt.y * sy}))
                : p.points;
            return {
                id: p.detection_id ?? String(i),
                class: p.class,
                confidence: p.confidence,
                center: {x: p.x * sx, y: p.y * sy},
                bbox: {width: p.width * sx, height: p.height * sy},
                color: sampleColorInPolygon(img, polygon),
            };
        });

        // 4b. Scale framing-detector boxes into the SAME decoded-image space, so
        //     groupByBoxes can match chip centers against them. (frame-detector
        //     reports its own image dims, independent of the segmentation model's.)
        const fx = frameSeg.image.width ? img.width / frameSeg.image.width : 1;
        const fy = frameSeg.image.height ? img.height / frameSeg.image.height : 1;
        const stackBoxes: StackBox[] = frameSeg.predictions
            .filter((p) => p.class === FRAMING_STACK_CLASS && p.confidence >= FRAMING_MIN_CONF)
            .map((p) => ({
                x: p.x * fx,
                y: p.y * fy,
                width: p.width * fx,
                height: p.height * fy,
            }));

        // 4c. Resolve references, cache any derived colours that changed (best-effort).
        const resolvedChips = await refsPromise;
        const changed = resolvedChips.filter(
            (c, idx) => c.color && c.color !== eventChips[idx].color
        );
        /*if (changed.length > 0) {
            await Promise.all(
                changed.map((c) =>
                    supabase.from('event_chips').update({color: c.color}).eq('id', c.id)
                )
            ).catch((e) => console.error('[count] caching derived colors failed', e));
        }*/

        // 5. Classify, grouping by framing-detector boxes (falls back to x-gap if empty).
        const {chips, summary} = classifyChips(detected, resolvedChips, {stackBoxes});

        // 6. Shape the response the processing screen consumes ({ total, denominations }),
        //    while preserving the rich payload. Cast to any -- confirm the
        //    DenominationTally field names against your match.ts (value/count/color/needsReview).
        const denominations = summary.byDenomination.map((d) => ({
            value: d.value,
            count: d.count,
            color: d.color ?? null,
            needsReview: !!d.needsReview,
        }));
        const total = denominations.reduce((s, d) => s + d.value * d.count, 0);

        return NextResponse.json({
            eventId,
            total,
            denominations,
            // rich extras
            count: chips.length,
            stackCount: stackBoxes.length,
            image: {width: img.width, height: img.height},
            references: resolvedChips.map((c) => ({
                id: c.id,
                value: c.value,
                colorName: c.color_name,
                color: c.color,
            })),
            summary,
            chips,
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({error: message}, {status: 500});
    }
}
