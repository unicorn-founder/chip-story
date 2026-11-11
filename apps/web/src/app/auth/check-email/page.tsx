// src/app/auth/check-email/page.tsx
//
// "Check your email" (Figma 249:2809), after an email sign-up: confirmation is
// on, so there is no session until the link in that email is clicked. Public
// (the proxy lets /auth/* through) because it's shown before there's a session.
// Inside TikTok or Instagram it says up front that the link will open in the
// phone's own browser, not back in the app (components/auth/InAppNotice.tsx).

import type { Metadata } from 'next';
import { AuthSplit } from '@/components/auth/AuthSplit';
import { inAppFromRequest } from '@/components/auth/in-app-server';
import { CheckEmail } from './CheckEmail';

export const metadata: Metadata = { title: 'Check your email' };

export default async function CheckEmailPage({ searchParams }: PageProps<'/auth/check-email'>) {
    const { email, inapp } = await searchParams;
    const address = (Array.isArray(email) ? email[0] : email)?.trim() || null;
    const inApp = await inAppFromRequest(inapp);
    return (
        <AuthSplit>
            <CheckEmail email={address} inApp={inApp} />
        </AuthSplit>
    );
}
