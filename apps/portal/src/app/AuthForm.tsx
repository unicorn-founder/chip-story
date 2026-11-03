'use client';

// src/app/AuthForm.tsx
//
// Shared email/password + Google form for sign-in and sign-up. Runs entirely in
// the browser against Supabase Auth: the session lands in cookies, and
// src/proxy.ts picks it up from there on the next request.

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createPortalBrowserClient } from '@/lib/supabase-portal-browser';
import { safeNextPath } from '@/lib/safe-redirect';
import { rememberNextPath } from '@/lib/next-cookie';

/** Google's four-colour mark, inlined so the sign-in page makes no third-party
 *  request and the button never renders without its icon. */
function GoogleMark() {
    return (
        <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
            <path
                fill="#4285F4"
                d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"
            />
            <path
                fill="#34A853"
                d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"
            />
            <path
                fill="#FBBC05"
                d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z"
            />
            <path
                fill="#EA4335"
                d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"
            />
        </svg>
    );
}

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
    const router = useRouter();
    const params = useSearchParams();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const isSignup = mode === 'signup';

    async function onSubmit(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);

        if (isSignup && password.length < 8) {
            setError('Use at least 8 characters.');
            return;
        }

        setBusy(true);
        try {
            const supabase = createPortalBrowserClient();

            if (isSignup) {
                const { data, error: err } = await supabase.auth.signUp({
                    email,
                    password,
                    options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
                });
                if (err) {
                    setError(err.message);
                    return;
                }
                // With email confirmation on there is no session yet — the user
                // has to click the link first. With it off Supabase returns a
                // session and we can go straight in.
                if (!data.session) {
                    setNotice('Check your inbox to confirm your email, then sign in.');
                    return;
                }
            } else {
                const { error: err } = await supabase.auth.signInWithPassword({ email, password });
                if (err) {
                    setError(err.message);
                    return;
                }
            }

            router.push(safeNextPath(params.get('next')));
            router.refresh();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Something went wrong.');
        } finally {
            setBusy(false);
        }
    }

    async function onGoogle() {
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const supabase = createPortalBrowserClient();
            // Supabase bounces to Google, Google returns to Supabase's own
            // /auth/v1/callback, and Supabase then redirects here with a `code`
            // for our route handler to exchange.
            //
            // redirectTo is a BARE url — no query string. Supabase only honours
            // targets matching its Redirect URLs allow-list and silently falls
            // back to the project's Site URL otherwise, and an allow-list entry
            // for the plain callback path does not dependably cover one with a
            // query appended. The destination travels in a cookie instead.
            rememberNextPath(safeNextPath(params.get('next')));
            const { error: err } = await supabase.auth.signInWithOAuth({
                provider: 'google',
                options: {
                    redirectTo: `${window.location.origin}/auth/callback`,
                },
            });
            if (err) {
                setError(err.message);
                setBusy(false);
            }
            // On success the browser is already navigating away; leave `busy`
            // set so the buttons stay disabled through the handoff.
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not start Google sign-in.');
            setBusy(false);
        }
    }

    return (
        <div className="auth">
            <div className="auth__head">
                <span className="mark mark--lg" aria-hidden="true">
                    CS
                </span>
                <h1 className="auth__title">
                    {isSignup ? 'Create your API account' : 'Sign in'}
                </h1>
                <p className="auth__sub">
                    {isSignup
                        ? 'Get a key and start counting chips from your own app.'
                        : 'Manage your keys and review usage.'}
                </p>
            </div>

            <button
                type="button"
                onClick={onGoogle}
                disabled={busy}
                className="btn btn--secondary btn--block"
            >
                <GoogleMark />
                Continue with Google
            </button>

            <div className="divider">or</div>

            <form onSubmit={onSubmit} className="card stack-sm">
                <div className="field">
                    <label className="field__label" htmlFor="email">
                        Work email
                    </label>
                    <input
                        id="email"
                        className="input"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                    />
                </div>

                <div className="field">
                    <label className="field__label" htmlFor="password">
                        Password
                    </label>
                    <input
                        id="password"
                        className="input"
                        type="password"
                        required
                        autoComplete={isSignup ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                    />
                    {isSignup && <span className="field__hint">At least 8 characters.</span>}
                </div>

                {error && (
                    <div className="alert alert--error" role="alert">
                        {error}
                    </div>
                )}
                {notice && (
                    <div className="alert alert--success" role="status">
                        {notice}
                    </div>
                )}

                <button type="submit" disabled={busy} className="btn btn--primary btn--block">
                    {busy ? 'Working…' : isSignup ? 'Create account' : 'Sign in'}
                </button>
            </form>

            <p className="auth__foot">
                {isSignup ? 'Already have an account? ' : 'No account yet? '}
                <Link href={isSignup ? '/login' : '/signup'} className="link">
                    {isSignup ? 'Sign in' : 'Create one'}
                </Link>
            </p>
        </div>
    );
}
