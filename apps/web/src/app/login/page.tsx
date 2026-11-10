// src/app/login/page.tsx
//
// Sign in with the same account as the mobile app (Figma "Web · Sign in",
// 249:2662): Apple, Google, or email and password. ?next= is where to land
// afterwards (checked by safeNextPath); ?error= comes back from
// /auth/callback when an OAuth or email link didn't work out.

import type { Metadata } from 'next';
import { safeNextPath } from '@/lib/safe-redirect';
import { AuthSplit } from '@/components/auth/AuthSplit';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
    missing_code: 'That sign-in link is incomplete. Try again.',
    exchange_failed: 'That link has expired or was already used. Sign in again.',
    not_configured: 'Sign-in isn’t set up on this server yet.',
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
    const params = await searchParams;
    const error = one(params.error);
    return (
        <AuthSplit>
            <LoginForm
                next={safeNextPath(one(params.next))}
                initialError={error ? (ERRORS[error] ?? 'Sign-in didn’t work. Try again.') : null}
            />
        </AuthSplit>
    );
}
