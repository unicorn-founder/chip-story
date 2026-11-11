'use client';

// src/app/signup/SignupForm.tsx
//
// The sign-up form. Email confirmation is on for the App project, so a new
// email account gets no session until its link is clicked: we go to "Check your
// email" and the link comes back through /auth/callback, which lands on ?next=
// (remembered in a cookie, lib/next-cookie.ts).
//
// With confirmation on, Supabase doesn't error on an email that's already
// registered — it answers with a user that has no identities, so nobody can
// probe for accounts. That's the case caught as "already registered" below.

import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/browser';
import type { InAppInfo } from '@/lib/in-app-browser';
import { rememberNextPath } from '@/lib/next-cookie';
import { track } from '@/lib/analytics';
import { Banner } from '@/components/ui/primitives';
import { FormHead } from '@/components/auth/AuthSplit';
import { Field, describedBy } from '@/components/auth/Field';
import { OAuthButtons } from '@/components/auth/OAuthButtons';
import { callbackUrl, looksLikeEmail, withNext } from '@/components/auth/oauth';
import s from '@/components/auth/auth.module.css';

const MIN_PASSWORD = 8;

/** The development-only ?inapp= switch (lib/in-app-browser.ts), passed on to the next page. Real visitors carry their User-Agent instead. */
function devInApp(): string {
    const v = new URLSearchParams(window.location.search).get('inapp');
    return v ? `&inapp=${encodeURIComponent(v)}` : '';
}

type Errors = { email?: ReactNode; password?: string };

export function SignupForm({ next, initialError, inApp }: { next: string; initialError: string | null; inApp?: InAppInfo }) {
    const router = useRouter();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(initialError);
    const [fields, setFields] = useState<Errors>({});

    const alreadyRegistered = (
        <>That email already has an account. <Link className="link" style={{ fontSize: 12 }} href={withNext('/login', next)}>Sign in instead</Link></>
    );

    async function signUp(e: FormEvent) {
        e.preventDefault();
        const address = email.trim();
        if (!looksLikeEmail(address)) return setFields({ email: 'Enter a valid email address.' });
        if (password.length < MIN_PASSWORD) return setFields({ password: `Use at least ${MIN_PASSWORD} characters.` });
        setError(null);
        setFields({});
        setBusy(true);
        try {
            rememberNextPath(next);
            const { data, error } = await createClient().auth.signUp({ email: address, password, options: { emailRedirectTo: callbackUrl() } });
            if (error) {
                if (error.code === 'user_already_exists' || error.code === 'email_exists') setFields({ email: alreadyRegistered });
                else if (error.code === 'weak_password') setFields({ password: 'That password is too easy to guess. Try a longer one, with a mix of letters and numbers.' });
                else if (error.code === 'email_address_invalid') setFields({ email: 'We can’t send email to that address. Check it and try again.' });
                else if (error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit') setError('Too many sign-ups just now. Wait a minute, then try again.');
                else setError('Couldn’t create your account. Try again.');
            } else if (data.user && data.user.identities?.length === 0) {
                setFields({ email: alreadyRegistered });
            } else if (!data.session) {
                // Stay busy: the page is about to change.
                // Carries the in-app browser along, so "check your email" can say the link opens elsewhere.
                router.push(`/auth/check-email?email=${encodeURIComponent(address)}${devInApp()}`);
                return;
            } else {
                // Signed in already (confirmation off): /auth/callback never sees this one.
                track('Sign Up', { method: 'email' });
                router.replace(next);
                router.refresh();
                return;
            }
        } catch {
            setError('Sign-up isn’t set up on this server yet.');
        }
        setBusy(false);
    }

    return (
        <>
            <FormHead overline="Create your account" title="Start making reels">Your first reel is on us.</FormHead>

            {error ? <Banner kind="error" title={error} /> : null}

            <OAuthButtons next={next} disabled={busy} onError={setError} inApp={inApp} />

            <form className={s.fields} onSubmit={signUp} noValidate>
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
                <Field id="password" label="Password" error={fields.password} hint={`At least ${MIN_PASSWORD} characters`}>
                    <input
                        id="password"
                        className="input"
                        type="password"
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        aria-invalid={!!fields.password}
                        aria-describedby={describedBy('password')}
                    />
                </Field>
                <button type="submit" className={`btn btn-primary btn-block ${s.cta}`} disabled={busy}>
                    {busy ? <><span className="spinner" /> Creating your account…</> : 'Create account'}
                </button>
            </form>

            <p className={s.fine}>
                By creating an account you agree to the <a href="https://chipsstory.com/terms" target="_blank" rel="noreferrer">Terms</a> and
                the <a href="https://chipsstory.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
            </p>

            <p className={s.switchLine} style={{ paddingTop: 0 }}>
                Already have an account? <Link href={withNext('/login', next)}>Sign in</Link>
            </p>
        </>
    );
}
