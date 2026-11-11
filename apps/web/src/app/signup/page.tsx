// src/app/signup/page.tsx
//
// Create an account (Figma "Web · Sign up", 237:806) for someone who finds the
// web app first. It is the same Supabase account the iPhone app signs into; a
// new account starts on the Free plan in the studio (one reel to try), and
// Pro is offered from there (/checkout).

import type { Metadata } from 'next';
import { safeNextPath } from '@/lib/safe-redirect';
import { AuthSplit } from '@/components/auth/AuthSplit';
import { SignupForm } from './SignupForm';

export const metadata: Metadata = { title: 'Create your account' };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SignupPage({ searchParams }: PageProps<'/signup'>) {
    const params = await searchParams;
    return (
        <AuthSplit>
            <SignupForm next={safeNextPath(one(params.next))} initialError={params.error ? 'Sign-up didn’t work. Try again.' : null} />
        </AuthSplit>
    );
}
