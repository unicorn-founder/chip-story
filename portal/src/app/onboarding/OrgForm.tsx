'use client';

import { useActionState } from 'react';
import { createOrganization, type ActionResult } from '../actions';

export function OrgForm() {
    const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(
        createOrganization,
        null
    );

    return (
        <form action={formAction} className="card stack-sm">
            <div className="field">
                <label className="field__label" htmlFor="org-name">
                    Company or team name
                </label>
                <input
                    id="org-name"
                    name="name"
                    className="input"
                    required
                    maxLength={120}
                    placeholder="Bellagio Poker Room"
                    autoFocus
                />
            </div>

            {state?.error && (
                <div className="alert alert--error" role="alert">
                    {state.error}
                </div>
            )}

            <button type="submit" disabled={pending} className="btn btn--primary btn--block">
                {pending ? 'Creating…' : 'Continue'}
            </button>
        </form>
    );
}
