'use client';

// src/components/shell/SessionWatcher.tsx
//
// "You were signed out" (Figma 251:3154). Mounted by the Studio layout, it
// listens to the browser Supabase client: when the session ends while someone
// is working — signed out in another tab, refresh token revoked or expired — it
// puts up a dialog that can't be dismissed, with a way straight back in that
// returns to the page they were on (?next= and the next-path cookie).

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import { Dialog } from '@/components/ui/client';
import { AppleGlyph, GoogleGlyph } from '@/components/auth/ProviderIcons';
import { continueWith } from '@/components/auth/oauth';
import { useInAppBrowser } from '@/lib/use-in-app-browser';

const here = () => window.location.pathname + window.location.search;

export function SessionWatcher({ email, provider }: { email: string; provider: 'apple' | 'google' | 'email' }) {
    const [signedOut, setSignedOut] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Google refuses sign-in inside TikTok's or Instagram's web view: there the
    // only way back is the sign-in page, which offers the way out to the browser.
    const inApp = useInAppBrowser();

    useEffect(() => {
        let unsubscribe = () => {};
        try {
            const { data } = createClient().auth.onAuthStateChange((event) => {
                if (event === 'SIGNED_OUT') setSignedOut(true);
            });
            unsubscribe = () => data.subscription.unsubscribe();
        } catch {
            // No Supabase config (demo mode): nothing to watch.
        }
        return unsubscribe;
    }, []);

    async function oauth(p: 'apple' | 'google') {
        setBusy(true);
        setError(null);
        const message = await continueWith(p, here());
        if (message) {
            setError(message);
            setBusy(false);
        }
    }

    const elsewhere = () => window.location.assign(`/login?next=${encodeURIComponent(here())}`);

    return (
        <Dialog open={signedOut} onClose={() => {}} width={440} label="You were signed out">
            <div className="stack gap-16" style={{ padding: 24 }}>
                <div className="stack gap-8">
                    <h2 className="h-2">You were signed out</h2>
                    <p style={{ fontSize: 14, lineHeight: '20px', color: 'var(--text-2)' }}>
                        Your session ended on this browser. Sign in again to keep going — nothing was lost, and the page you were on opens where you left it.
                    </p>
                </div>
                {error ? <p className="error" role="alert" style={{ fontSize: 13, color: 'var(--negative)' }}>{error}</p> : null}
                <div className="stack gap-10">
                    {provider === 'email' || (provider === 'google' && inApp) ? (
                        <button type="button" className="btn btn-primary btn-block btn-l" onClick={elsewhere}>Sign in</button>
                    ) : (
                        <>
                            <button
                                type="button"
                                className={`btn btn-block btn-l ${provider === 'apple' ? 'btn-dark' : 'btn-secondary'}`}
                                disabled={busy}
                                onClick={() => void oauth(provider)}
                            >
                                {busy ? <span className="spinner" /> : provider === 'apple' ? <AppleGlyph /> : <GoogleGlyph />}
                                Continue with {provider === 'apple' ? 'Apple' : 'Google'}
                            </button>
                            <button type="button" className="btn btn-secondary btn-block btn-l" onClick={elsewhere} disabled={busy}>Sign in another way</button>
                        </>
                    )}
                </div>
                {email ? <p className="body-s" style={{ fontSize: 12 }}>Signed in last as {email}</p> : null}
            </div>
        </Dialog>
    );
}
