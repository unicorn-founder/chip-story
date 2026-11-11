'use client';

// src/components/settings/AccountSection.tsx
//
// Settings → Account: the name and email on the Supabase user, every way to
// sign in to it, and signing out of this browser. Apple and Google are linked to this account (linkIdentity,
// back through /auth/callback), so the web and the phone open the same one; a
// password is set on the user for signing in with the email. All through the
// browser client, as sign-in itself is (app/login/LoginForm.tsx). Supabase's
// own error is shown as it comes — "Manual linking is disabled" means the
// project hasn't turned identity linking on.

import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/browser';
import { rememberNextPath } from '@/lib/next-cookie';
import { signOut } from '@/app/auth/actions';
import { Dialog, useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { AppleGlyph, GoogleGlyph } from '@/components/auth/ProviderIcons';
import { IN_APP_NAME } from '@/lib/in-app-browser';
import { useInAppBrowser } from '@/lib/use-in-app-browser';
import s from './Settings.module.css';

type Provider = 'apple' | 'google' | 'email';

export function AccountSection({ name, email, providers, provider }: { name: string; email: string; providers: Provider[]; provider: Provider }) {
    const router = useRouter();
    const toast = useToast();
    const [editing, setEditing] = useState<'name' | 'email' | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [emailSent, setEmailSent] = useState<string | null>(null);
    const [passwordOpen, setPasswordOpen] = useState(false);
    // Google refuses sign-in (and linking) inside an in-app browser's web view.
    const inApp = useInAppBrowser();

    const fail = (key: string, message: string) => setErrors((e) => ({ ...e, [key]: message }));
    const clear = (key: string) => setErrors((e) => { const next = { ...e }; delete next[key]; return next; });

    async function saveName(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const next = String(new FormData(e.currentTarget).get('name') ?? '').trim();
        if (!next) return fail('name', 'Enter a name.');
        setBusy('name');
        const { error } = await createClient().auth.updateUser({ data: { name: next } });
        setBusy(null);
        if (error) return fail('name', error.message);
        clear('name');
        setEditing(null);
        toast({ kind: 'success', message: 'Name saved' });
        router.refresh();
    }

    async function saveEmail(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const next = String(new FormData(e.currentTarget).get('email') ?? '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) return fail('email', 'Enter an email address.');
        if (next.toLowerCase() === email.toLowerCase()) return setEditing(null);
        setBusy('email');
        const { error } = await createClient().auth.updateUser({ email: next }, { emailRedirectTo: `${window.location.origin}/auth/callback` });
        setBusy(null);
        if (error) return fail('email', error.message);
        clear('email');
        setEditing(null);
        setEmailSent(next);
    }

    async function link(p: 'apple' | 'google') {
        setBusy(p);
        clear(p);
        rememberNextPath('/settings');
        const { error } = await createClient().auth.linkIdentity({ provider: p, options: { redirectTo: `${window.location.origin}/auth/callback` } });
        // On success the browser is already on its way to the provider.
        if (error) {
            fail(p, error.message);
            setBusy(null);
        }
    }

    const signIn = (p: 'apple' | 'google', label: string, icon: ReactNode) => {
        const has = providers.includes(p);
        const blocked = p === 'google' && !has && inApp;
        return (
            <div className={s.row}>
                <span className={s.rowIcon}>{icon}</span>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>{label}</span>
                    <span className={s.rowSub}>{has ? `Connected${provider === p ? ' · how you signed in this time' : ''}` : blocked ? `Not connected · Google doesn’t work inside ${IN_APP_NAME[inApp]}; open this page in your browser to connect it` : 'Not connected'}</span>
                    {errors[p] ? <span className={s.rowError} role="alert">{errors[p]}</span> : null}
                </div>
                {has
                    ? <span className={s.inUse}><Icon name="check" size={14} /> In use</span>
                    : blocked ? null
                    : <button type="button" className="btn btn-secondary btn-s" onClick={() => void link(p)} disabled={busy === p}>{busy === p ? <span className="spinner" /> : null} Connect {p === 'apple' ? 'Apple' : 'Google'}</button>}
            </div>
        );
    };

    const hasPassword = providers.includes('email');
    return (
        <section id="account" className={`card ${s.section}`} aria-labelledby="account-title">
            <header className={s.head}>
                <div className="grow">
                    <h2 id="account-title">Account</h2>
                    <p className="body-s">Link every way you sign in, so the web and your phone always open the same account.</p>
                </div>
            </header>

            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Name</span>
                    {editing === 'name' ? (
                        <form className={s.inline} onSubmit={(e) => void saveName(e)}>
                            <input className="input" name="name" defaultValue={name} maxLength={60} autoFocus aria-label="Name" />
                            <button type="submit" className="btn btn-primary btn-s" disabled={busy === 'name'}>{busy === 'name' ? <span className="spinner" /> : null} Save</button>
                            <button type="button" className="btn btn-ghost btn-s" onClick={() => { setEditing(null); clear('name'); }}>Cancel</button>
                        </form>
                    ) : <span className={s.rowSub}>{name}</span>}
                    {errors.name ? <span className={s.rowError} role="alert">{errors.name}</span> : null}
                </div>
                {editing !== 'name' ? <button type="button" className="link" onClick={() => setEditing('name')}>Edit</button> : null}
            </div>

            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Email</span>
                    {editing === 'email' ? (
                        <form className={s.inline} onSubmit={(e) => void saveEmail(e)}>
                            <input className="input" name="email" type="email" defaultValue={email} autoFocus aria-label="New email" />
                            <button type="submit" className="btn btn-primary btn-s" disabled={busy === 'email'}>{busy === 'email' ? <span className="spinner" /> : null} Send link</button>
                            <button type="button" className="btn btn-ghost btn-s" onClick={() => { setEditing(null); clear('email'); }}>Cancel</button>
                        </form>
                    ) : <span className={s.rowSub}>{email || 'No email on this account'}</span>}
                    {emailSent && editing !== 'email' ? <span className={s.rowNote} role="status">Check your inbox to confirm {emailSent}. Until then you sign in with {email || 'the old one'}.</span> : null}
                    {errors.email ? <span className={s.rowError} role="alert">{errors.email}</span> : null}
                </div>
                {editing !== 'email' ? <button type="button" className="link" onClick={() => setEditing('email')}>Change</button> : null}
            </div>

            {signIn('apple', 'Sign in with Apple', <AppleGlyph />)}
            {signIn('google', 'Google', <GoogleGlyph />)}

            <div className={s.row}>
                <span className={s.rowIcon}><Icon name="lock" /></span>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Password</span>
                    <span className={s.rowSub}>{hasPassword ? 'Set · for signing in with your email' : 'Not set · for signing in with your email'}</span>
                </div>
                <button type="button" className="btn btn-secondary btn-s" onClick={() => setPasswordOpen(true)}>{hasPassword ? 'Change password' : 'Set a password'}</button>
            </div>

            <div className={s.row}>
                <span className={s.rowIcon}><Icon name="logout" /></span>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Sign out</span>
                    <span className={s.rowSub}>Of this browser only.</span>
                </div>
                <form action={signOut}>
                    <button type="submit" className="btn btn-secondary btn-s">Sign out</button>
                </form>
            </div>

            <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} change={hasPassword} onDone={() => { setPasswordOpen(false); toast({ kind: 'success', message: hasPassword ? 'Password changed' : 'Password set' }); router.refresh(); }} />
        </section>
    );
}

function PasswordDialog({ open, onClose, change, onDone }: { open: boolean; onClose: () => void; change: boolean; onDone: () => void }) {
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const password = String(form.get('password') ?? '');
        if (password.length < 8) return setError('Use at least 8 characters.');
        if (password !== String(form.get('confirm') ?? '')) return setError('The two passwords don’t match.');
        setBusy(true);
        const { error } = await createClient().auth.updateUser({ password });
        setBusy(false);
        if (error) return setError(error.message);
        setError(null);
        onDone();
    }

    return (
        <Dialog open={open} onClose={onClose} width={440} label={change ? 'Change password' : 'Set a password'}>
            <form onSubmit={(e) => void submit(e)}>
                <div className="dialog-head">
                    <h2 className="h-3 grow">{change ? 'Change password' : 'Set a password'}</h2>
                    <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
                </div>
                <div className={s.dialogBody}>
                    <p className="body-s" style={{ color: 'var(--text-2)' }}>For signing in with your email. Apple and Google keep working.</p>
                    <label className="field">
                        <span className="label">New password</span>
                        <input className="input" name="password" type="password" autoComplete="new-password" minLength={8} required autoFocus aria-invalid={!!error} />
                        <span className="hint">At least 8 characters</span>
                    </label>
                    <label className="field">
                        <span className="label">Type it again</span>
                        <input className="input" name="confirm" type="password" autoComplete="new-password" minLength={8} required aria-invalid={!!error} />
                    </label>
                    {error ? <span className="error" role="alert" style={{ fontSize: 13, color: 'var(--negative)' }}>{error}</span> : null}
                </div>
                <div className="dialog-foot">
                    <span className="grow" />
                    <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <span className="spinner" /> : null} {change ? 'Change password' : 'Set password'}</button>
                </div>
            </form>
        </Dialog>
    );
}
