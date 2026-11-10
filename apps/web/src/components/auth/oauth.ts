// src/components/auth/oauth.ts
//
// Starts Apple or Google sign-in in the browser (the OAuth hand-off has to begin
// there). The destination rides in a cookie rather than on redirectTo — see
// lib/next-cookie.ts for why — and /auth/callback exchanges the code. Used by
// the sign-in and sign-up forms and the session-expired dialog.

import { createClient } from '@/lib/supabase/browser';
import { rememberNextPath } from '@/lib/next-cookie';

export type OAuthProvider = 'apple' | 'google';

export const PROVIDER_NAME: Record<OAuthProvider, string> = { apple: 'Apple', google: 'Google' };

/** Resolves with an error message, or never settles usefully: on success the browser is already leaving. */
export async function continueWith(provider: OAuthProvider, next: string): Promise<string | null> {
    try {
        rememberNextPath(next);
        const { error } = await createClient().auth.signInWithOAuth({
            provider,
            options: { redirectTo: `${window.location.origin}/auth/callback` },
        });
        if (!error) return null;
        console.warn(`[auth] ${provider} sign-in failed to start`, error);
    } catch (e) {
        console.warn(`[auth] ${provider} sign-in failed to start`, e);
    }
    return `Couldn’t start ${PROVIDER_NAME[provider]} sign-in. Try again.`;
}

/** The URL Supabase's confirmation and reset emails link back to. */
export const callbackUrl = () => `${window.location.origin}/auth/callback`;

/** A link to another auth page that keeps the destination, e.g. withNext('/signup', '/reels'). */
export const withNext = (path: string, next: string) => (next === '/' ? path : `${path}?next=${encodeURIComponent(next)}`);

/** Loose shape check before we spend a request on it; Supabase has the final word. */
export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
