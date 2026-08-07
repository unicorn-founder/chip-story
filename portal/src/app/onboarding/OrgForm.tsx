'use client';

import { useActionState } from 'react';
import { createOrganization, type ActionResult } from '../actions';
import { COLORS } from '../theme';

export function OrgForm() {
    const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(
        createOrganization,
        null
    );

    return (
        <form
            action={formAction}
            style={{
                background: COLORS.bgCard,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 14,
                padding: 28,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
            }}
        >
            <label style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <span style={{ fontSize: '0.82rem', color: COLORS.greyLight, fontWeight: 500 }}>
                    Company or team name
                </span>
                <input
                    name="name"
                    required
                    maxLength={120}
                    placeholder="Bellagio Poker Room"
                    style={{
                        width: '100%',
                        padding: '13px 16px',
                        borderRadius: 10,
                        border: `1px solid ${COLORS.border}`,
                        background: COLORS.bgInput,
                        color: COLORS.white,
                        fontSize: '0.95rem',
                        outline: 'none',
                        fontFamily: 'inherit',
                    }}
                />
            </label>

            {state?.error && (
                <div
                    style={{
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

            <button
                type="submit"
                disabled={pending}
                style={{
                    padding: '13px 20px',
                    borderRadius: 10,
                    border: 'none',
                    background: pending
                        ? COLORS.greenDim
                        : `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                    color: '#fff',
                    fontWeight: 600,
                    fontSize: '0.95rem',
                    cursor: pending ? 'default' : 'pointer',
                    fontFamily: 'inherit',
                }}
            >
                {pending ? 'Creating…' : 'Continue'}
            </button>
        </form>
    );
}
