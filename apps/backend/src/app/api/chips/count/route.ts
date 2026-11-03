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
import { runChipCount, MAX_SOURCE_BYTES, type CountMode } from '@/app/lib/count-pipeline';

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

        // Eval-only knob for the counting mode A/B (whole-frame segmentation vs
        // per-stack crops). Internal route only — the public API has no business
        // exposing a tuning parameter. Validated up here with the rest of the
        // body, before the image is fetched: a misspelt mode is rejected rather
        // than silently defaulted, because a sweep that quietly measured the
        // incumbent twice is worse than a sweep that failed.
        const COUNT_MODES: CountMode[] = ['perStack', 'fullImage', 'hybrid'];
        if (body?.countMode != null && !COUNT_MODES.includes(body.countMode)) {
            return NextResponse.json(
                { error: `countMode must be one of ${COUNT_MODES.join(', ')}.` },
                { status: 400 }
            );
        }
        const countMode = body?.countMode as CountMode | undefined;

        // 'hybrid' trigger, sweepable from the eval the same way. Neither is a
        // production knob; both exist so the escalation rule can be measured
        // rather than argued about.
        const hybridMinCount =
            typeof body?.hybridMinCount === 'number' && body.hybridMinCount > 0
                ? body.hybridMinCount
                : undefined;
        const hybridMaxCount =
            typeof body?.hybridMaxCount === 'number' && body.hybridMaxCount > 0
                ? body.hybridMaxCount
                : undefined;
        const hybridMaxConfidence =
            typeof body?.hybridMaxConfidence === 'number' &&
            body.hybridMaxConfidence > 0 &&
            body.hybridMaxConfidence <= 1
                ? body.hybridMaxConfidence
                : undefined;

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
            supabase.from('event_chips').select('id, value, color, color_name, photo_url').eq('event_id', eventId),
            fetchImage(validatedUrl),
        ]);

        const { data: eventChips, error: chipsErr } = eventChipsResult;
        if (chipsErr) return NextResponse.json({ error: chipsErr.message }, { status: 500 });
        if (!eventChips || eventChips.length === 0) {
            return NextResponse.json({ error: 'No event_chips defined for this event.' }, { status: 400 });
        }

        // Eval-only knob for sweeping the segmentation threshold. Internal route
        // only, same reasoning as countMode above. NB it does not track the
        // mode: 0.75 was tuned for per-stack crops, so a full-image sweep must
        // pass both.
        const segConfidence =
            typeof body?.segConfidence === 'number' && body.segConfidence > 0
                ? body.segConfidence
                : undefined;

        // Eval-only, like the knobs above. Bounded: below ~600 nothing is
        // countable, and above 4096 we would be sending multi-megabyte frames to
        // Roboflow for detail the camera probably never captured.
        const maxDim =
            typeof body?.maxDim === 'number' && body.maxDim >= 600 && body.maxDim <= 4096
                ? Math.round(body.maxDim)
                : undefined;

        // Defaults ON; only an explicit false disables it.
        const autoFit = body?.autoFit === false ? false : undefined;
        /** Send enrolled reference photos with each label read. Internal route
         *  only — the public API has no enrolled photos to send. Costs ~3x the
         *  label read, so it is opt-in per call. */
        const referenceMatch = body?.referenceMatch === true;
        const autoFitTarget =
            typeof body?.autoFitTarget === 'number' && body.autoFitTarget > 0 && body.autoFitTarget < 2
                ? body.autoFitTarget
                : undefined;

        const result = await runChipCount(original, eventChips, {
            debug,
            segConfidence,
            countMode,
            hybridMinCount,
            hybridMaxCount,
            hybridMaxConfidence,
            maxDim,
            autoFit,
            autoFitTarget,
            referenceMatch,
        });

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
            // Which counting path ran, and how many detections it discarded for
            // landing outside every stack. Stored with every eval result so a
            // run can be attributed to a mode months later.
            countMode: result.countMode,
            unassignedChips: result.unassignedChips,
            escalatedStacks: result.escalatedStacks,
            autoFitPad: result.autoFitPad,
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
