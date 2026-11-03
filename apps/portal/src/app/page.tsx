// src/app/page.tsx — overview dashboard.

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getApiKeys, getCurrentOrg, getUsageSummary } from './data';
import { Badge, Card, EmptyState, PageHead, QuotaBar, StatTile, UsageBars } from './ui';
import { formatCount, formatDuration, formatRelative } from './theme';
import { maskedKey } from '@/lib/api-keys';

function Trend({ pct }: { pct: number | null }) {
    if (pct === null) return <>requests</>;
    const rounded = Math.round(pct);
    if (rounded === 0) return <>flat vs prior 30d</>;
    const up = rounded > 0;
    return (
        <>
            <span style={{ color: up ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                {up ? '↗' : '↘'} {Math.abs(rounded)}%
            </span>{' '}
            vs prior 30d
        </>
    );
}

export default async function Overview() {
    const org = await getCurrentOrg();
    if (!org) redirect('/onboarding');

    const [usage, keys] = await Promise.all([getUsageSummary(org.id), getApiKeys(org.id)]);
    const activeKeys = keys.filter((k) => !k.revoked_at);

    const successRate =
        usage.totalRequests30d > 0
            ? ((usage.totalRequests30d - usage.failedRequests30d) / usage.totalRequests30d) * 100
            : null;

    const quotaPct = org.monthly_quota > 0 ? (usage.quotaUsed / org.monthly_quota) * 100 : 0;

    return (
        <div className="stack">
            <PageHead
                title={org.name}
                sub={
                    <>
                        <Badge tone="good" dot>
                            {org.plan}
                        </Badge>{' '}
                        · {org.rate_limit_per_minute} req/min per key ·{' '}
                        {org.monthly_quota.toLocaleString('en-GB')} req/month across the account
                    </>
                }
                actions={
                    <Link href="/keys" className="btn btn--secondary">
                        Manage keys
                    </Link>
                }
            />

            {org.suspended_at && (
                <Card variant="danger" title="This account is suspended">
                    <p className="prose">
                        API requests are being rejected with <code className="code">403</code>. Contact
                        support to restore access.
                    </p>
                </Card>
            )}

            <div className="stat-grid">
                <StatTile
                    label="This month"
                    value={formatCount(usage.quotaUsed)}
                    sub={`of ${formatCount(org.monthly_quota)} requests`}
                    tone={quotaPct >= 90 ? 'danger' : quotaPct >= 70 ? 'warn' : 'accent'}
                />
                <StatTile
                    label="Last 30 days"
                    value={formatCount(usage.totalRequests30d)}
                    sub={<Trend pct={usage.trendPct} />}
                />
                <StatTile
                    label="Success rate"
                    value={successRate == null ? '—' : `${successRate.toFixed(1)}%`}
                    sub={`${usage.failedRequests30d} failed`}
                    tone={successRate != null && successRate < 95 ? 'warn' : 'accent'}
                />
                <StatTile
                    label="Latency p50 / p95"
                    value={
                        usage.medianLatencyMs == null
                            ? '—'
                            : `${formatDuration(usage.medianLatencyMs)} / ${formatDuration(usage.p95LatencyMs)}`
                    }
                    sub="per request"
                />
            </div>

            <Card title="Request volume" hint="Requests per day. Red marks 4xx and 5xx responses.">
                <UsageBars days={usage.daily} />
            </Card>

            <Card title="Monthly quota" hint="Resets on the first of each month, UTC.">
                <QuotaBar used={usage.quotaUsed} limit={org.monthly_quota} />
            </Card>

            <Card
                flush
                title="API keys"
                hint={
                    activeKeys.length === 0
                        ? 'No active keys yet.'
                        : `${activeKeys.length} active key${activeKeys.length === 1 ? '' : 's'}.`
                }
            >
                {activeKeys.length === 0 ? (
                    <EmptyState
                        title="No keys yet"
                        body="Create one to start calling the API. You'll see the secret exactly once."
                        action={
                            <Link href="/keys" className="btn btn--primary">
                                Create your first key
                            </Link>
                        }
                    />
                ) : (
                    <div style={{ padding: '0 22px 22px' }} className="stack-sm">
                        {activeKeys.slice(0, 4).map((k) => (
                            <div key={k.id} className="item">
                                <div className="item__main">
                                    <div className="item__name">
                                        {k.name}
                                        {k.environment === 'test' && <Badge>test</Badge>}
                                    </div>
                                    <span className="key-stub">{maskedKey(k.prefix, k.last_four)}</span>
                                </div>
                                <div className="item__meta">
                                    Last used {formatRelative(k.last_used_at).toLowerCase()}
                                </div>
                            </div>
                        ))}
                        <Link href="/keys" className="link" style={{ fontSize: 'var(--step--1)' }}>
                            Manage keys →
                        </Link>
                    </div>
                )}
            </Card>
        </div>
    );
}
