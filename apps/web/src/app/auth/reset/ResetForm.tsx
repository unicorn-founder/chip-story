'use client';

// src/app/auth/reset/ResetForm.tsx
//
// The reset link arrives as /auth/reset?code=…; the browser Supabase client
// exchanges that code on start-up (PKCE, with the verifier it stored when the
// email was requested — so the link has to be opened in the same browser).
// getSession() waits for that, then either we have a session and can set the
// password, or the link was expired, used, or opened elsewhere.
//
// "Opened elsewhere" is the common one on a phone: ask for the link inside
// TikTok's or Instagram's browser and the Mail app opens it in Safari or
// Chrome, with no verifier. So the expired screen says so and lets them ask
// again right here, in this browser, where the next link will work. Once the
// Reset password email template points at /auth/confirm (see that route), the
// session is set there in any browser and this page just finds it; ?expired=1
// is that route's way of saying the link didn't verify.

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/browser';
import { Banner } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/client';
import { FormHead } from '@/components/auth/AuthSplit';
import { Field, describedBy } from '@/components/auth/Field';
import { looksLikeEmail } from '@/components/auth/oauth';
import s from '@/components/auth/auth.module.css';

const MIN_PASSWORD = 8;

type State = { kind: 'checking' } | { kind: 'ready'; email: string } | { kind: 'expired' };

export function ResetForm({ expired = false }: { expired?: boolean }) {
    const router = useRouter();
    const toast = useToast();
    const [state, setState] = useState<State>(expired ? { kind: 'expired' } : { kind: 'checking' });
    const [password, setPassword] = useState('');
    const [fieldError, setFieldError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (expired) return;
        let live = true;
        createClient().auth.getSession()
            .then(({ data }) => {
                if (!live) return;
                setState(data.session ? { kind: 'ready', email: data.session.user.email ?? '' } : { kind: 'expired' });
            })
            .catch(() => live && setState({ kind: 'expired' }));
        return () => { live = false; };
    }, [expired]);

    async function save(e: FormEvent) {
        e.preventDefault();
        if (password.length < MIN_PASSWORD) return setFieldError(`Use at least ${MIN_PASSWORD} characters.`);
        setFieldError(null);
        setError(null);
        setSaving(true);
        const { error } = await createClient().auth.updateUser({ password });
        if (!error) {
            toast({ kind: 'success', message: 'New password saved' });
            router.replace('/');
            router.refresh();
            return;
        }
        if (error.code === 'same_password') setFieldError('That’s the password you have now. Pick a new one.');
        else if (error.code === 'weak_password') setFieldError('That password is too easy to guess. Try a longer one, with a mix of letters and numbers.');
        else if (error.code === 'session_expired' || error.code === 'session_not_found') setState({ kind: 'expired' });
        else setError('Couldn’t save your new password. Try again.');
        setSaving(false);
    }

    if (state.kind === 'checking') {
        return (
            <>
                <FormHead overline="Reset password" title="Set a new password" />
                <p className="row gap-8 text-2"><span className="spinner" /> Checking your link…</p>
            </>
        );
    }

    if (state.kind === 'expired') return <AskAgain />;

    return (
        <>
            <FormHead overline="Reset password" title="Set a new password">
                {state.email ? <>Pick a new password for {state.email}.</> : 'Pick a new password for your account.'}
            </FormHead>
            {error ? <Banner kind="error" title={error} /> : null}
            <form className={s.fields} onSubmit={save} noValidate>
                <Field id="password" label="New password" error={fieldError} hint={`At least ${MIN_PASSWORD} characters`}>
                    <input
                        id="password"
                        className="input"
                        type="password"
                        autoComplete="new-password"
                        autoFocus
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        aria-invalid={!!fieldError}
                        aria-describedby={describedBy('password')}
                    />
                </Field>
                <button type="submit" className={`btn btn-primary btn-block ${s.cta}`} disabled={saving}>
                    {saving ? <><span className="spinner" /> Saving…</> : 'Save and continue'}
                </button>
            </form>
        </>
    );
}

/**
 * The link didn't work here: too old, used, or opened in a different browser
 * from the one that asked for it. Asking again from this page means the new
 * link's verifier lives in this browser.
 */
function AskAgain() {
    const [email, setEmail] = useState('');
    const [fieldError, setFieldError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState<string | null>(null);

    async function send(e: FormEvent) {
        e.preventDefault();
        const address = email.trim();
        if (!looksLikeEmail(address)) return setFieldError('Enter the email you signed up with.');
        setFieldError(null);
        setError(null);
        setSending(true);
        try {
            const { error } = await createClient().auth.resetPasswordForEmail(address, { redirectTo: `${window.location.origin}/auth/reset` });
            if (!error) setSent(address);
            else if (error.code === 'over_email_send_rate_limit') setError('We just sent one. Wait a minute before asking for another.');
            else setError('Couldn’t send the reset email. Try again.');
        } catch {
            setError('Sign-in isn’t set up on this server yet.');
        }
        setSending(false);
    }

    if (sent) {
        return (
            <>
                <FormHead overline="Reset password" title="Check your email">
                    We sent a new link to {sent}. Open it in this browser to set your password.
                </FormHead>
                <Link className={`btn btn-secondary btn-block ${s.cta}`} href="/login">Back to sign in</Link>
            </>
        );
    }

    return (
        <>
            <FormHead overline="Reset password" title="That link didn’t work here">
                A reset link works once, for a short while, and only in the browser you asked from. If you asked inside TikTok or Instagram, your mail app opened it somewhere else. Ask for a new one here.
            </FormHead>
            {error ? <Banner kind="error" title={error} /> : null}
            <form className={s.fields} onSubmit={send} noValidate>
                <Field id="email" label="Email" error={fieldError}>
                    <input
                        id="email"
                        className="input"
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        aria-invalid={!!fieldError}
                        aria-describedby={fieldError ? describedBy('email') : undefined}
                    />
                </Field>
                <button type="submit" className={`btn btn-primary btn-block ${s.cta}`} disabled={sending}>
                    {sending ? <><span className="spinner" /> Sending…</> : 'Send a new link'}
                </button>
            </form>
            <p className={s.switchLine} style={{ paddingTop: 0 }}>
                Remembered it? <Link href="/login">Sign in</Link>
            </p>
        </>
    );
}
