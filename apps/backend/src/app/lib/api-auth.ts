// app/lib/api-auth.ts
//
// The gate every /api/v1/* route passes through.
//
// One `api_gate` RPC does authentication, the per-minute rate limit and the
// monthly quota reservation in a single atomic round trip — see the migration
// in supabase/portal/migrations for why that has to be one statement rather than a
// read-then-write from here.
//
// Usage:
//
//   const gate = await authenticateApiRequest(req, {endpoint: '/v1/count', units: 1});
//   if (!gate.ok) return gate.response;
//   ...
//   return gate.finish(NextResponse.json(payload));            // 2xx, keeps the quota
//   return gate.fail(500, 'internal_error', 'Something broke'); // refunds the quota

import { NextRequest, NextResponse } from 'next/server';
import { getPortalAdmin } from '@/app/lib/supabase-portal-admin';
import { hashApiKey, looksLikeApiKey } from '@/app/lib/api-keys';

export type ApiErrorCode =
    | 'missing_api_key'
    | 'invalid_key'
    | 'revoked_key'
    | 'expired_key'
    | 'org_suspended'
    | 'rate_limited'
    | 'quota_exceeded'
    | 'invalid_request'
    | 'payload_too_large'
    | 'unsupported_media_type'
    | 'invalid_framing'
    | 'upstream_error'
    | 'internal_error';

/** Machine-readable error body. Stable across versions — customers parse this. */
export interface ApiErrorBody {
    error: {
        code: ApiErrorCode;
        message: string;
        /** Present on 429 only: seconds to wait before retrying. */
        retry_after?: number;
    };
}

const STATUS_FOR: Record<ApiErrorCode, number> = {
    missing_api_key: 401,
    invalid_key: 401,
    revoked_key: 401,
    expired_key: 401,
    org_suspended: 403,
    rate_limited: 429,
    quota_exceeded: 402,
    invalid_request: 400,
    payload_too_large: 413,
    unsupported_media_type: 415,
    invalid_framing: 422,
    upstream_error: 502,
    internal_error: 500,
};

const MESSAGE_FOR: Partial<Record<ApiErrorCode, string>> = {
    missing_api_key:
        'No API key provided. Send it as `Authorization: Bearer cs_live_...`.',
    invalid_key: 'The API key provided is not valid.',
    revoked_key: 'This API key has been revoked.',
    expired_key: 'This API key has expired.',
    org_suspended: 'This account is suspended. Contact support.',
    rate_limited: 'Rate limit exceeded. Slow down and retry.',
    quota_exceeded:
        'Monthly request quota exhausted. Upgrade your plan or wait for the next period.',
    invalid_framing:
        'The photo is not a single row of side-by-side chip stacks. See the framing requirements in the docs.',
};

export interface GateContext {
    orgId: string;
    apiKeyId: string;
    environment: 'live' | 'test';
    plan: string;
    quotaLimit: number;
    quotaUsed: number;
    rateLimit: number;
    rateUsed: number;
    rateReset: number;
}

interface GateSuccess {
    ok: true;
    ctx: GateContext;
    /** Attach usage headers and log a successful request. */
    finish(response: NextResponse): Promise<NextResponse>;
    /** Log a failure. Refunds the reserved quota for 5xx (our fault, not theirs). */
    fail(status: number, code: ApiErrorCode, message?: string): Promise<NextResponse>;
}

interface GateFailure {
    ok: false;
    response: NextResponse;
}

export type GateResult = GateSuccess | GateFailure;

export function apiError(
    code: ApiErrorCode,
    message?: string,
    extra?: { retryAfter?: number; headers?: Record<string, string> }
): NextResponse {
    const status = STATUS_FOR[code] ?? 500;
    const body: ApiErrorBody = {
        error: {
            code,
            message: message ?? MESSAGE_FOR[code] ?? 'Request failed.',
            ...(extra?.retryAfter != null ? { retry_after: extra.retryAfter } : {}),
        },
    };
    const headers: Record<string, string> = { ...(extra?.headers ?? {}) };
    if (extra?.retryAfter != null) headers['Retry-After'] = String(extra.retryAfter);
    if (code === 'missing_api_key' || code === 'invalid_key') {
        headers['WWW-Authenticate'] = 'Bearer realm="Chips Story API"';
    }
    return NextResponse.json(body, { status, headers });
}

/** `Authorization: Bearer <key>`, or `X-API-Key: <key>` as a convenience. */
function extractKey(req: NextRequest): string | null {
    const auth = req.headers.get('authorization');
    if (auth) {
        const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
        if (m) return m[1].trim();
    }
    const header = req.headers.get('x-api-key');
    return header ? header.trim() : null;
}

function usageHeaders(ctx: GateContext): Record<string, string> {
    return {
        'X-RateLimit-Limit': String(ctx.rateLimit),
        'X-RateLimit-Remaining': String(Math.max(0, ctx.rateLimit - ctx.rateUsed)),
        'X-RateLimit-Reset': String(ctx.rateReset),
        'X-Quota-Limit': String(ctx.quotaLimit),
        'X-Quota-Remaining': String(Math.max(0, ctx.quotaLimit - ctx.quotaUsed)),
    };
}

interface GateOptions {
    /** Path recorded in the usage log, e.g. '/v1/count'. */
    endpoint: string;
    /** Billable units to reserve up front. Defaults to 1. */
    units?: number;
}

export async function authenticateApiRequest(
    req: NextRequest,
    { endpoint, units = 1 }: GateOptions
): Promise<GateResult> {
    const startedAt = Date.now();
    const presented = extractKey(req);

    if (!presented) return { ok: false, response: apiError('missing_api_key') };
    if (!looksLikeApiKey(presented)) return { ok: false, response: apiError('invalid_key') };

    const supabase = getPortalAdmin();
    const { data, error } = await supabase.rpc('api_gate', {
        p_key_hash: hashApiKey(presented),
        p_units: units,
    });

    if (error) {
        console.error('[api-auth] api_gate failed', error);
        return { ok: false, response: apiError('internal_error', 'Authentication is unavailable.') };
    }

    const gate = data as Record<string, unknown>;

    if (!gate?.allowed) {
        const reason = (gate?.reason as ApiErrorCode) ?? 'invalid_key';
        const retryAfter =
            reason === 'rate_limited' ? Number(gate?.retry_after ?? 60) : undefined;
        return { ok: false, response: apiError(reason, undefined, { retryAfter }) };
    }

    const ctx: GateContext = {
        orgId: String(gate.org_id),
        apiKeyId: String(gate.api_key_id),
        environment: gate.environment === 'test' ? 'test' : 'live',
        plan: String(gate.plan ?? 'free'),
        quotaLimit: Number(gate.quota_limit ?? 0),
        quotaUsed: Number(gate.quota_used ?? 0),
        rateLimit: Number(gate.rate_limit ?? 0),
        rateUsed: Number(gate.rate_used ?? 0),
        rateReset: Number(gate.rate_reset ?? 0),
    };

    const log = (statusCode: number, errorCode?: string) =>
        recordUsage({
            orgId: ctx.orgId,
            apiKeyId: ctx.apiKeyId,
            endpoint,
            method: req.method,
            statusCode,
            durationMs: Date.now() - startedAt,
            units,
            errorCode,
        });

    return {
        ok: true,
        ctx,
        async finish(response: NextResponse) {
            for (const [k, v] of Object.entries(usageHeaders(ctx))) response.headers.set(k, v);
            await log(response.status);
            return response;
        },
        async fail(status: number, code: ApiErrorCode, message?: string) {
            // A 5xx means we took the request and failed to serve it. Charging
            // for that is indefensible, so hand the units back.
            if (status >= 500) {
                const admin = getPortalAdmin();
                const { error: refundErr } = await admin.rpc('api_refund_units', {
                    p_org_id: ctx.orgId,
                    p_units: units,
                });
                if (refundErr) console.error('[api-auth] quota refund failed', refundErr);
            }
            await log(status, code);
            const body: ApiErrorBody = {
                error: { code, message: message ?? MESSAGE_FOR[code] ?? 'Request failed.' },
            };
            return NextResponse.json(body, { status, headers: usageHeaders(ctx) });
        },
    };
}

interface UsageRecord {
    orgId: string;
    apiKeyId: string;
    endpoint: string;
    method: string;
    statusCode: number;
    durationMs: number;
    units: number;
    errorCode?: string;
}

/** Fire-and-forget-ish: a failed usage insert must never fail the API call. */
async function recordUsage(r: UsageRecord): Promise<void> {
    try {
        const { error } = await getPortalAdmin().from('api_usage').insert({
            org_id: r.orgId,
            api_key_id: r.apiKeyId,
            endpoint: r.endpoint,
            method: r.method,
            status_code: r.statusCode,
            duration_ms: r.durationMs,
            units: r.units,
            error_code: r.errorCode ?? null,
        });
        if (error) console.error('[api-auth] usage insert failed', error);
    } catch (e) {
        console.error('[api-auth] usage insert threw', e);
    }
}
