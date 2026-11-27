'use client';

// src/app/auth/check-email/CheckEmail.tsx
//
// Shortcuts to the two big webmail inboxes, and a resend that unlocks after a
// minute (Supabase rate-limits confirmation emails anyway; the countdown keeps
// people from hitting that wall).
//
// The link opens in whatever browser the mail app picks. Signed up inside
// TikTok or Instagram, that is Safari or Chrome, not the app: we say so, and
// the webmail shortcuts give way to the note (they'd open inside the app too).
// Opened elsewhere, the link still confirms the email; /auth/callback then asks
// for one sign-in there (see its header).

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/client';
import { callbackUrl } from '@/components/auth/oauth';
import { InAppNotice } from '@/components/auth/InAppNotice';
import { IN_APP_NAME, type InAppInfo } from '@/lib/in-app-browser';
import s from '@/components/auth/auth.module.css';

const WAIT_SECONDS = 60;

export function CheckEmail({ email, inApp }: { email: string | null; inApp?: InAppInfo }) {
    const toast = useToast();
    const [left, setLeft] = useState(WAIT_SECONDS);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Restarts whenever `left` is reset to WAIT_SECONDS after a resend.
    const counting = left > 0;
    useEffect(() => {
        if (!counting) return;
        const id = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
        return () => clearInterval(id);
    }, [counting]);

    async function resend() {
        if (!email) return;
        setSending(true);
        setError(null);
        try {
            const { error } = await createClient().auth.resend({ type: 'signup', email, options: { emailRedirectTo: callbackUrl() } });
            if (error) {
                setError(error.code === 'over_email_send_rate_limit' ? 'Too many emails just now. Wait a minute, then try again.' : 'Couldn’t send it. Try again.');
            } else {
                toast({ kind: 'success', message: 'Sent again' });
                setLeft(WAIT_SECONDS);
            }
        } catch {
            setError('Email isn’t set up on this server yet.');
        }
        setSending(false);
    }

    const app = inApp?.app ?? null;
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

    return (
        <>
            <span className={s.iconTile}><Icon name="mail" /></span>
            <h1 className="h-1">Check your email</h1>
            <p className={`body-l ${s.breakAll}`} style={{ marginBottom: 10 }}>
                We sent a link to {email ?? 'your email'}. Tap it to finish creating your account.
            </p>
            {app ? (
                <InAppNotice app={app} android={!!inApp?.android} wayOut={false}>
                    The link opens in your phone’s browser, not in {IN_APP_NAME[app]}. If it asks, sign in there with the email and password you just chose.
                </InAppNotice>
            ) : (
                <div className={`row gap-10 ${s.mailButtons}`}>
                    <a className="btn btn-secondary" href="https://mail.google.com/mail/u/0/#inbox" target="_blank" rel="noreferrer">
                        <Icon name="external" /> Open Gmail
                    </a>
                    <a className="btn btn-secondary" href="https://outlook.live.com/mail/0/" target="_blank" rel="noreferrer">
                        <Icon name="external" /> Open Outlook
                    </a>
                </div>
            )}
            {email ? (
                <p className={s.muted} style={{ paddingTop: 16 }} aria-live="polite">
                    No email?{' '}
                    {left > 0 ? (
                        <span className="num">Resend in {clock}</span>
                    ) : (
                        <button type="button" className={`link ${s.tapLink}`} onClick={() => void resend()} disabled={sending}>
                            {sending ? 'Sending…' : 'Resend the link'}
                        </button>
                    )}
                </p>
            ) : null}
            {error ? <p className="error" role="alert" style={{ fontSize: 12, color: 'var(--negative)' }}>{error}</p> : null}
            <Link className={`link ${s.tapLink}`} href="/checkout" style={{ fontSize: 14, alignSelf: 'flex-start' }}>Check spam, or use a different email</Link>
        </>
    );
}
