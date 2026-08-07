// src/app/page.tsx — overview dashboard.

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getApiKeys, getCurrentOrg, getUsageSummary } from './data';
import { Card, QuotaBar, SectionTitle, StatTile, UsageBars, Badge, Mono } from './ui';
import { COLORS, formatCount, formatDateTime } from './theme';
import { maskedKey } from '@/lib/api-keys';

export default async function PortalOverview() {
    const org = await getCurrentOrg();
    if (!org) redirect('/onboarding');

    const [usage, keys] = await Promise.all([getUsageSummary(org.id), getApiKeys(org.id)]);
    const activeKeys = keys.filter((k) => !k.revoked_at);
    const successRate =
        usage.totalRequests30d > 0
            ? ((usage.totalRequests30d - usage.failedRequests30d) / usage.totalRequests30d) * 100
            : null;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
            <div>
                <h1 style={{ fontSize: '1.7rem', fontWeight: 800, letterSpacing: -0.8, color: COLORS.white }}>
                    {org.name}
                </h1>
                <p style={{ color: COLORS.grey, fontSize: '0.9rem', marginTop: 6, fontWeight: 300 }}>
                    Plan <Badge tone="good">{org.plan}</Badge> · {org.rate_limit_per_minute} requests/min ·{' '}
                    {org.monthly_quota.toLocaleString('en-GB')} requests/month
                </p>
            </div>

            {org.suspended_at && (
                <Card style={{ borderColor: 'rgba(212,75,75,0.35)', background: COLORS.redDim }}>
                    <strong style={{ color: COLORS.red }}>This account is suspended.</strong>
                    <p style={{ color: COLORS.greyLight, fontSize: '0.88rem', marginTop: 6 }}>
                        API requests are being rejected. Contact support to restore access.
                    </p>
                </Card>
            )}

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
                    sub={`of ${formatCount(org.monthly_quota)} requests`}
                />
                <StatTile label="Last 30 days" value={formatCount(usage.totalRequests30d)} sub="requests" />
                <StatTile
                    label="Success rate"
                    value={successRate == null ? '—' : `${successRate.toFixed(1)}%`}
                    sub={`${usage.failedRequests30d} failed`}
                    accent={successRate != null && successRate < 95 ? COLORS.gold : COLORS.greenLight}
                />
                <StatTile
                    label="Median latency"
                    value={usage.medianLatencyMs == null ? '—' : `${(usage.medianLatencyMs / 1000).toFixed(1)}s`}
                    sub="per request"
                    accent={COLORS.gold}
                />
            </div>

            <Card>
                <SectionTitle hint="Requests per day. Red segments are 4xx/5xx responses.">
                    Request volume
                </SectionTitle>
                <UsageBars days={usage.daily} />
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginTop: 10,
                        fontSize: '0.75rem',
                        color: COLORS.greyDark,
                    }}
                >
                    <span>{usage.daily[0]?.date}</span>
                    <span>{usage.daily[usage.daily.length - 1]?.date}</span>
                </div>
            </Card>

            <Card>
                <SectionTitle hint="Resets on the first of each month, UTC.">Monthly quota</SectionTitle>
                <QuotaBar used={usage.quotaUsed} limit={org.monthly_quota} />
            </Card>

            <Card>
                <SectionTitle
                    hint={
                        activeKeys.length === 0
                            ? 'You have no active keys yet.'
                            : `${activeKeys.length} active key${activeKeys.length === 1 ? '' : 's'}.`
                    }
                >
                    API keys
                </SectionTitle>

                {activeKeys.length === 0 ? (
                    <Link
                        href="/keys"
                        style={{
                            display: 'inline-block',
                            padding: '11px 20px',
                            borderRadius: 10,
                            background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                            color: '#fff',
                            fontWeight: 600,
                            fontSize: '0.9rem',
                            textDecoration: 'none',
                        }}
                    >
                        Create your first key
                    </Link>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {activeKeys.slice(0, 4).map((k) => (
                            <div
                                key={k.id}
                                style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 12,
                                    padding: '11px 14px',
                                    borderRadius: 10,
                                    background: 'rgba(255,255,255,0.02)',
                                    border: `1px solid ${COLORS.border}`,
                                    flexWrap: 'wrap',
                                }}
                            >
                                <div>
                                    <div style={{ fontWeight: 600, fontSize: '0.9rem', color: COLORS.white }}>
                                        {k.name}
                                    </div>
                                    <Mono>{maskedKey(k.prefix, k.last_four)}</Mono>
                                </div>
                                <div style={{ fontSize: '0.8rem', color: COLORS.grey }}>
                                    Last used {formatDateTime(k.last_used_at)}
                                </div>
                            </div>
                        ))}
                        <Link
                            href="/keys"
                            style={{
                                color: COLORS.greenLight,
                                fontSize: '0.88rem',
                                fontWeight: 600,
                                textDecoration: 'none',
                                marginTop: 4,
                            }}
                        >
                            Manage keys →
                        </Link>
                    </div>
                )}
            </Card>
        </div>
    );
}
