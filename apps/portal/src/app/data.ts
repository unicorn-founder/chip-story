// src/app/data.ts
//
// Server-side reads for the portal. Every query goes through the user's session
// client, so RLS scopes results to orgs the caller actually belongs to — none of
// these functions filter by org id defensively, because the database already
// does and doing it twice invites the two checks to drift apart.

import { createPortalServerClient } from '@/lib/supabase-portal';

export interface PortalOrg {
    id: string;
    name: string;
    slug: string;
    plan: string;
    monthly_quota: number;
    rate_limit_per_minute: number;
    suspended_at: string | null;
}

export interface PortalKey {
    id: string;
    name: string;
    prefix: string;
    last_four: string;
    environment: 'live' | 'test';
    created_at: string;
    last_used_at: string | null;
    revoked_at: string | null;
}

export interface UsageRow {
    id: number;
    endpoint: string;
    method: string;
    status_code: number;
    duration_ms: number | null;
    units: number;
    error_code: string | null;
    created_at: string;
    api_key_id: string | null;
}

/** The caller's organization, or null if they haven't created one yet.
 *  Multi-org membership is supported by the schema; the UI shows the first one
 *  until there's a reason to build an org switcher. */
export async function getCurrentOrg(): Promise<PortalOrg | null> {
    const supabase = await createPortalServerClient();
    const { data, error } = await supabase
        .from('api_organizations')
        .select('id, name, slug, plan, monthly_quota, rate_limit_per_minute, suspended_at')
        .order('created_at', { ascending: true })
        .limit(1);

    if (error) {
        console.error('[portal] getCurrentOrg failed', error);
        return null;
    }
    return (data?.[0] as PortalOrg) ?? null;
}

export async function getApiKeys(orgId: string): Promise<PortalKey[]> {
    const supabase = await createPortalServerClient();
    const { data, error } = await supabase
        .from('api_keys')
        .select('id, name, prefix, last_four, environment, created_at, last_used_at, revoked_at')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });

    if (error) {
        console.error('[portal] getApiKeys failed', error);
        return [];
    }
    return (data ?? []) as PortalKey[];
}

export async function getRecentUsage(orgId: string, limit = 50): Promise<UsageRow[]> {
    const supabase = await createPortalServerClient();
    const { data, error } = await supabase
        .from('api_usage')
        .select('id, endpoint, method, status_code, duration_ms, units, error_code, created_at, api_key_id')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false })
        .limit(limit);

    if (error) {
        console.error('[portal] getRecentUsage failed', error);
        return [];
    }
    return (data ?? []) as UsageRow[];
}

export interface UsageSummary {
    /** Units consumed this calendar month — the number the quota is measured against. */
    quotaUsed: number;
    /** Requests in the last 30 days, bucketed by day (oldest first). */
    daily: { date: string; count: number; errors: number }[];
    totalRequests30d: number;
    failedRequests30d: number;
    /** Requests in the 30 days BEFORE that window, for the trend figure. */
    totalRequestsPrev30d: number;
    /**
     * Percentage change vs the previous 30 days. Null when there is no prior
     * traffic to compare against — "+100%" off a base of zero is noise, not a
     * trend, and showing it makes the first week of usage look like a spike.
     */
    trendPct: number | null;
    /** Median round-trip time over the last 30 days, in ms. Null if no data. */
    medianLatencyMs: number | null;
    /** 95th percentile latency — the number that actually reflects tail pain. */
    p95LatencyMs: number | null;
}

export async function getUsageSummary(orgId: string): Promise<UsageSummary> {
    const supabase = await createPortalServerClient();

    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 29);
    since.setUTCHours(0, 0, 0, 0);

    const period = new Date();
    period.setUTCDate(1);
    period.setUTCHours(0, 0, 0, 0);

    // Start of the preceding 30-day window, for the trend comparison.
    const prevSince = new Date(since);
    prevSince.setUTCDate(prevSince.getUTCDate() - 30);

    const [counterRes, usageRes, prevRes] = await Promise.all([
        supabase
            .from('api_usage_counters')
            .select('used')
            .eq('org_id', orgId)
            .eq('period', period.toISOString().slice(0, 10))
            .maybeSingle(),
        supabase
            .from('api_usage')
            .select('status_code, duration_ms, created_at')
            .eq('org_id', orgId)
            .gte('created_at', since.toISOString())
            .order('created_at', { ascending: true })
            .limit(10_000),
        // Count only — we never render these rows, just their total.
        supabase
            .from('api_usage')
            .select('id', { count: 'exact', head: true })
            .eq('org_id', orgId)
            .gte('created_at', prevSince.toISOString())
            .lt('created_at', since.toISOString()),
    ]);

    const rows = (usageRes.data ?? []) as {
        status_code: number;
        duration_ms: number | null;
        created_at: string;
    }[];

    // Pre-seed every day in the window so the chart shows gaps as gaps rather
    // than silently compressing quiet days out of existence.
    const buckets = new Map<string, { date: string; count: number; errors: number }>();
    for (let i = 0; i < 30; i++) {
        const d = new Date(since);
        d.setUTCDate(since.getUTCDate() + i);
        const key = d.toISOString().slice(0, 10);
        buckets.set(key, { date: key, count: 0, errors: 0 });
    }

    let failed = 0;
    const latencies: number[] = [];
    for (const r of rows) {
        const key = r.created_at.slice(0, 10);
        const bucket = buckets.get(key);
        if (bucket) {
            bucket.count += 1;
            if (r.status_code >= 400) bucket.errors += 1;
        }
        if (r.status_code >= 400) failed += 1;
        if (typeof r.duration_ms === 'number') latencies.push(r.duration_ms);
    }

    latencies.sort((a, b) => a - b);
    const percentile = (p: number) =>
        latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] : null;

    const prevTotal = prevRes.count ?? 0;
    // Only meaningful with a non-zero base; see the trendPct doc comment.
    const trendPct = prevTotal > 0 ? ((rows.length - prevTotal) / prevTotal) * 100 : null;

    return {
        quotaUsed: Number((counterRes.data as { used?: number } | null)?.used ?? 0),
        daily: [...buckets.values()],
        totalRequests30d: rows.length,
        failedRequests30d: failed,
        totalRequestsPrev30d: prevTotal,
        trendPct,
        medianLatencyMs: percentile(0.5),
        p95LatencyMs: percentile(0.95),
    };
}
