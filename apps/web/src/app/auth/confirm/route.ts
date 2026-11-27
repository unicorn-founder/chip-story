// src/app/auth/confirm/route.ts
//
// Email links that work in any browser. /auth/callback exchanges a PKCE code,
// which only works in the browser that asked for the email (the code verifier
// is a cookie there), and most new people sign up inside TikTok's or
// Instagram's web view and then tap the link in their mail app, which opens
// Safari or Chrome. Here the link carries the email's token hash instead, and
// verifyOtp() turns it into a session in whichever browser opens it, writing
// the cookies on the redirect.
//
// Supabase only sends links here once its email templates point at this route;
// until then every link still goes through /auth/callback. The change, made in
// the App project's Authentication → Email Templates (the same project the
// mobile app uses, so each link branches on where the request came from and
// leaves the phone app's links exactly as they are):
//
//   Confirm signup:
//     {{ if eq .RedirectTo "https://app.pokercreator.ai/auth/callback" }}
//       <a href="https://app.pokercreator.ai/auth/confirm?token_hash={{ .TokenHash }}&type=email">Confirm your email</a>
//     {{ else }}
//       <a href="{{ .ConfirmationURL }}">Confirm your email</a>
//     {{ end }}
//
//   Reset password:
//     {{ if eq .RedirectTo "https://app.pokercreator.ai/auth/reset" }}
//       <a href="https://app.pokercreator.ai/auth/confirm?token_hash={{ .TokenHash }}&type=recovery">Set a new password</a>
//     {{ else }}
//       <a href="{{ .ConfirmationURL }}">Set a new password</a>
//     {{ end }}
//
//   (Settings → Account's email change goes through /auth/callback too and has
//   the same problem; type=email_change is accepted here for when its template
//   is switched the same way, once that is tested with Secure email change.)
//
// Where it lands: ?next= if the link has one, else the destination cookie
// (lib/next-cookie.ts — there when the link opens in the browser that signed
// up), else the studio; a recovery link always goes to /auth/reset to pick the
// new password. A newly confirmed email account counts as a Sign Up, decided
// the same way as in /auth/callback (sign-up-method.ts).

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import type { EmailOtpType } from '@supabase/supabase-js';
import { safeNextPath } from '@/lib/safe-redirect';
import { NEXT_COOKIE, clearNextCookie } from '@/lib/next-cookie';
import { trackServer } from '@/lib/analytics-server';
import { trackMixpanel } from '@/lib/mixpanel-server';
import { signUpMethod } from '../sign-up-method';

export const runtime = 'nodejs';

const TYPES: readonly EmailOtpType[] = ['email', 'signup', 'recovery', 'invite', 'magiclink', 'email_change'];

const isType = (v: string | null): v is EmailOtpType => !!v && (TYPES as readonly string[]).includes(v);

export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const tokenHash = searchParams.get('token_hash');
    const type = searchParams.get('type');

    if (!tokenHash || !isType(type)) {
        return NextResponse.redirect(`${origin}/login?error=missing_code`);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
        return NextResponse.redirect(`${origin}/login?error=not_configured`);
    }

    const next = type === 'recovery'
        ? '/auth/reset'
        : safeNextPath(searchParams.get('next') ?? request.cookies.get(NEXT_COOKIE)?.value);

    const response = NextResponse.redirect(`${origin}${next}`);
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

    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) {
        console.error('[web] email link verification failed', error);
        // A recovery link that didn't work: /auth/reset says so and offers a new one.
        if (type === 'recovery') return NextResponse.redirect(`${origin}/auth/reset?expired=1`);
        const expired = error.code === 'otp_expired';
        return NextResponse.redirect(`${origin}/login?error=${expired ? 'link_expired' : 'confirm_failed'}`);
    }

    if (type === 'email' || type === 'signup') {
        const method = data.user ? signUpMethod(data.user) : null;
        if (method) trackServer('Sign Up', { method, guest: false }, request, request.url);
        if (data.user) trackMixpanel(data.user.id, 'signed_in', { method: data.user.app_metadata?.provider ?? 'email', new_account: !!method, platform: 'web' });
    }

    return response;
}
