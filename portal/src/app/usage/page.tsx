import { redirect } from 'next/navigation';
import { getApiKeys, getCurrentOrg, getRecentUsage, getUsageSummary } from '../data';
import { Card, EmptyState, QuotaBar, SectionTitle, StatTile, UsageBars, Badge } from '../ui';
import { COLORS, MONO_STACK, formatCount, formatDateTime } from '../theme';

export const metadata = { title: 'Usage — Chips Story API' };

function statusTone(status: number): 'good' | 'warn' | 'bad' {
    if (status < 400) return 'good';
    if (status < 500) return 'warn';
    return 'bad';
}

const cellStyle: React.CSSProperties = {
    padding: '11px 14px',
    fontSize: '0.84rem',
    borderBottom: `1px solid ${COLORS.border}`,
    whiteSpace: 'nowrap',
};

const headStyle: React.CSSProperties = {
    ...cellStyle,
    color: COLORS.grey,
    fontWeight: 700,
    fontSize: '0.72rem',
    textTransform: 'uppercase',
    letterSpacing: 1,
    textAlign: 'left',
};

export default async function UsagePage() {
    const org = await getCurrentOrg();
    if (!org) redirect('/onboarding');

    const [usage, rows, keys] = await Promise.all([
        getUsageSummary(org.id),
        getRecentUsage(org.id, 100),
        getApiKeys(org.id),
    ]);

    const keyName = new Map(keys.map((k) => [k.id, k.name]));

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            <div>
                <h1 style={{ fontSize: '1.6rem', fontWeight: 800, letterSpacing: -0.6, color: COLORS.white }}>
                    Usage
                </h1>
                <p style={{ color: COLORS.grey, fontSize: '0.9rem', marginTop: 6, fontWeight: 300 }}>
                    Every request against the public API, with the key that made it.
                </p>
            </div>

            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                    gap: 14,
                }}
            >
                <StatTile
                    label="This month"
                    value={formatCount(usage.quotaUsed)}
                    sub={`of ${formatCount(org.monthly_quota)}`}
                />
                <StatTile label="Last 30 days" value={formatCount(usage.totalRequests30d)} sub="requests" />
                <StatTile
                    label="Failures"
                    value={formatCount(usage.failedRequests30d)}
                    sub="4xx and 5xx"
                    accent={usage.failedRequests30d > 0 ? COLORS.red : COLORS.greenLight}
                />
                <StatTile
                    label="Rate limit"
                    value={String(org.rate_limit_per_minute)}
                    sub="requests/minute"
                    accent={COLORS.gold}
                />
            </div>

            <Card>
                <SectionTitle hint="Requests per day over the last 30 days.">Volume</SectionTitle>
                <UsageBars days={usage.daily} />
            </Card>

            <Card>
                <SectionTitle hint="Resets on the first of each month, UTC.">Quota</SectionTitle>
                <QuotaBar used={usage.quotaUsed} limit={org.monthly_quota} />
            </Card>

            <Card padded={false}>
                <div style={{ padding: '24px 24px 0' }}>
                    <SectionTitle hint="Most recent 100 requests.">Request log</SectionTitle>
                </div>

                {rows.length === 0 ? (
                    <EmptyState
                        title="No requests yet"
                        body="Once you call the API with one of your keys, every request shows up here within seconds."
                    />
                ) : (
                    <div style={{ overflowX: 'auto', padding: '0 8px 8px' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 660 }}>
                            <thead>
                                <tr>
                                    <th style={headStyle}>When</th>
                                    <th style={headStyle}>Endpoint</th>
                                    <th style={headStyle}>Key</th>
                                    <th style={headStyle}>Status</th>
                                    <th style={headStyle}>Latency</th>
                                    <th style={headStyle}>Units</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => (
                                    <tr key={r.id}>
                                        <td style={{ ...cellStyle, color: COLORS.greyLight }}>
                                            {formatDateTime(r.created_at)}
                                        </td>
                                        <td style={{ ...cellStyle, fontFamily: MONO_STACK, color: COLORS.white }}>
                                            {r.method} {r.endpoint}
                                        </td>
                                        <td style={{ ...cellStyle, color: COLORS.greyLight }}>
                                            {r.api_key_id ? keyName.get(r.api_key_id) ?? 'deleted key' : '—'}
                                        </td>
                                        <td style={cellStyle}>
                                            <Badge tone={statusTone(r.status_code)}>
                                                {r.status_code}
                                                {r.error_code ? ` ${r.error_code}` : ''}
                                            </Badge>
                                        </td>
                                        <td style={{ ...cellStyle, fontFamily: MONO_STACK, color: COLORS.greyLight }}>
                                            {r.duration_ms == null ? '—' : `${(r.duration_ms / 1000).toFixed(2)}s`}
                                        </td>
                                        <td style={{ ...cellStyle, fontFamily: MONO_STACK, color: COLORS.greyLight }}>
                                            {r.units}
                                        </td>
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
