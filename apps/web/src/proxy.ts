// src/proxy.ts
//
// Next 16 renamed `middleware` to `proxy`. Two jobs, as in the portal:
//   1. Refresh the Supabase session. Server Components can't write cookies, so
//      the refreshed tokens have to be set on a response somewhere that can.
//   2. Bounce signed-out users to /login (and signed-in users away from it).
// And one small one: /checkout?code=… keeps the discount code in a cookie, so it
// is still there after sign-up (lib/checkout-code.ts).
//
// Whether a signed-in user is subscribed is decided in app/(app)/layout.tsx, not
// here: it costs a RevenueCat round trip, which every asset request would pay.

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { CODE_COOKIE, CODE_COOKIE_MAX_AGE, CODE_SHAPE } from '@/lib/checkout-code';

// Reachable without a session. `/auth` must be here: the OAuth and
// confirmation-link callbacks arrive before there is one, and "check your
// email" (/auth/check-email) is shown before it too.
const PUBLIC_PATHS = ['/login', '/signup', '/auth'];

// Demo mode (lib/demo.ts) renders fixtures with no session, in development only.
const DEMO = process.env.NODE_ENV === 'development' && process.env.WEB_DEMO === '1';

const isPublic = (pathname: string) =>
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** The response, carrying /checkout's ?code= in its cookie when there is one. */
function keepCode(request: NextRequest, response: NextResponse): NextResponse {
    const code = request.nextUrl.searchParams.get('code');
    if (request.nextUrl.pathname === '/checkout' && code && CODE_SHAPE.test(code)) {
        response.cookies.set(CODE_COOKIE, code, {
            path: '/checkout',
            maxAge: CODE_COOKIE_MAX_AGE,
            sameSite: 'lax',
            httpOnly: true,
            secure: request.nextUrl.protocol === 'https:',
        });
    }
    return response;
}

export async function proxy(request: NextRequest) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    // Nothing to authenticate against: let the page render its own error rather
    // than redirect-loop.
    if (DEMO || !url || !anonKey) return NextResponse.next();

    let response = NextResponse.next({ request });

    const supabase = createServerClient(url, anonKey, {
        cookies: {
            getAll() {
                return request.cookies.getAll();
            },
            setAll(cookiesToSet) {
                for (const { name, value } of cookiesToSet) {
                    request.cookies.set(name, value);
                }
                response = NextResponse.next({ request });
                for (const { name, value, options } of cookiesToSet) {
                    response.cookies.set(name, value, options);
                }
            },
        },
    });

    // getUser() (not getSession()) revalidates the token with the auth server
    // instead of trusting whatever is in the cookie.
    const { data: { user } } = await supabase.auth.getUser();
    const { pathname } = request.nextUrl;

    // Carries the whole destination, query included: a stack's edit link is
    // /events/<id>/stack?snapshot=<id>, and without it sign-in lands on a blank form.
    if (!user && !isPublic(pathname)) {
        const dest = pathname + request.nextUrl.search;
        const login = request.nextUrl.clone();
        login.pathname = '/login';
        login.search = dest === '/' ? '' : `?next=${encodeURIComponent(dest)}`;
        return keepCode(request, NextResponse.redirect(login));
    }

    if (user && (pathname === '/login' || pathname === '/signup')) {
        const home = request.nextUrl.clone();
        home.pathname = '/';
        home.search = '';
        return NextResponse.redirect(home);
    }

    return keepCode(request, response);
}

export const config = {
    // Everything except Next internals and static assets.
    // The built-in music and sounds (/audio) are public files: the backend's MP4
    // export fetches them signed out, and a redirect to /login came back as the sound.
    matcher: ['/((?!_next/static|_next/image|favicon.ico|audio/|.*\\.(?:png|jpg|jpeg|svg|ico|webp|m4a|mp3|wav)$).*)'],
};
