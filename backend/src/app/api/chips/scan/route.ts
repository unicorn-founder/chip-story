// app/api/chips/scan/route.ts
// One round trip: gate framing, then (if valid) count. Streams NDJSON so the app
// can show "checking framing" then "counting chips" as real phases.
//   line 1: { phase:"framing", valid, reason?, stackCount }
//   line 2: { phase:"count", total, denominations, ...rich }   (only if valid)
//   on error: { phase:"error", error }

import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { runSegmentation, RoboflowResponse } from '@/app/lib/roboflow';
import { decodeImage, sampleColorInPolygon, DecodedImage } from '@/app/lib/color';
import { classifyChips, resolveEventChipColors, DetectedChip, EventChip, StackBox } from '@/app/lib/match';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import {
    validateArrangement, filterStacks,
    FRAMING_MODEL_ID, FRAMING_VERSION,
} from '@/app/lib/framing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_DIM = 1600;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

function assertAllowedUrl(rawUrl: string): URL {
    let url: URL;
    try { url = new URL(rawUrl); } catch { throw new Error('Invalid imageUrl.'); }
    if (url.protocol !== 'https:') throw new Error('imageUrl must use https.');
    const projectUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
    const allowedHost = projectUrl ? new URL(projectUrl).host : null;
    if (allowedHost) { if (url.host !== allowedHost) throw new Error('imageUrl host not allowed.'); }
    else if (!url.host.endsWith('.supabase.co')) throw new Error('imageUrl host not allowed.');
    if (!url.pathname.startsWith('/storage/v1/object/')) throw new Error('imageUrl must point to a Supabase Storage object.');
    return url;
}

async function fetchImage(url: URL): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`Failed to fetch photo (${res.status}).`);
        if (!(res.headers.get('content-type') ?? '').startsWith('image/')) throw new Error('imageUrl did not return an image.');
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength > MAX_SOURCE_BYTES) throw new Error('Photo exceeds maximum size.');
        return buf;
    } finally { clearTimeout(timer); }
}

export async function POST(req: NextRequest) {
    const { imageUrl, eventId } = await req.json();
    const rederive = ['1', 'true'].includes((new URL(req.url).searchParams.get('rederive') ?? '').toLowerCase());

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
            const send = (o: unknown) => controller.enqueue(encoder.encode(JSON.stringify(o) + '\n'));
            try {
                if (!imageUrl) throw new Error('imageUrl is required.');
                if (!eventId) throw new Error('eventId is required.');

                const supabase = getSupabaseAdmin();
                const { data: eventChips, error: chipsErr } = await supabase
                    .from('event_chips').select('id, value, color, color_name, photo_url').eq('event_id', eventId);
                if (chipsErr) throw new Error(chipsErr.message);
                if (!eventChips?.length) throw new Error('No event_chips defined for this event.');

                // Kick off reference resolution early; we only need it if framing passes.
                const refsPromise = resolveEventChipColors(eventChips as EventChip[], {
                    modelId: 'chip-references', version: '2', onlyMissing: !rederive,
                });

                // Fetch + normalize ONCE.
                const original = await fetchImage(assertAllowedUrl(imageUrl));
                const normalized = await sharp(original)
                    .rotate().resize({ width: MAX_DIM, height: MAX_DIM, fit: 'inside', withoutEnlargement: true })
                    .jpeg({ quality: 90 }).toBuffer();
                const normalizedB64 = normalized.toString('base64');

                // Framing detector + pixel decode, concurrently.
                const [frameSeg, img]: [RoboflowResponse, DecodedImage] = await Promise.all([
                    runSegmentation(normalizedB64, {
                        modelId: FRAMING_MODEL_ID, version: FRAMING_VERSION,
                        confidence: 40,
                    }),
                    decodeImage(normalized),
                ]);

                // ── PHASE 1: framing ──
                const frameArea = frameSeg.image.width * frameSeg.image.height;
                const filtered = filterStacks(frameSeg.predictions, frameArea);
                const validity = validateArrangement(filtered);
                send({ phase: 'framing', valid: validity.valid, reason: validity.reason, stackCount: filtered.length });
                if (!validity.valid) { controller.close(); return; }   // short-circuit: no counting

                // ── PHASE 2: count (reuses the SAME framing boxes for grouping) ──
                const seg = await runSegmentation(normalizedB64, {
                    modelId: 'stack-count-inzqf', version: '20', confidence: 0.75, overlap: 0.8,
                });

                const sx = seg.image.width ? img.width / seg.image.width : 1;
                const sy = seg.image.height ? img.height / seg.image.height : 1;
                const needsScale = Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6;
                const detected: DetectedChip[] = seg.predictions.map((p, i) => ({
                    id: p.detection_id ?? String(i),
                    class: p.class,
                    confidence: p.confidence,
                    center: { x: p.x * sx, y: p.y * sy },
                    bbox: { width: p.width * sx, height: p.height * sy },
                    color: sampleColorInPolygon(img, needsScale ? p.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy })) : p.points),
                }));

                const fx = frameSeg.image.width ? img.width / frameSeg.image.width : 1;
                const fy = frameSeg.image.height ? img.height / frameSeg.image.height : 1;
                const stackBoxes: StackBox[] = filtered.map((p) => ({
                    x: p.x * fx, y: p.y * fy, width: p.width * fx, height: p.height * fy,
                }));

                const resolvedChips = await refsPromise;
                const changed = resolvedChips.filter((c, idx) => c.color && c.color !== eventChips[idx].color);
                if (changed.length > 0) {
                    await Promise.all(changed.map((c) =>
                        supabase.from('event_chips').update({ color: c.color }).eq('id', c.id)
                    )).catch((e) => console.error('[scan] caching derived colors failed', e));
                }

                const { chips, summary } = classifyChips(detected, resolvedChips, { stackBoxes });
                const denominations = summary.byDenomination.map((d) => ({
                    value: d.value, count: d.count, color: d.color ?? null, needsReview: !!d.needsReview,
                }));
                const total = denominations.reduce((s, d) => s + d.value * d.count, 0);

                send({
                    phase: 'count', total, denominations,
                    count: chips.length, stackCount: stackBoxes.length,
                    image: { width: img.width, height: img.height },
                    references: resolvedChips.map((c) => ({ id: c.id, value: c.value, colorName: c.color_name, color: c.color })),
                    summary, chips,
                });
                controller.close();
            } catch (e) {
                send({ phase: 'error', error: e instanceof Error ? e.message : 'Unknown error' });
                controller.close();
            }
        },
    });

    return new Response(stream, {
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' },
    });
}