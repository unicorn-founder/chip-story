// src/app/api/playground/route.ts
//
// Server-side proxy for the docs-page demo.
//
// It exists because the browser cannot call the API directly: /api/v1/count
// sends no CORS headers, and an API key in client JavaScript is a key every
// visitor has. So the key stays here and the browser only ever names a sample.
//
// The browser never supplies an image or the denominations — only a sample id
// from a server-side allow-list. That means this endpoint cannot be turned into
// a free general-purpose counting API by crafting a request, which is exactly
// what an uploadable public demo would become.

import { NextResponse, type NextRequest } from 'next/server';
import { findSample, SAMPLES } from '@/app/playground/samples';
import {
    checkRateLimit,
    clientKeyFromRequest,
    RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_LABEL,
} from '@/lib/rate-limit';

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

export async function POST(req: NextRequest) {
    if (SAMPLES.length === 0) {
        return fail(503, 'The demo has no samples configured yet.');
    }

    // Validate the request before the environment, so a bad sample id reports
    // as a bad sample id rather than as a configuration problem.
    let sampleId: string;
    try {
        const body = await req.json();
        sampleId = String(body?.sample_id ?? '');
    } catch {
        return fail(400, 'Invalid request body.');
    }

    const sample = findSample(sampleId);
    if (!sample) return fail(400, 'Unknown sample.');

    const key = process.env.PLAYGROUND_API_KEY;
    if (!key) {
        console.error('[playground] PLAYGROUND_API_KEY is not set', configReport());
        return NextResponse.json(
            { error: 'The demo is not configured.', config: configReport() },
            { status: 503 }
        );
    }

    // Rate limit AFTER validating the sample, so a typo doesn't burn a run.
    const clientKey = await clientKeyFromRequest(req);
    const limit = checkRateLimit(clientKey);
    if (!limit.allowed) {
        return fail(
            429,
            `Demo limit reached — ${RATE_LIMIT_MAX} runs per ${RATE_LIMIT_WINDOW_LABEL}. ` +
                'Create a free account for your own key.',
            limit.retryAfter
        );
    }

    // Read the sample from our own public/ over HTTP rather than the
    // filesystem: static assets are reliably served in every deployment target,
    // whereas fs access to public/ depends on output tracing.
    const origin = req.nextUrl.origin;
    let imageBlob: Blob;
    try {
        const res = await fetch(`${origin}/samples/${sample.file}`, { cache: 'force-cache' });
        if (!res.ok) throw new Error(`sample fetch failed (${res.status})`);
        imageBlob = await res.blob();
    } catch (e) {
        console.error('[playground] could not read sample', sample.file, e);
        return fail(500, 'Could not load the sample image.');
    }

    const form = new FormData();
    form.append('image', imageBlob, sample.file);
    form.append('denominations', JSON.stringify(sample.denominations));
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
            sample: {
                id: sample.id,
                label: sample.label,
                file: sample.file,
                denominations: sample.denominations,
                expectedTotal: sample.expectedTotal ?? null,
                expectRejection: !!sample.expectRejection,
                note: sample.note ?? null,
            },
            result: payload,
            demo_runs_remaining: limit.remaining,
        },
        { status: 200 }
    );
}
