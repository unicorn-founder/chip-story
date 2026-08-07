// src/app/auth/callback/route.ts
//
// Where Supabase sends the user after they click the email confirmation link.
// Exchanges the one-time code for a session, writing the cookies on the way out
// (a Route Handler can, a Server Component can't).

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { safeNextPath } from '@/lib/safe-redirect';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const code = searchParams.get('code');
    const next = safeNextPath(searchParams.get('next'));

    if (!code) {
        return NextResponse.redirect(`${origin}/login?error=missing_code`);
    }

    const url = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
        return NextResponse.redirect(`${origin}/login?error=not_configured`);
    }

    const response = NextResponse.redirect(`${origin}${next}`);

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
