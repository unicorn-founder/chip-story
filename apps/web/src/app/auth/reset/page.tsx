// src/app/auth/reset/page.tsx
//
// Set a new password, after the link in Supabase's reset email ("Forgot
// password?" on /login sends it with redirectTo <origin>/auth/reset, which must
// be in the App project's Redirect URLs). Public, like the rest of /auth/*:
// the session only exists once the browser has exchanged the link's code.

import type { Metadata } from 'next';
import { AuthSplit } from '@/components/auth/AuthSplit';
import { ResetForm } from './ResetForm';

export const metadata: Metadata = { title: 'Set a new password' };

export default async function ResetPage({ searchParams }: PageProps<'/auth/reset'>) {
    // ?expired=1 comes from /auth/confirm when a recovery link didn't verify.
    const { expired } = await searchParams;
    return (
        <AuthSplit>
            <ResetForm expired={expired === '1'} />
        </AuthSplit>
    );
}
