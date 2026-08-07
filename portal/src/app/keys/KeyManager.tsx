'use client';

// src/app/keys/KeyManager.tsx
//
// Create / reveal-once / revoke. The plaintext secret only ever exists in the
// `created` state below, which is dropped as soon as the panel is dismissed —
// there is no way to fetch it again, by design, and the copy says so.

import { useActionState, useState } from 'react';
import { createApiKey, revokeApiKey, type ActionResult, type CreateKeyResult } from '../actions';
import { COLORS, MONO_STACK, formatDateTime } from '../theme';
import { Badge, Card, Mono, SectionTitle, EmptyState } from '../ui';
import { maskedKey } from '@/lib/api-keys';
import type { PortalKey } from '../data';

function RevealPanel({ plaintext, name, onDone }: { plaintext: string; name: string; onDone: () => void }) {
    const [copied, setCopied] = useState(false);

    return (
        <Card style={{ borderColor: 'rgba(27,140,90,0.4)', background: 'rgba(27,140,90,0.06)' }}>
            <SectionTitle hint="This is the only time it will be shown. Store it somewhere safe before closing this panel.">
                {`Key "${name}" created`}
            </SectionTitle>

            <div
                style={{
                    display: 'flex',
                    gap: 10,
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    padding: '14px 16px',
                    borderRadius: 10,
                    background: COLORS.bg,
                    border: `1px solid ${COLORS.border}`,
                }}
            >
                <code
                    style={{
                        fontFamily: MONO_STACK,
                        fontSize: '0.85rem',
                        color: COLORS.greenLight,
                        wordBreak: 'break-all',
                        flex: 1,
                        minWidth: 220,
                    }}
                >
                    {plaintext}
                </code>
                <button
                    type="button"
                    onClick={async () => {
                        try {
                            await navigator.clipboard.writeText(plaintext);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                        } catch {
                            setCopied(false);
                        }
                    }}
                    style={{
                        padding: '9px 16px',
                        borderRadius: 8,
                        border: `1px solid ${COLORS.border}`,
                        background: COLORS.bgCard,
                        color: COLORS.white,
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                    }}
                >
                    {copied ? 'Copied' : 'Copy'}
                </button>
            </div>

            <button
                type="button"
                onClick={onDone}
                style={{
                    marginTop: 16,
                    padding: '10px 18px',
                    borderRadius: 8,
                    border: 'none',
                    background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                    color: '#fff',
                    fontWeight: 600,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                }}
            >
                I&apos;ve saved it
            </button>
        </Card>
    );
}

function RevokeButton({ keyId }: { keyId: string }) {
    const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(
        revokeApiKey,
        null
    );
    const [confirming, setConfirming] = useState(false);

    if (!confirming) {
        return (
            <button
                type="button"
                onClick={() => setConfirming(true)}
                style={{
                    padding: '7px 14px',
                    borderRadius: 8,
                    border: `1px solid ${COLORS.border}`,
                    background: 'transparent',
                    color: COLORS.grey,
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                }}
            >
                Revoke
            </button>
        );
    }

    return (
        <form action={formAction} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="hidden" name="keyId" value={keyId} />
            {state?.error && (
                <span style={{ color: COLORS.red, fontSize: '0.78rem' }}>{state.error}</span>
            )}
            <button
                type="submit"
                disabled={pending}
                style={{
                    padding: '7px 14px',
                    borderRadius: 8,
                    border: '1px solid rgba(212,75,75,0.4)',
                    background: COLORS.redDim,
                    color: COLORS.red,
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: pending ? 'default' : 'pointer',
                    fontFamily: 'inherit',
                }}
            >
                {pending ? 'Revoking…' : 'Confirm revoke'}
            </button>
            <button
                type="button"
                onClick={() => setConfirming(false)}
                style={{
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'transparent',
                    color: COLORS.grey,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                }}
            >
                Cancel
            </button>
        </form>
    );
}

export function KeyManager({ orgId, keys }: { orgId: string; keys: PortalKey[] }) {
    const [state, formAction, pending] = useActionState<CreateKeyResult | null, FormData>(
        createApiKey,
        null
    );
    const [dismissed, setDismissed] = useState(false);

    const showReveal = state?.ok && state.plaintext && !dismissed;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            {showReveal && (
                <RevealPanel
                    plaintext={state.plaintext!}
                    name={state.name ?? 'New key'}
                    onDone={() => setDismissed(true)}
                />
            )}

            <Card>
                <SectionTitle hint="Live keys count against your quota. Test keys behave identically but are easy to tell apart in the usage log.">
                    Create a key
                </SectionTitle>

                <form
                    action={(fd) => {
                        setDismissed(false);
                        formAction(fd);
                    }}
                    style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}
                >
                    <input type="hidden" name="orgId" value={orgId} />

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 7, flex: 1, minWidth: 220 }}>
                        <span style={{ fontSize: '0.8rem', color: COLORS.greyLight, fontWeight: 500 }}>
                            Key name
                        </span>
                        <input
                            name="name"
                            required
                            maxLength={80}
                            placeholder="Production server"
                            style={{
                                padding: '12px 15px',
                                borderRadius: 10,
                                border: `1px solid ${COLORS.border}`,
                                background: COLORS.bgInput,
                                color: COLORS.white,
                                fontSize: '0.92rem',
                                outline: 'none',
                                fontFamily: 'inherit',
                            }}
                        />
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <span style={{ fontSize: '0.8rem', color: COLORS.greyLight, fontWeight: 500 }}>
                            Environment
                        </span>
                        <select
                            name="environment"
                            defaultValue="live"
                            style={{
                                padding: '12px 15px',
                                borderRadius: 10,
                                border: `1px solid ${COLORS.border}`,
                                background: COLORS.bgInput,
                                color: COLORS.white,
                                fontSize: '0.92rem',
                                outline: 'none',
                                fontFamily: 'inherit',
                            }}
                        >
                            <option value="live">Live</option>
                            <option value="test">Test</option>
                        </select>
                    </label>

                    <button
                        type="submit"
                        disabled={pending}
                        style={{
                            padding: '12px 22px',
                            borderRadius: 10,
                            border: 'none',
                            background: pending
                                ? COLORS.greenDim
                                : `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                            color: '#fff',
                            fontWeight: 600,
                            fontSize: '0.92rem',
                            cursor: pending ? 'default' : 'pointer',
                            fontFamily: 'inherit',
                        }}
                    >
                        {pending ? 'Creating…' : 'Create key'}
                    </button>
                </form>

                {state?.error && (
                    <div
                        style={{
                            marginTop: 14,
                            padding: '11px 14px',
                            borderRadius: 10,
                            background: COLORS.redDim,
                            border: '1px solid rgba(212,75,75,0.25)',
                            color: COLORS.red,
                            fontSize: '0.86rem',
                        }}
                    >
                        {state.error}
                    </div>
                )}
            </Card>

            <Card padded={false}>
                <div style={{ padding: '24px 24px 0' }}>
                    <SectionTitle hint="Revoking takes effect immediately — in-flight requests using the key will start failing.">
                        Your keys
                    </SectionTitle>
                </div>

                {keys.length === 0 ? (
                    <EmptyState
                        title="No keys yet"
                        body="Create one above to start calling the API. You'll see the secret exactly once."
                    />
                ) : (
                    <div style={{ padding: '0 24px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {keys.map((k) => (
                            <div
                                key={k.id}
                                style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 14,
                                    padding: '14px 16px',
                                    borderRadius: 10,
                                    background: 'rgba(255,255,255,0.02)',
                                    border: `1px solid ${COLORS.border}`,
                                    flexWrap: 'wrap',
                                    opacity: k.revoked_at ? 0.55 : 1,
                                }}
                            >
                                <div style={{ minWidth: 200 }}>
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 8,
                                            marginBottom: 4,
                                            flexWrap: 'wrap',
                                        }}
                                    >
                                        <span style={{ fontWeight: 600, fontSize: '0.92rem', color: COLORS.white }}>
                                            {k.name}
                                        </span>
                                        <Badge tone={k.environment === 'live' ? 'good' : 'neutral'}>
                                            {k.environment}
                                        </Badge>
                                        {k.revoked_at && <Badge tone="bad">revoked</Badge>}
                                    </div>
                                    <Mono>{maskedKey(k.prefix, k.last_four)}</Mono>
                                </div>

                                <div style={{ fontSize: '0.78rem', color: COLORS.grey, lineHeight: 1.6 }}>
                                    <div>Created {formatDateTime(k.created_at)}</div>
                                    <div>Last used {formatDateTime(k.last_used_at)}</div>
                                </div>

                                {!k.revoked_at && <RevokeButton keyId={k.id} />}
                            </div>
                        ))}
                    </div>
                )}
            </Card>
        </div>
    );
}
