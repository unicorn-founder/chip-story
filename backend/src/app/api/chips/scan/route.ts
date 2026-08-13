// app/api/chips/scan/route.ts
//
// The mobile app's counting endpoint. One round trip: gate framing, then (if
// valid) count. Streams NDJSON so the app can show "checking framing" then
// "counting chips" as real phases rather than a single six-second spinner.
//
//   line 1: { phase:"framing", valid, reason?, stackCount }
//   line 2: { phase:"count", total, denominations, ...rich }   (only if valid)
//   on error: { phase:"error", error }
//
// Counting runs through app/lib/count-pipeline — the same code as the public
// /api/v1/count. It previously carried its own inline implementation pinned to
// an old stack-count version with colour-only denomination matching, while the
// newer per-stack + OCR pipeline was reachable only from /api/chips/count. That
// meant the app and the API were measured on different code and model upgrades
// landed in one but not the other.
//
// Do not name a model version here — STACK_COUNT_VERSION in count-pipeline.ts
// is the single source of truth, and a version written into a comment is one
// that goes stale silently.
//
// What the app gains from the move: OCR-first denomination reading (the printed
// value, rather than inferring from colour alone), per-stack apparent-size
// normalisation so short stacks are still detected, and the minimum-box-area
// filter that stops a neighbouring table's chips being counted as yours.
//
// What it keeps: streaming phases, reference-photo colour derivation, and the
// response shape.

import { NextRequest } from 'next/server';
import { resolveEventChipColors, EventChip } from '@/app/lib/match';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { runChipCount, FramingError, MAX_SOURCE_BYTES } from '@/app/lib/count-pipeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Was 30. The per-stack pipeline fires N segmentations and N OCR reads
// concurrently; /api/chips/count has always allowed 60 for the same work.
export const maxDuration = 60;

const FETCH_TIMEOUT_MS = 10_000;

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

                // Reference-photo colour derivation and the image fetch are
                // independent; overlap them. Colours feed the pipeline's
                // colour-match fallback tier, so they must be ready before it runs.
                const [resolvedChips, original] = await Promise.all([
                    resolveEventChipColors(eventChips as EventChip[], {
                        modelId: 'chip-references', version: '2', onlyMissing: !rederive,
                    }),
                    fetchImage(assertAllowedUrl(imageUrl)),
                ]);

                // Cache any newly derived colours back, so the next scan of this
                // event skips the reference inference entirely.
                const changed = resolvedChips.filter((c, idx) => c.color && c.color !== eventChips[idx].color);
                if (changed.length > 0) {
                    await Promise.all(changed.map((c) =>
                        supabase.from('event_chips').update({ color: c.color }).eq('id', c.id)
                    )).catch((e) => console.error('[scan] caching derived colors failed', e));
                }

                const result = await runChipCount(original, resolvedChips, {
                    framingCheck: 'strict',
                    // Fires between the framing inference and the per-stack work,
                    // which is exactly when the app should flip to "counting".
                    onFramingPassed: (stackCount) =>
                        send({ phase: 'framing', valid: true, stackCount }),
                });

                send({
                    phase: 'count',
                    total: result.total,
                    denominations: result.denominations,
                    count: result.count,
                    stackCount: result.stackCount,
                    image: result.image,
                    references: resolvedChips.map((c) => ({
                        id: c.id, value: c.value, colorName: c.color_name, color: c.color,
                    })),
                    summary: result.summary,
                    chips: result.chips,
                    stacks: result.stacks,
                });
                controller.close();
            } catch (e) {
                // A framing rejection is a normal outcome, not a failure: the app
                // shows the reason and sends the user back to retake. Keeping it
                // on the `framing` phase preserves the existing client contract.
                if (e instanceof FramingError) {
                    send({ phase: 'framing', valid: false, reason: e.message, stackCount: e.stackCount });
                    controller.close();
                    return;
                }
                send({ phase: 'error', error: e instanceof Error ? e.message : 'Unknown error' });
                controller.close();
            }
        },
    });

    return new Response(stream, {
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' },
    });
}
