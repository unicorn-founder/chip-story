import { redirect } from 'next/navigation';
import { getApiKeys, getCurrentOrg, getRecentUsage, getUsageSummary } from '../data';
import { Badge, Card, EmptyState, PageHead, QuotaBar, StatTile, UsageBars } from '../ui';
import { formatCount, formatDateTime, formatDuration, formatRelative } from '../theme';

export const metadata = { title: 'Usage' };

function statusTone(status: number): 'good' | 'warn' | 'bad' {
    if (status < 400) return 'good';
    if (status < 500) return 'warn';
    return 'bad';
}

export default async function UsagePage() {
    const org = await getCurrentOrg();
    if (!org) redirect('/onboarding');

    const [usage, rows, keys] = await Promise.all([
        getUsageSummary(org.id),
        getRecentUsage(org.id, 100),
        getApiKeys(org.id),
    ]);

    const keyName = new Map(keys.map((k) => [k.id, k.name]));
    const quotaPct = org.monthly_quota > 0 ? (usage.quotaUsed / org.monthly_quota) * 100 : 0;

    return (
        <div className="stack">
            <PageHead
                title="Usage"
                sub="Every request against the public API, with the key that made it."
            />

            <div className="stat-grid">
                <StatTile
                    label="This month"
                    value={formatCount(usage.quotaUsed)}
                    sub={`of ${formatCount(org.monthly_quota)}`}
                    tone={quotaPct >= 90 ? 'danger' : quotaPct >= 70 ? 'warn' : 'accent'}
                />
                <StatTile label="Last 30 days" value={formatCount(usage.totalRequests30d)} sub="requests" />
                <StatTile
                    label="Failures"
                    value={formatCount(usage.failedRequests30d)}
                    sub="4xx and 5xx"
                    tone={usage.failedRequests30d > 0 ? 'danger' : 'accent'}
                />
                <StatTile
                    label="Rate limit"
                    value={String(org.rate_limit_per_minute)}
                    sub="requests/min, per key"
                />
            </div>

            <Card title="Volume" hint="Requests per day over the last 30 days.">
                <UsageBars days={usage.daily} />
            </Card>

            <Card title="Quota" hint="Resets on the first of each month, UTC.">
                <QuotaBar used={usage.quotaUsed} limit={org.monthly_quota} />
            </Card>

            <Card flush title="Request log" hint="Most recent 100 requests.">
                {rows.length === 0 ? (
                    <EmptyState
                        title="No requests yet"
                        body="Once you call the API with one of your keys, every request shows up here within seconds."
                    />
                ) : (
                    <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>When</th>
                                    <th>Endpoint</th>
                                    <th>Key</th>
                                    <th>Status</th>
                                    <th style={{ textAlign: 'right' }}>Latency</th>
                                    <th style={{ textAlign: 'right' }}>Units</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => (
                                    <tr key={r.id}>
                                        <td title={formatDateTime(r.created_at)}>
                                            {formatRelative(r.created_at)}
                                        </td>
                                        <td className="mono td-strong">
                                            {r.method} {r.endpoint}
                                        </td>
                                        <td>
                                            {r.api_key_id ? keyName.get(r.api_key_id) ?? 'deleted key' : '—'}
                                        </td>
                                        <td>
                                            <Badge tone={statusTone(r.status_code)}>
                                                {r.status_code}
                                                {r.error_code ? ` ${r.error_code}` : ''}
                                            </Badge>
                                        </td>
                                        <td className="num">{formatDuration(r.duration_ms)}</td>
                                        <td className="num">{r.units}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </div>
    );
}
