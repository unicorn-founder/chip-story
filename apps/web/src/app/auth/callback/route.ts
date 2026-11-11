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
// A new account counts as a Sign Up here (lib/analytics.ts), whichever way it
// came: an email link confirms it just now, or Apple or Google created it just
// now. A password-reset link or a returning sign-in is neither.

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import type { User } from '@supabase/supabase-js';
import { safeNextPath } from '@/lib/safe-redirect';
import { NEXT_COOKIE, clearNextCookie } from '@/lib/next-cookie';
import { trackServer } from '@/lib/analytics-server';
import type { AnalyticsEvents } from '@/lib/analytics';

/** How recent "just now" is: the exchange happens seconds after the account is made or confirmed. */
const NEW_ACCOUNT_MS = 5 * 60_000;

function signUpMethod(user: User): AnalyticsEvents['Sign Up']['method'] | null {
    const recent = (at: string | null | undefined) => !!at && Date.now() - Date.parse(at) < NEW_ACCOUNT_MS;
    const provider = user.app_metadata.provider;
    if (provider === 'email') return recent(user.email_confirmed_at) ? 'email' : null;
    if (!recent(user.created_at)) return null;
    return provider === 'apple' || provider === 'google' ? provider : 'other';
}

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const code = searchParams.get('code');
    const next = safeNextPath(request.cookies.get(NEXT_COOKIE)?.value ?? searchParams.get('next'));

    if (!code) {
        return NextResponse.redirect(`${origin}/login?error=missing_code`);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
        return NextResponse.redirect(`${origin}/login?error=not_configured`);
    }

    const response = NextResponse.redirect(`${origin}${next}`);
    // One sign-in attempt, one use.
    response.headers.append('Set-Cookie', clearNextCookie());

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
        console.error('[web] code exchange failed', error);
        return NextResponse.redirect(`${origin}/login?error=exchange_failed`);
    }

    const method = data.user ? signUpMethod(data.user) : null;
    if (method) trackServer('Sign Up', { method }, request, request.url);

    return response;
}
