// app/api/chips/count/route.ts
//
// Internal (mobile app) chip counting. Denominations come from the event's
// registered `event_chips` rows, and the image must live in our own Supabase
// Storage bucket.
//
// The algorithm itself now lives in app/lib/count-pipeline.ts, shared with the
// public API at /api/v1/count. Response shape here is unchanged.
//
// Contract:
//   POST { imageUrl: string, eventId: string }
//   -> { eventId, total, denominations[], count, stackCount, image, references[],
//        summary, chips[] }

import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { runChipCount, MAX_SOURCE_BYTES } from '@/app/lib/count-pipeline';

export const runtime = 'nodejs';
export const maxDuration = 60; // per-stack segmentations run concurrently; allow headroom

const FETCH_TIMEOUT_MS = 10_000;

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
        const res = await fetch(url, { signal: controller.signal });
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
        const body = await req.json();
        const { imageUrl, eventId } = body;
        if (!imageUrl) return NextResponse.json({ error: 'imageUrl is required.' }, { status: 400 });
        if (!eventId) return NextResponse.json({ error: 'eventId is required.' }, { status: 400 });

        let debug = body?.debug === true || body?.debug === 1 || body?.debug === '1';
        try {
            const qp = new URL(req.url, 'http://localhost').searchParams.get('debug') ?? '';
            if (['1', 'true'].includes(qp.toLowerCase())) debug = true;
        } catch {
            /* req.url not absolute — body flag still applies */
        }

        const supabase = getSupabaseAdmin();

        // Load event denominations + fetch the image concurrently.
        const validatedUrl = assertAllowedUrl(imageUrl);
        const [eventChipsResult, original] = await Promise.all([
            supabase.from('event_chips').select('id, value, color, color_name').eq('event_id', eventId),
            fetchImage(validatedUrl),
        ]);

        const { data: eventChips, error: chipsErr } = eventChipsResult;
        if (chipsErr) return NextResponse.json({ error: chipsErr.message }, { status: 500 });
        if (!eventChips || eventChips.length === 0) {
            return NextResponse.json({ error: 'No event_chips defined for this event.' }, { status: 400 });
        }

        // Eval-only knob for sweeping the segmentation threshold. Internal route
        // only — the public API has no business exposing a tuning parameter.
        const segConfidence =
            typeof body?.segConfidence === 'number' && body.segConfidence > 0
                ? body.segConfidence
                : undefined;

        const result = await runChipCount(original, eventChips, { debug, segConfidence });

        const references = eventChips.map((c) => ({
            id: c.id,
            value: c.value,
            colorName: c.color_name,
            color: c.color,
        }));

        return NextResponse.json({
            eventId,
            total: result.total,
            denominations: result.denominations,
            count: result.count,
            stackCount: result.stackCount,
            // OCR tier health. `failed > 0` means denominations fell back to
            // colour matching for an infrastructure reason — the eval reads this
            // to tell a degraded run from a normal one.
            ocr: result.ocr,
            image: result.image,
            references,
            summary: result.summary,
            chips: result.chips,
            ...(result.debug ? { debug: result.debug } : {}),
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
