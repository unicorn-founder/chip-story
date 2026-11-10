// src/components/auth/Field.tsx
//
// Web/Field for the auth forms: label, input, then the error (red, announced)
// or the hint. The input itself is passed in so each form keeps its own
// autocomplete and handlers; give it id={id} and aria-describedby={describedBy(id)}.

import type { ReactNode } from 'react';

export const describedBy = (id: string) => `${id}-note`;

export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: ReactNode; hint?: ReactNode; children: ReactNode }) {
    return (
        <div className="field">
            <label className="label" htmlFor={id} style={{ color: 'var(--text)' }}>{label}</label>
            {children}
            {error ? (
                <span className="error" id={describedBy(id)} role="alert">{error}</span>
            ) : hint ? (
                <span className="hint" id={describedBy(id)}>{hint}</span>
            ) : null}
        </div>
    );
}
