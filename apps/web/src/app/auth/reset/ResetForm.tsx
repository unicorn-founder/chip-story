'use client';

// src/app/auth/reset/ResetForm.tsx
//
// The reset link arrives as /auth/reset?code=…; the browser Supabase client
// exchanges that code on start-up (PKCE, with the verifier it stored when the
// email was requested — so the link has to be opened in the same browser).
// getSession() waits for that, then either we have a session and can set the
// password, or the link was expired, used, or opened elsewhere.

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/browser';
import { Banner } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/client';
import { FormHead } from '@/components/auth/AuthSplit';
import { Field, describedBy } from '@/components/auth/Field';
import s from '@/components/auth/auth.module.css';

const MIN_PASSWORD = 8;

type State = { kind: 'checking' } | { kind: 'ready'; email: string } | { kind: 'expired' };

export function ResetForm() {
    const router = useRouter();
    const toast = useToast();
    const [state, setState] = useState<State>({ kind: 'checking' });
    const [password, setPassword] = useState('');
    const [fieldError, setFieldError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        let live = true;
        createClient().auth.getSession()
            .then(({ data }) => {
                if (!live) return;
                setState(data.session ? { kind: 'ready', email: data.session.user.email ?? '' } : { kind: 'expired' });
            })
            .catch(() => live && setState({ kind: 'expired' }));
        return () => { live = false; };
    }, []);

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

    if (state.kind === 'expired') {
        return (
            <>
                <FormHead overline="Reset password" title="That link has expired">
                    A reset link works once, for a short while, in the browser you asked from. Ask for a new one on the sign-in page.
                </FormHead>
                <Link className={`btn btn-primary btn-block ${s.cta}`} href="/login">Back to sign in</Link>
            </>
        );
    }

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
