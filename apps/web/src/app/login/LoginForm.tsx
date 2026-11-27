'use client';

// src/app/login/LoginForm.tsx
//
// The sign-in form. It runs in the browser: the OAuth hand-off has to, and
// email sign-in sets the session cookies through the same client. Errors land
// where they belong — a wrong password on the password field, an unconfirmed
// email on the email field — and anything else in a banner on top.
//
// "Forgot password?" sends Supabase's reset email; its link comes back to
// /auth/reset, which sets the new password.
//
// `otherBrowser`: an email link (most often the sign-up confirmation) was opened
// in a different browser from the one that asked for it, typically signing up
// inside TikTok and tapping the link in the Mail app. The email is confirmed by
// then; there is just no session in this browser yet, so we say exactly that.

import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/browser';
import type { InAppInfo } from '@/lib/in-app-browser';
import { Banner } from '@/components/ui/primitives';
import { FormHead } from '@/components/auth/AuthSplit';
import { Field, describedBy } from '@/components/auth/Field';
import { OAuthButtons } from '@/components/auth/OAuthButtons';
import { looksLikeEmail, withNext } from '@/components/auth/oauth';
import s from '@/components/auth/auth.module.css';

type Errors = { email?: ReactNode; password?: string };

export function LoginForm({ next, initialError, otherBrowser = false, inApp, guest = false }: {
    next: string;
    initialError: string | null;
    otherBrowser?: boolean;
    inApp?: InAppInfo;
    /** Trying the studio as a guest: signing in leaves the guest's work behind. */
    guest?: boolean;
}) {
    const router = useRouter();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState<'signin' | 'reset' | null>(null);
    const [error, setError] = useState<string | null>(initialError);
    const [fields, setFields] = useState<Errors>({});
    const [notice, setNotice] = useState<string | null>(null);
    const [confirmed, setConfirmed] = useState(otherBrowser);

    function clear() {
        setError(null);
        setNotice(null);
        setConfirmed(false);
        setFields({});
    }

    async function signIn(e: FormEvent) {
        e.preventDefault();
        const address = email.trim();
        if (!looksLikeEmail(address)) return setFields({ email: 'Enter the email you signed up with.' });
        if (!password) return setFields({ password: 'Enter your password.' });
        clear();
        setBusy('signin');
        try {
            const { error } = await createClient().auth.signInWithPassword({ email: address, password });
            if (!error) {
                // Stay busy: the page is about to change.
                router.replace(next);
                router.refresh();
                return;
            }
            if (error.code === 'invalid_credentials') setFields({ password: 'That password doesn’t match this email.' });
            else if (error.code === 'email_not_confirmed') {
                setFields({
                    email: <>Confirm your email first. <Link className="link" style={{ fontSize: 12 }} href={`/auth/check-email?email=${encodeURIComponent(address)}`}>Send the link again</Link></>,
                });
            } else if (error.code === 'over_request_rate_limit') setError('Too many tries. Wait a minute, then try again.');
            else setError('Couldn’t sign in. Try again.');
        } catch {
            setError('Sign-in isn’t set up on this server yet.');
        }
        setBusy(null);
    }

    async function forgot() {
        const address = email.trim();
        if (!looksLikeEmail(address)) return setFields({ email: 'Enter your email first, and we’ll send a reset link.' });
        clear();
        setBusy('reset');
        try {
            const { error } = await createClient().auth.resetPasswordForEmail(address, { redirectTo: `${window.location.origin}/auth/reset` });
            if (!error) setNotice(address);
            else if (error.code === 'over_email_send_rate_limit') setError('We just sent one. Wait a minute before asking for another.');
            else setError('Couldn’t send the reset email. Try again.');
        } catch {
            setError('Sign-in isn’t set up on this server yet.');
        }
        setBusy(null);
    }

    return (
        <>
            <FormHead overline="Welcome back" title="Sign in">With your PokerCreator.ai account.</FormHead>

            {guest ? (
                <Banner kind="info" title="Signing in leaves your guest session">
                    What you made as a guest stays behind. To keep it, <Link className="link" href={withNext('/signup', next)}>create a free account</Link> instead.
                </Banner>
            ) : null}
            {error ? <Banner kind="error" title={error} /> : null}
            {notice ? <Banner kind="success" title="Check your email" icon="mail">We sent a link to {notice} to set a new password.</Banner> : null}
            {confirmed ? (
                <Banner kind="success" title="Your email is confirmed">
                    The link opened in a different browser from the one you signed up in, so sign in here once to continue.
                </Banner>
            ) : null}

            <OAuthButtons next={next} disabled={!!busy} onError={setError} inApp={inApp} />

            <form className={s.fields} onSubmit={signIn} noValidate>
                <Field id="email" label="Email" error={fields.email}>
                    <input
                        id="email"
                        className="input"
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        aria-invalid={!!fields.email}
                        aria-describedby={fields.email ? describedBy('email') : undefined}
                    />
                </Field>
                <Field id="password" label="Password" error={fields.password}>
                    <input
                        id="password"
                        className="input"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        aria-invalid={!!fields.password}
                        aria-describedby={fields.password ? describedBy('password') : undefined}
                    />
                </Field>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className={`link ${s.tapLink}`} onClick={() => void forgot()} disabled={!!busy}>
                        {busy === 'reset' ? 'Sending…' : 'Forgot password?'}
                    </button>
                </div>
                <button type="submit" className={`btn btn-primary btn-block ${s.cta}`} disabled={!!busy}>
                    {busy === 'signin' ? <><span className="spinner" /> Signing in…</> : 'Sign in'}
                </button>
            </form>

            <Banner kind="info" title="Made your account on the phone with Apple?">
                Use Continue with Apple — there’s no password for that account.
            </Banner>

            <p className={s.switchLine}>
                New to PokerCreator.ai? <Link href={withNext('/signup', next)}>Create an account</Link>
                {guest ? null : <> or <Link href="/try">try it first</Link></>}
            </p>
        </>
    );
}
