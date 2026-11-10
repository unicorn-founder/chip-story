'use client';

// src/components/auth/OAuthButtons.tsx
//
// Continue with Apple (black, first: iPhone users who signed up with Apple on
// the phone have no password, and this is their only way in) and Continue with
// Google, then the "or with email" divider.

import { useState } from 'react';
import { AppleGlyph, GoogleGlyph } from './ProviderIcons';
import { continueWith, type OAuthProvider } from './oauth';
import s from './auth.module.css';

export function OAuthButtons({ next, disabled, onError }: { next: string; disabled?: boolean; onError: (message: string | null) => void }) {
    const [busy, setBusy] = useState<OAuthProvider | null>(null);

    async function go(provider: OAuthProvider) {
        setBusy(provider);
        onError(null);
        const error = await continueWith(provider, next);
        if (error) {
            onError(error);
            setBusy(null);
        }
    }

    return (
        <>
            <button type="button" className={`btn btn-dark btn-block ${s.cta}`} disabled={disabled || !!busy} onClick={() => void go('apple')}>
                {busy === 'apple' ? <span className="spinner" /> : <AppleGlyph />} Continue with Apple
            </button>
            <button type="button" className={`btn btn-secondary btn-block ${s.cta}`} disabled={disabled || !!busy} onClick={() => void go('google')}>
                {busy === 'google' ? <span className="spinner" /> : <GoogleGlyph />} Continue with Google
            </button>
            <div className={s.divider}><span>or with email</span></div>
        </>
    );
}
