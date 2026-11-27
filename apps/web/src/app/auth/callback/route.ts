// src/app/auth/callback/route.ts
//
// Where Supabase sends the user after Apple or Google sign-in or an email
// confirmation link. Exchanges the one-time code for a session, writing the
// cookies on the way out (a Route Handler can, a Server Component can't).
// Copied from apps/portal/src/app/auth/callback/route.ts.
//
// The redirect target is this request's own origin, so the same build works on
// localhost, Vercel previews and app.pokercreator.ai — as long as each origin's
// /auth/callback is in the App project's Redirect URLs (README.md).
//
// A new account counts as a Sign Up here (lib/analytics.ts, sign-up-method.ts),
// whichever way it came: an email link confirms it just now, or Apple or Google
// created it just now. A password-reset link or a returning sign-in is neither.
//
// The code is PKCE: exchanging it needs the code verifier @supabase/ssr stored
// in a cookie in the browser where sign-up (or sign-in) started. Sign up inside
// TikTok's web view, tap the link in the Mail app, and it opens in Safari, which
// has no verifier, so the exchange fails with pkce_code_verifier_not_found. By
// then Supabase has already confirmed the email (its /verify does that before
// redirecting here with the code), so that case goes to sign-in with "your
// email is confirmed" rather than a dead end. (There is no user to look at, so
// no Sign Up is counted for it.) /auth/confirm is the fix that signs them
// straight in, in any browser; it needs a Supabase email template change,
// written down in /auth/confirm/route.ts.
//
// A guest (app/try) signing up with Apple or Google comes back here too, from
// linkIdentity: the guest cookie (lib/next-cookie.ts) says so, and it counts
// as a Sign Up with `guest`. That happens in checkout's account step
// (app/checkout/AccountStep.tsx), so `next` is checkout. If that Apple ID or
// Google account already belongs to another account, Supabase comes back with
// error_code=identity_already_exists and no code; checkout says so
// (?account_error=) and offers sign-in instead.

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { safeNextPath } from '@/lib/safe-redirect';
import { GUEST_LINK_COOKIE, NEXT_COOKIE, clearGuestLinkCookie, clearNextCookie } from '@/lib/next-cookie';
import { trackServer } from '@/lib/analytics-server';
import { trackMixpanel } from '@/lib/mixpanel-server';
import { signUpMethod } from '../sign-up-method';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const code = searchParams.get('code');
    const next = safeNextPath(request.cookies.get(NEXT_COOKIE)?.value ?? searchParams.get('next'));
    const linked = request.cookies.get(GUEST_LINK_COOKIE)?.value;
    const guestLink = linked === 'apple' || linked === 'google' ? linked : null;

    if (!code && guestLink) {
        // A guest's Apple or Google that didn't link: back where they started (checkout's account step), still a guest.
        const taken = searchParams.get('error_code') === 'identity_already_exists';
        const target = new URL(next, origin);
        target.searchParams.set('account_error', taken ? 'identity_exists' : 'link_failed');
        const back = NextResponse.redirect(target);
        back.headers.append('Set-Cookie', clearNextCookie());
        back.headers.append('Set-Cookie', clearGuestLinkCookie());
        return back;
    }

    if (!code) {
        // Supabase comes back with ?error_code=otp_expired when the email link
        // was too old or already used (a mail scanner may have opened it first).
        const expired = searchParams.get('error_code') === 'otp_expired';
        return NextResponse.redirect(`${origin}/login?error=${expired ? 'link_expired' : 'missing_code'}`);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
        return NextResponse.redirect(`${origin}/login?error=not_configured`);
    }

    const response = NextResponse.redirect(`${origin}${next}`);
    // One sign-in attempt, one use.
    response.headers.append('Set-Cookie', clearNextCookie());
    if (linked) response.headers.append('Set-Cookie', clearGuestLinkCookie());

    const supabase = createServerClient(url, anonKey, {
        cookies: {
            getAll() {
                return request.cookies.getAll();
            },
            setAll(cookiesToSet) {
                for (const { name, value, options } of cookiesToSet) {
                    response.cookies.set(name, value, options);
                }
            },
        },
    });

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
        if (error.code === 'pkce_code_verifier_not_found') {
            console.warn('[web] code exchange without a verifier: link opened in another browser');
            const login = `${origin}/login?notice=other_browser${next === '/' ? '' : `&next=${encodeURIComponent(next)}`}`;
            return NextResponse.redirect(login);
        }
        console.error('[web] code exchange failed', error);
        return NextResponse.redirect(`${origin}/login?error=exchange_failed`);
    }

    if (guestLink && data.user && !data.user.is_anonymous) {
        // A guest who just linked Apple or Google: a new account, made from their guest one.
        trackServer('Sign Up', { method: guestLink, guest: true }, request, request.url);
        trackMixpanel(data.user.id, 'signed_in', { method: guestLink, new_account: true, from_guest: true, platform: 'web' });
        return response;
    }

    const method = data.user ? signUpMethod(data.user) : null;
    if (method) trackServer('Sign Up', { method, guest: false }, request, request.url);
    // Every sign-in here, like the phone's signed_in; signUpMethod says it's a new account.
    if (data.user) trackMixpanel(data.user.id, 'signed_in', { method: data.user.app_metadata?.provider ?? 'unknown', new_account: !!method, platform: 'web' });

    return response;
}
