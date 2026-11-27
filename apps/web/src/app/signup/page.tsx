// src/app/signup/page.tsx
//
// Create an account (Figma "Web · Sign up", 237:806) for someone who finds the
// web app first. It is the same Supabase account the iPhone app signs into; a
// new account starts on the Free plan in the studio (one reel to try), and
// Pro is offered from there (/checkout).
//
// Most new people arrive here from a link in TikTok or Instagram, inside the
// app's web view: the form then leaves Google out and shows the way out to the
// real browser (components/auth/InAppNotice.tsx), decided here on the server
// so the first paint is right.
//
// A guest (app/try) comes here to keep what they made — from the guest bar,
// the Export dialog, or a page that needs an account (the proxy). The form then
// adds the email, Apple or Google to the guest's own account (SignupForm
// `guest`). ?error=identity_exists comes back from /auth/callback when the
// Apple ID or Google account already has an account of its own.

import type { Metadata } from 'next';
import { safeNextPath } from '@/lib/safe-redirect';
import { getViewer } from '@/lib/session';
import { AuthSplit } from '@/components/auth/AuthSplit';
import { inAppFromRequest } from '@/components/auth/in-app-server';
import { SignupForm } from './SignupForm';

export const metadata: Metadata = { title: 'Create your account' };

const ERRORS: Record<string, string> = {
    identity_exists: 'That Apple ID or Google account already has a PokerCreator.ai account. Sign in with it instead — what you made as a guest won’t come along — or use your email here.',
    link_failed: 'That sign-up didn’t go through. Try again, or use your email.',
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SignupPage({ searchParams }: PageProps<'/signup'>) {
    const params = await searchParams;
    const [inApp, viewer] = await Promise.all([inAppFromRequest(params.inapp), getViewer()]);
    const error = one(params.error);
    return (
        <AuthSplit>
            <SignupForm
                next={safeNextPath(one(params.next))}
                initialError={error ? (ERRORS[error] ?? 'Sign-up didn’t work. Try again.') : null}
                inApp={inApp}
                guest={!!viewer?.guest}
            />
        </AuthSplit>
    );
}
