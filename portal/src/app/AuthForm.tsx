'use client';

// src/app/AuthForm.tsx
//
// Shared email/password form for sign-in and sign-up. Runs entirely in the
// browser against Supabase Auth: the session lands in cookies, and src/proxy.ts
// picks it up from there on the next request.

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createPortalBrowserClient } from '@/lib/supabase-portal-browser';
import { safeNextPath } from '@/lib/safe-redirect';
import { COLORS } from './theme';

/** Google's four-colour mark. Inlined rather than fetched so the button renders
 *  with no network dependency and no third-party request from the sign-in page. */
function GoogleMark() {
    return (
        <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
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

const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '13px 16px',
    borderRadius: 10,
    border: `1px solid ${COLORS.border}`,
    background: COLORS.bgInput,
    color: COLORS.white,
    fontSize: '0.95rem',
    outline: 'none',
    fontFamily: 'inherit',
};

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
                // With email confirmation on, there is no session yet — the user
                // has to click the link first. With it off, Supabase returns a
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
            // Supabase bounces to Google, Google bounces back to Supabase's own
            // /auth/v1/callback, and Supabase then redirects here with a `code`
            // for our route handler to exchange. `next` rides along so the user
            // lands where they were originally headed.
            const next = safeNextPath(params.get('next'));
            const { error: err } = await supabase.auth.signInWithOAuth({
                provider: 'google',
                options: {
                    redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
                },
            });
            if (err) {
                setError(err.message);
                setBusy(false);
            }
            // On success the browser is already navigating to Google; leave
            // `busy` set so the buttons stay disabled through the handoff.
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not start Google sign-in.');
            setBusy(false);
        }
    }

    return (
        <div style={{ maxWidth: 400, margin: '80px auto 0' }}>
            <div style={{ textAlign: 'center', marginBottom: 32 }}>
                <div
                    style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 14,
                        fontWeight: 800,
                        color: '#fff',
                        marginBottom: 16,
                        boxShadow: `0 0 30px ${COLORS.greenGlow}`,
                    }}
                >
                    CS
                </div>
                <h1 style={{ fontSize: '1.6rem', fontWeight: 800, letterSpacing: -0.6, color: COLORS.white }}>
                    {isSignup ? 'Create your API account' : 'Sign in to the API portal'}
                </h1>
                <p style={{ color: COLORS.grey, fontSize: '0.92rem', marginTop: 8, fontWeight: 300 }}>
                    {isSignup
                        ? 'Get an API key and start counting chips from your own app.'
                        : 'Manage your keys and review usage.'}
                </p>
            </div>

            <button
                type="button"
                onClick={onGoogle}
                disabled={busy}
                style={{
                    width: '100%',
                    padding: '13px 20px',
                    borderRadius: 10,
                    border: `1px solid ${COLORS.border}`,
                    background: COLORS.bgCard,
                    color: COLORS.white,
                    fontWeight: 600,
                    fontSize: '0.95rem',
                    cursor: busy ? 'default' : 'pointer',
                    fontFamily: 'inherit',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    marginBottom: 18,
                }}
            >
                <GoogleMark />
                Continue with Google
            </button>

            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    marginBottom: 18,
                    color: COLORS.greyDark,
                    fontSize: '0.78rem',
                }}
            >
                <span style={{ flex: 1, height: 1, background: COLORS.border }} />
                or
                <span style={{ flex: 1, height: 1, background: COLORS.border }} />
            </div>

            <form
                onSubmit={onSubmit}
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
                        Work email
                    </span>
                    <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        style={inputStyle}
                    />
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <span style={{ fontSize: '0.82rem', color: COLORS.greyLight, fontWeight: 500 }}>
                        Password
                    </span>
                    <input
                        type="password"
                        required
                        autoComplete={isSignup ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        style={inputStyle}
                    />
                    {isSignup && (
                        <span style={{ fontSize: '0.76rem', color: COLORS.greyDark }}>
                            At least 8 characters.
                        </span>
                    )}
                </label>

                {error && (
                    <div
                        style={{
                            padding: '11px 14px',
                            borderRadius: 10,
                            background: COLORS.redDim,
                            border: `1px solid rgba(212,75,75,0.25)`,
                            color: COLORS.red,
                            fontSize: '0.86rem',
                        }}
                    >
                        {error}
                    </div>
                )}

                {notice && (
                    <div
                        style={{
                            padding: '11px 14px',
                            borderRadius: 10,
                            background: COLORS.greenGlow,
                            border: `1px solid rgba(27,140,90,0.25)`,
                            color: COLORS.greenLight,
                            fontSize: '0.86rem',
                        }}
                    >
                        {notice}
                    </div>
                )}

                <button
                    type="submit"
                    disabled={busy}
                    style={{
                        padding: '13px 20px',
                        borderRadius: 10,
                        border: 'none',
                        background: busy
                            ? COLORS.greenDim
                            : `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                        color: '#fff',
                        fontWeight: 600,
                        fontSize: '0.95rem',
                        cursor: busy ? 'default' : 'pointer',
                        fontFamily: 'inherit',
                        marginTop: 4,
                    }}
                >
                    {busy ? 'Working…' : isSignup ? 'Create account' : 'Sign in'}
                </button>
            </form>

            <p style={{ textAlign: 'center', marginTop: 20, fontSize: '0.88rem', color: COLORS.grey }}>
                {isSignup ? 'Already have an account? ' : 'No account yet? '}
                <Link
                    href={isSignup ? '/login' : '/signup'}
                    style={{ color: COLORS.greenLight, textDecoration: 'none', fontWeight: 600 }}
                >
                    {isSignup ? 'Sign in' : 'Create one'}
                </Link>
            </p>
        </div>
    );
}
