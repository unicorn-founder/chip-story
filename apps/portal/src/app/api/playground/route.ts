// src/app/api/playground/route.ts
//
// Server-side proxy for the docs-page demo.
//
// It exists because the browser cannot call the API directly: /api/v1/count
// sends no CORS headers, and an API key in client JavaScript is a key every
// visitor has. So the key stays here and the browser only ever names a sample.
//
// It accepts EITHER a sample id from a server-side allow-list, or an uploaded
// photo plus denominations.
//
// READ THIS BEFORE CHANGING ANYTHING HERE. Accepting uploads means this
// endpoint IS a free, unauthenticated counting API for anyone who finds it —
// that is not a side effect, it is the feature. The per-IP limiter that used to
// stand in front of it has been removed deliberately (2026-08-16), so the only
// remaining ceiling is the demo org's monthly quota and per-minute rate limit,
// enforced in Postgres by `api_gate`. That ceiling is real and cannot be
// exceeded, but nothing now stops ONE visitor consuming the whole month's demo
// budget in an afternoon. Keep the demo org's quota set to a number you are
// willing to lose, and put the limiter back before this gets any traffic worth
// abusing — src/lib/rate-limit.ts is still there, unused.

import { NextResponse, type NextRequest } from 'next/server';
import { findSample, SAMPLES } from '@/app/playground/samples';

export const runtime = 'nodejs';
// The counting call takes several seconds; allow the same headroom the API does.
export const maxDuration = 60;

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://api.chipsstory.com';

interface PlaygroundError {
    error: string;
    /** Present on 429. */
    retry_after?: number;
}

const fail = (status: number, error: string, retryAfter?: number) =>
    NextResponse.json<PlaygroundError>(
        { error, ...(retryAfter ? { retry_after: retryAfter } : {}) },
        { status, ...(retryAfter ? { headers: { 'Retry-After': String(retryAfter) } } : {}) }
    );

/**
 * Names only, never values. "The demo is not configured" is indistinguishable
 * from a dozen deployment mistakes — wrong Vercel project, wrong environment
 * scope, a typo'd variable name, a redeploy that didn't pick the change up —
 * and none of those are visible from outside. This reports which variables the
 * running function can actually see so the answer takes one request instead of
 * a guessing round trip.
 *
 * Safe to expose: booleans and a public URL. A `true` here leaks nothing that
 * a successful demo run wouldn't already imply.
 */
function configReport() {
    return {
        api_key_present: !!process.env.PLAYGROUND_API_KEY,
        ip_salt_present: !!process.env.PLAYGROUND_IP_SALT,
        api_base: API_BASE,
        samples: SAMPLES.length,
    };
}

export async function GET() {
    // Health check. Lets you confirm configuration without spending a demo run.
    return NextResponse.json({ ok: !!process.env.PLAYGROUND_API_KEY, ...configReport() });
}

/** Ceiling on an uploaded image, matching the API's own. */
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_DENOMINATIONS = 12;

/** What we forward upstream, from either request shape. */
interface Job {
    blob: Blob;
    filename: string;
    denominations: { value: number; color_name?: string }[];
    /** Echoed back so the client can render provenance. Uploads have no
     *  expected total — there is nothing to compare against. */
    meta: {
        id: string; label: string; file: string;
        expectedTotal: number | null; expectRejection: boolean; note: string | null;
    };
}

/** Uploaded photo + denominations, as multipart. */
async function jobFromUpload(req: NextRequest): Promise<Job | { error: string }> {
    let form: FormData;
    try {
        form = await req.formData();
    } catch {
        return { error: 'Invalid upload.' };
    }
    const image = form.get('image');
    if (!(image instanceof Blob)) return { error: 'No image was attached.' };
    if (image.size === 0) return { error: 'The image was empty.' };
    if (image.size > MAX_UPLOAD_BYTES) return { error: 'Images must be under 15 MB.' };
    if (image.type && !image.type.startsWith('image/')) return { error: 'That file is not an image.' };

    let parsed: unknown;
    try {
        parsed = JSON.parse(String(form.get('denominations') ?? ''));
    } catch {
        return { error: 'Denominations must be valid JSON.' };
    }
    if (!Array.isArray(parsed) || parsed.length === 0) return { error: 'List at least one denomination.' };
    if (parsed.length > MAX_DENOMINATIONS) return { error: `At most ${MAX_DENOMINATIONS} denominations.` };
    const denominations: { value: number; color_name?: string }[] = [];
    for (const d of parsed) {
        const v = Number((d as { value?: unknown })?.value);
        if (!Number.isInteger(v) || v <= 0) return { error: 'Every denomination must be a whole number above zero.' };
        if (denominations.some((x) => x.value === v)) return { error: `${v} is listed twice.` };
        // Colour is optional, and it earns its place: it is a resolution tier in
        // its own right and it cross-checks the printed face. Bounded and
        // character-restricted because it is free text from the public web.
        const rawName = (d as { color_name?: unknown })?.color_name;
        if (rawName == null || rawName === '') { denominations.push({ value: v }); continue; }
        if (typeof rawName !== 'string') return { error: 'Colour names must be text.' };
        const name = rawName.trim();
        if (name.length > 24 || !/^[\p{L}][\p{L}\s-]*$/u.test(name)) {
            return { error: `"${name.slice(0, 24)}" does not look like a colour name.` };
        }
        denominations.push({ value: v, color_name: name });
    }

    const filename = (image instanceof File && image.name) || 'upload.jpg';
    return {
        blob: image,
        filename,
        denominations,
        meta: {
            id: 'upload', label: filename, file: filename,
            expectedTotal: null, expectRejection: false,
            note: 'Your photo, sent exactly as supplied — not cropped or resized first.',
        },
    };
}

export async function POST(req: NextRequest) {
    const isUpload = (req.headers.get('content-type') ?? '').includes('multipart/form-data');

    if (!isUpload && SAMPLES.length === 0) {
        return fail(503, 'The demo has no samples configured yet.');
    }

    // Validate the request before the environment, so a bad sample id reports
    // as a bad sample id rather than as a configuration problem.
    let sample: ReturnType<typeof findSample> | undefined;
    let upload: Job | null = null;
    if (isUpload) {
        const j = await jobFromUpload(req);
        if ('error' in j) return fail(400, j.error);
        upload = j;
    } else {
        let sampleId: string;
        try {
            const body = await req.json();
            sampleId = String(body?.sample_id ?? '');
        } catch {
            return fail(400, 'Invalid request body.');
        }
        sample = findSample(sampleId);
        if (!sample) return fail(400, 'Unknown sample.');
    }

    const key = process.env.PLAYGROUND_API_KEY;
    if (!key) {
        console.error('[playground] PLAYGROUND_API_KEY is not set', configReport());
        return NextResponse.json(
            { error: 'The demo is not configured.', config: configReport() },
            { status: 503 }
        );
    }

    // No per-IP limiter — see the note at the top of this file. The demo org's
    // quota in Postgres is the only ceiling now.

    let job: Job;
    if (upload) {
        job = upload;
    } else {
        // Read the sample from our own public/ over HTTP rather than the
        // filesystem: static assets are reliably served in every deployment
        // target, whereas fs access to public/ depends on output tracing.
        const origin = req.nextUrl.origin;
        try {
            const res = await fetch(`${origin}/samples/${sample!.file}`, { cache: 'force-cache' });
            if (!res.ok) throw new Error(`sample fetch failed (${res.status})`);
            job = {
                blob: await res.blob(),
                filename: sample!.file,
                denominations: sample!.denominations,
                meta: {
                    id: sample!.id, label: sample!.label, file: sample!.file,
                    expectedTotal: sample!.expectedTotal ?? null,
                    expectRejection: !!sample!.expectRejection,
                    note: sample!.note ?? null,
                },
            };
        } catch (e) {
            console.error('[playground] could not read sample', sample!.file, e);
            return fail(500, 'Could not load the sample image.');
        }
    }

    const form = new FormData();
    form.append('image', job.blob, job.filename);
    form.append('denominations', JSON.stringify(job.denominations));
    // Left at the default (on) deliberately — the rejection path is part of
    // what the demo is showing.
    form.append('strict_framing', 'true');

    const started = Date.now();
    let apiRes: Response;
    try {
        apiRes = await fetch(`${API_BASE}/api/v1/count`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}` },
            body: form,
        });
    } catch (e) {
        console.error('[playground] upstream call failed', e);
        return fail(502, 'The API did not respond. Try again in a moment.');
    }

    const payload = await apiRes.json().catch(() => null);

    // Pass the API's own status and body through untouched. A 422 for the
    // badly-framed sample is a successful demonstration, not an error, and the
    // client decides how to present it.
    return NextResponse.json(
        {
            ok: apiRes.ok,
            status: apiRes.status,
            duration_ms: Date.now() - started,
            sample: { ...job.meta, denominations: job.denominations },
            result: payload,
        },
        { status: 200 }
    );
}
