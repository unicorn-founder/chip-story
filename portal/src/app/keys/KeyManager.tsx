'use client';

// src/app/keys/KeyManager.tsx
//
// Create / reveal-once / revoke. The plaintext secret exists only in the
// `created` action result below, dropped as soon as the panel is dismissed —
// there is no way to fetch it again, by design, and the copy says so.

import { useActionState, useState } from 'react';
import { createApiKey, revokeApiKey, type ActionResult, type CreateKeyResult } from '../actions';
import { formatDateTime, formatRelative } from '../theme';
import { Badge, Card, EmptyState } from '../ui';
import { maskedKey } from '@/lib/api-keys';
import type { PortalKey } from '../data';

function RevealPanel({
    plaintext,
    name,
    onDone,
}: {
    plaintext: string;
    name: string;
    onDone: () => void;
}) {
    const [copied, setCopied] = useState(false);

    return (
        <Card
            variant="accent"
            title={`Key “${name}” created`}
            hint="This is the only time it will be shown. Store it somewhere safe before closing this panel."
        >
            <div className="secret">
                <code className="secret__value">{plaintext}</code>
                <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={async () => {
                        try {
                            await navigator.clipboard.writeText(plaintext);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                        } catch {
                            // Clipboard access can be blocked; the value is
                            // selectable on screen either way.
                            setCopied(false);
                        }
                    }}
                >
                    {copied ? 'Copied' : 'Copy'}
                </button>
            </div>

            <button type="button" className="btn btn--primary btn--sm" onClick={onDone} style={{ marginTop: 14 }}>
                I&apos;ve saved it
            </button>
        </Card>
    );
}

function RevokeButton({ keyId, keyName }: { keyId: string; keyName: string }) {
    const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(revokeApiKey, null);
    const [confirming, setConfirming] = useState(false);

    if (!confirming) {
        return (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setConfirming(true)}>
                Revoke
            </button>
        );
    }

    return (
        <form action={formAction} className="row" style={{ gap: 6 }}>
            <input type="hidden" name="keyId" value={keyId} />
            {state?.error && (
                <span style={{ color: 'var(--danger-text)', fontSize: '0.76rem' }}>{state.error}</span>
            )}
            <button type="submit" disabled={pending} className="btn btn--danger btn--sm">
                {pending ? 'Revoking…' : `Revoke ${keyName}`}
            </button>
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => setConfirming(false)}>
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
        <div className="stack">
            {showReveal && (
                <RevealPanel
                    plaintext={state.plaintext!}
                    name={state.name ?? 'New key'}
                    onDone={() => setDismissed(true)}
                />
            )}

            <Card
                title="Create a key"
                hint="Live and test keys behave identically and share one quota — the label just makes them easy to tell apart in the usage log."
            >
                <form
                    action={(fd) => {
                        setDismissed(false);
                        formAction(fd);
                    }}
                    className="form-row"
                >
                    <input type="hidden" name="orgId" value={orgId} />

                    <div className="field">
                        <label className="field__label" htmlFor="key-name">
                            Key name
                        </label>
                        <input
                            id="key-name"
                            name="name"
                            className="input"
                            required
                            maxLength={80}
                            placeholder="Production server"
                        />
                    </div>

                    <div className="field" style={{ flex: '0 0 140px' }}>
                        <label className="field__label" htmlFor="key-env">
                            Environment
                        </label>
                        <select id="key-env" name="environment" className="select" defaultValue="live">
                            <option value="live">Live</option>
                            <option value="test">Test</option>
                        </select>
                    </div>

                    <button type="submit" disabled={pending} className="btn btn--primary">
                        {pending ? 'Creating…' : 'Create key'}
                    </button>
                </form>

                {state?.error && (
                    <div className="alert alert--error" role="alert" style={{ marginTop: 14 }}>
                        {state.error}
                    </div>
                )}
            </Card>

            <Card
                flush
                title="Your keys"
                hint="Revoking takes effect on the very next request — there is no cache to wait out."
            >
                {keys.length === 0 ? (
                    <EmptyState
                        title="No keys yet"
                        body="Create one above to start calling the API. You'll see the secret exactly once."
                    />
                ) : (
                    <div style={{ padding: '0 22px 22px' }} className="stack-sm">
                        {keys.map((k) => (
                            <div key={k.id} className={k.revoked_at ? 'item item--muted' : 'item'}>
                                <div className="item__main">
                                    <div className="item__name">
                                        {k.name}
                                        <Badge tone={k.environment === 'live' ? 'good' : 'neutral'}>
                                            {k.environment}
                                        </Badge>
                                        {k.revoked_at && <Badge tone="bad">revoked</Badge>}
                                    </div>
                                    <span className="key-stub">{maskedKey(k.prefix, k.last_four)}</span>
                                </div>

                                <div className="item__meta">
                                    <div title={formatDateTime(k.created_at)}>
                                        Created {formatRelative(k.created_at).toLowerCase()}
                                    </div>
                                    <div title={k.last_used_at ? formatDateTime(k.last_used_at) : undefined}>
                                        Last used {formatRelative(k.last_used_at).toLowerCase()}
                                    </div>
                                </div>

                                {!k.revoked_at && <RevokeButton keyId={k.id} keyName={k.name} />}
                            </div>
                        ))}
                    </div>
                )}
            </Card>
        </div>
    );
}
