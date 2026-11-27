// src/app/login/page.tsx
//
// Sign in with the same account as the mobile app (Figma "Web · Sign in",
// 249:2662): Apple, Google, or email and password. ?next= is where to land
// afterwards (checked by safeNextPath); ?error= comes back from
// /auth/callback when an OAuth or email link didn't work out, and
// ?notice=other_browser when an email link was opened in a different browser
// from the one it was asked from (see auth/callback/route.ts). Inside TikTok or
// Instagram the form leaves Google out and shows the way out
// (components/auth/InAppNotice.tsx).
//
// A guest (app/try: the Free plan without an account) may sign in here to an
// account they already have; that replaces the guest session, and the form
// says what they made without one stays behind. Someone new is pointed at
// /try: there is no free sign-up, the account is made when going Pro.

import type { Metadata } from 'next';
import { safeNextPath } from '@/lib/safe-redirect';
import { getViewer } from '@/lib/session';
import { AuthSplit } from '@/components/auth/AuthSplit';
import { inAppFromRequest } from '@/components/auth/in-app-server';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
    missing_code: 'That sign-in link is incomplete. Try again.',
    exchange_failed: 'That link has expired or was already used. Sign in again.',
    link_expired: 'That link has expired or was already used. Sign in, and we’ll send a new one if it’s needed.',
    confirm_failed: 'That link didn’t work. Sign in, and we’ll send a new one if it’s needed.',
    not_configured: 'Sign-in isn’t set up on this server yet.',
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
    const params = await searchParams;
    const error = one(params.error);
    const [inApp, viewer] = await Promise.all([inAppFromRequest(params.inapp), getViewer()]);
    return (
        <AuthSplit>
            <LoginForm
                next={safeNextPath(one(params.next))}
                initialError={error ? (ERRORS[error] ?? 'Sign-in didn’t work. Try again.') : null}
                otherBrowser={one(params.notice) === 'other_browser'}
                inApp={inApp}
                guest={!!viewer?.guest}
            />
        </AuthSplit>
    );
}
