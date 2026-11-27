'use client';

// src/components/auth/OAuthButtons.tsx
//
// Continue with Apple (black, first: iPhone users who signed up with Apple on
// the phone have no password, and this is their only way in) and Continue with
// Google, then the "or with email" divider.
//
// Inside TikTok, Instagram and other in-app browsers (`inApp`, decided on the
// server) Google is left out: Google blocks sign-in from embedded web views
// with "Error 403: disallowed_useragent", so the button could only fail. A
// short note takes its place with the way out to the real browser. Apple
// stays: Supabase's Apple web flow is a plain redirect to appleid.apple.com and
// back, which works inside a web view (as Apple's own web form rather than the
// Face ID sheet), and the PKCE verifier is in that same web view's cookies.
//
// For a guest signing up (`link`), the buttons link the provider to the guest's
// account rather than signing in to another one (oauth.ts linkWith).

import { useState } from 'react';
import { IN_APP_NAME, type InAppInfo } from '@/lib/in-app-browser';
import { AppleGlyph, GoogleGlyph } from './ProviderIcons';
import { InAppNotice } from './InAppNotice';
import { continueWith, linkWith, type OAuthProvider } from './oauth';
import s from './auth.module.css';

export function OAuthButtons({ next, disabled, onError, inApp, link = false }: {
    next: string;
    disabled?: boolean;
    onError: (message: string | null) => void;
    inApp?: InAppInfo;
    /** A guest making their account permanent: link the provider instead of signing in. */
    link?: boolean;
}) {
    const [busy, setBusy] = useState<OAuthProvider | null>(null);

    async function go(provider: OAuthProvider) {
        setBusy(provider);
        onError(null);
        const error = await (link ? linkWith : continueWith)(provider, next);
        if (error) {
            onError(error);
            setBusy(null);
        }
    }

    const app = inApp?.app ?? null;

    return (
        <>
            {app ? (
                <InAppNotice app={app} android={!!inApp?.android}>
                    Google sign-in doesn’t work inside {IN_APP_NAME[app]}. Use Apple or your email below, or open this page in your browser.
                </InAppNotice>
            ) : null}
            <button type="button" className={`btn btn-dark btn-block ${s.cta}`} disabled={disabled || !!busy} onClick={() => void go('apple')}>
                {busy === 'apple' ? <span className="spinner" /> : <AppleGlyph />} Continue with Apple
            </button>
            {app ? null : (
                <button type="button" className={`btn btn-secondary btn-block ${s.cta}`} disabled={disabled || !!busy} onClick={() => void go('google')}>
                    {busy === 'google' ? <span className="spinner" /> : <GoogleGlyph />} Continue with Google
                </button>
            )}
            <div className={s.divider}><span>or with email</span></div>
        </>
    );
}
