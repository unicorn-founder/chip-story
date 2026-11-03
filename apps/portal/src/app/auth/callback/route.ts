// src/app/auth/callback/route.ts
//
// Where Supabase sends the user after Google sign-in or an email confirmation
// link. Exchanges the one-time code for a session, writing the cookies on the
// way out (a Route Handler can, a Server Component can't).

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { safeNextPath } from '@/lib/safe-redirect';
import { NEXT_COOKIE, clearNextCookie } from '@/lib/next-cookie';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const code = searchParams.get('code');

    // Prefer the cookie (see lib/next-cookie.ts for why the query string is
    // avoided on OAuth), but still honour ?next= so any link that carries it —
    // and older email confirmations already in inboxes — keeps working.
    const next = safeNextPath(
        request.cookies.get(NEXT_COOKIE)?.value ?? searchParams.get('next')
    );

    if (!code) {
        return NextResponse.redirect(`${origin}/login?error=missing_code`);
    }

    const url = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_ANON_KEY;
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

    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
        console.error('[portal] code exchange failed', error);
        return NextResponse.redirect(`${origin}/login?error=exchange_failed`);
    }

    return response;
}
