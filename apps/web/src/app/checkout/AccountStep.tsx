'use client';

// src/app/checkout/AccountStep.tsx
//
// Checkout's first step for a guest (app/try): the account Pro comes with. The
// Free plan needs none, so this is the only place an account is made. Their
// email and password go onto the guest's own account (updateUser), and Apple or
// Google are linked to it (OAuthButtons `link`), so the user id — and every
// reel and read — stays the same, and the subscription bought next is the
// account's. Done, the page reloads as checkout's plans (page.tsx).
//
// With email confirmation off (the App project today) the account is
// permanent at once; with it on, "Check your email" comes first and the link
// lands back on checkout. An email, Apple ID or Google account that already
// has an account can't take the guest's work along: the step says so and
// points at sign-in.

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

export function AccountStep({ next, initialError, inApp, children }: {
    /** Checkout, to come back to once the account is made (with a partner's ?code= when there is one). */
    next: string;
    initialError: string | null;
    inApp?: InAppInfo;
    /** Above the form: a partner's code that's waiting, say. */
    children?: ReactNode;
}) {
    const router = useRouter();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(initialError);
    const [fields, setFields] = useState<Errors>({});

    const alreadyRegistered = (
        <>That email already has an account. <Link className="link" style={{ fontSize: 12 }} href={withNext('/login', next)}>Sign in to it</Link> — what you made without one won’t come along.</>
    );

    async function create(e: FormEvent) {
        e.preventDefault();
        const address = email.trim();
        if (!looksLikeEmail(address)) return setFields({ email: 'Enter a valid email address.' });
        if (password.length < MIN_PASSWORD) return setFields({ password: `Use at least ${MIN_PASSWORD} characters.` });
        setError(null);
        setFields({});
        setBusy(true);
        try {
            rememberNextPath(next);
            const { data, error } = await createClient().auth.updateUser({ email: address, password }, { emailRedirectTo: callbackUrl() });
            if (error) {
                if (error.code === 'email_exists' || error.code === 'user_already_exists') setFields({ email: alreadyRegistered });
                else if (error.code === 'weak_password') setFields({ password: 'That password is too easy to guess. Try a longer one, with a mix of letters and numbers.' });
                else if (error.code === 'email_address_invalid') setFields({ email: 'We can’t send email to that address. Check it and try again.' });
                else if (error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit') setError('Too many tries just now. Wait a minute, then try again.');
                else setError('Couldn’t create your account. Try again.');
            } else if (data.user && !data.user.is_anonymous) {
                // Stay busy: checkout reloads with the plans.
                track('Sign Up', { method: 'email', guest: true });
                router.replace(next);
                router.refresh();
                return;
            } else {
                // Email confirmation is on: the address becomes the account's once its link is clicked.
                router.push(`/auth/check-email?email=${encodeURIComponent(address)}${devInApp()}`);
                return;
            }
        } catch {
            setError('Accounts aren’t set up on this server yet.');
        }
        setBusy(false);
    }

    return (
        <>
            <FormHead overline="Go Pro · Your account" title="Create your account">
                Pro comes with an account, so your reels are with you on every device and in the iPhone app. Everything you’ve made comes along.
            </FormHead>

            {children}
            {error ? <Banner kind="error" title={error} /> : null}

            <OAuthButtons next={next} disabled={busy} onError={setError} inApp={inApp} link />

            <form className={s.fields} onSubmit={create} noValidate>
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
                    {busy ? <><span className="spinner" /> Creating your account…</> : 'Continue to your plan'}
                </button>
            </form>

            <p className={s.fine}>
                By creating an account you agree to the <a href="https://chipsstory.com/terms" target="_blank" rel="noreferrer">Terms</a> and
                the <a href="https://chipsstory.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
            </p>

            <p className={s.switchLine} style={{ paddingTop: 0 }}>
                Already have Pro? <Link href={withNext('/login', next)}>Sign in</Link>
            </p>
        </>
    );
}
