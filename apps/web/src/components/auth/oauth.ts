// src/components/auth/oauth.ts
//
// Starts Apple or Google sign-in in the browser (the OAuth hand-off has to begin
// there). The destination rides in a cookie rather than on redirectTo — see
// lib/next-cookie.ts for why — and /auth/callback exchanges the code. Used by
// the sign-in and sign-up forms and the session-expired dialog.
//
// A guest (app/try) signing up with Apple or Google links it to the account
// they already have instead (linkWith): the same user id, so everything they
// made stays. It needs Authentication → "Allow manual linking" in the App
// project, which Settings → Link Apple/Google needs too.

import { createClient } from '@/lib/supabase/browser';
import { rememberGuestLink, rememberNextPath } from '@/lib/next-cookie';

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

/** Links Apple or Google to the guest signed in here, making the account permanent. Same contract as continueWith. */
export async function linkWith(provider: OAuthProvider, next: string): Promise<string | null> {
    try {
        rememberNextPath(next);
        rememberGuestLink(provider);
        const { error } = await createClient().auth.linkIdentity({
            provider,
            options: { redirectTo: `${window.location.origin}/auth/callback` },
        });
        if (!error) return null;
        console.warn(`[auth] linking ${provider} failed to start`, error);
        if (error.code === 'manual_linking_disabled') return `${PROVIDER_NAME[provider]} sign-up isn’t available here yet. Use your email below.`;
    } catch (e) {
        console.warn(`[auth] linking ${provider} failed to start`, e);
    }
    return `Couldn’t start ${PROVIDER_NAME[provider]} sign-up. Try again.`;
}

/** The URL Supabase's confirmation and reset emails link back to. */
export const callbackUrl = () => `${window.location.origin}/auth/callback`;

/** A link to another auth page that keeps the destination, e.g. withNext('/signup', '/reels'). */
export const withNext = (path: string, next: string) => (next === '/' ? path : `${path}?next=${encodeURIComponent(next)}`);

/** Loose shape check before we spend a request on it; Supabase has the final word. */
export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
