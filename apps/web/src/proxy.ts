// src/proxy.ts
//
// Next 16 renamed `middleware` to `proxy`. Two jobs, as in the portal:
//   1. Refresh the Supabase session. Server Components can't write cookies, so
//      the refreshed tokens have to be set on a response somewhere that can.
//   2. Bounce signed-out users to /login (and signed-in users away from it).
// And one small one: /checkout?code=… keeps the discount code in a cookie, so it
// is still there after sign-up (lib/checkout-code.ts).
//
// Guests. A new visitor opening the studio's home signed out goes to /try,
// which makes them a guest (a Supabase anonymous user, app/try) and brings them
// back: they can read a hand and edit the reel before making an account. A
// browser that has had a real account before (RETURNING_COOKIE, set here when
// one is seen) goes to /login instead, and so does every deep link, as before.
// A guest may open /login and /signup (signing up there keeps the guest's work),
// and is sent to /signup from the pages that need an account (ACCOUNT_PATHS).
//
// Whether a signed-in user is subscribed is decided in app/(app)/layout.tsx, not
// here: it costs a RevenueCat round trip, which every asset request would pay.

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { CODE_COOKIE, CODE_COOKIE_MAX_AGE, CODE_SHAPE } from '@/lib/checkout-code';

// Reachable without a session. `/auth` must be here: the OAuth and
// confirmation-link callbacks arrive before there is one, and "check your
// email" (/auth/check-email) is shown before it too.
const PUBLIC_PATHS = ['/login', '/signup', '/auth', '/try'];

// Pages a guest can't use: they ask for an account first (/signup?next=…).
// Exporting and downloading happen in the editor and on Ready; the editor's
// Export dialog asks too (components/editor/ExportDialog.tsx).
const ACCOUNT_PATHS = ['/checkout', '/welcome', '/settings', '/tournaments', '/brand', '/end-card', '/templates'];
const ACCOUNT_REEL_PAGE = /^\/reels\/[^/]+\/(ready|post)(\/|$)/;

/** Set once a browser has signed in with a real account: signed out later, it gets /login rather than a new guest. */
const RETURNING_COOKIE = 'pc_returning';

// Demo mode (lib/demo.ts) renders fixtures with no session, in development only.
const DEMO = process.env.NODE_ENV === 'development' && process.env.WEB_DEMO === '1';

const under = (paths: string[], pathname: string) =>
    paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

const isPublic = (pathname: string) => under(PUBLIC_PATHS, pathname);

const needsAccount = (pathname: string) => under(ACCOUNT_PATHS, pathname) || ACCOUNT_REEL_PAGE.test(pathname);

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

    const guest = !!user?.is_anonymous;
    const dest = pathname + request.nextUrl.search;

    if (!user && !isPublic(pathname)) {
        // A new visitor at the studio's home: try it as a guest first.
        if (pathname === '/' && !request.cookies.has(RETURNING_COOKIE)) {
            const tryIt = request.nextUrl.clone();
            tryIt.pathname = '/try';
            tryIt.search = '';
            return NextResponse.redirect(tryIt);
        }
        // Carries the whole destination, query included: a stack's edit link is
        // /events/<id>/stack?snapshot=<id>, and without it sign-in lands on a blank form.
        const login = request.nextUrl.clone();
        login.pathname = '/login';
        login.search = dest === '/' ? '' : `?next=${encodeURIComponent(dest)}`;
        return keepCode(request, NextResponse.redirect(login));
    }

    if (guest && needsAccount(pathname)) {
        const signup = request.nextUrl.clone();
        signup.pathname = '/signup';
        signup.search = `?next=${encodeURIComponent(dest)}`;
        return keepCode(request, NextResponse.redirect(signup));
    }

    if (user && !guest && (pathname === '/login' || pathname === '/signup' || pathname === '/try')) {
        const home = request.nextUrl.clone();
        home.pathname = '/';
        home.search = '';
        return NextResponse.redirect(home);
    }

    if (user && !guest && !request.cookies.has(RETURNING_COOKIE)) {
        response.cookies.set(RETURNING_COOKIE, '1', {
            path: '/',
            maxAge: 365 * 86_400,
            sameSite: 'lax',
            httpOnly: true,
            secure: request.nextUrl.protocol === 'https:',
        });
    }

    return keepCode(request, response);
}

export const config = {
    // Everything except Next internals and static assets.
    // The built-in music and sounds (/audio) are public files: the backend's MP4
    // export fetches them signed out, and a redirect to /login came back as the sound.
    matcher: ['/((?!_next/static|_next/image|favicon.ico|audio/|.*\\.(?:png|jpg|jpeg|svg|ico|webp|m4a|mp3|wav)$).*)'],
};
