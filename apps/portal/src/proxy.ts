// src/proxy.ts
//
// Next 16 renamed the `middleware` convention to `proxy` (nodejs runtime, not
// configurable). This app is the portal in its entirety — it runs on
// portal.chipsstory.com and the public API lives elsewhere (api.chipsstory.com),
// so there is no API traffic here to exclude.
//
// Two jobs:
//   1. Refresh the Supabase session. Server Components can't write cookies, so
//      the refreshed tokens have to be set on a response somewhere that can.
//   2. Bounce signed-out users to /login (and signed-in users away from the
//      auth pages).

import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

// Reachable without a session. `/auth` must be here: the OAuth and
// confirmation-link callbacks arrive with no session yet — bouncing them to
// /login would make sign-in impossible. `/docs` is public so prospective
// customers can read the API reference before signing up, and
// `/api/playground` is the demo that page calls — gating it behind a session
// would mean only existing customers could try the product.
const PUBLIC_PATHS = ['/login', '/signup', '/docs', '/playground', '/auth', '/api/playground'];

const isPublic = (pathname: string) =>
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export async function proxy(request: NextRequest) {
    const url = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_ANON_KEY;

    // Without env vars configured there is nothing to authenticate against; let
    // the request through so the page can render its own error rather than
    // redirect-looping.
    if (!url || !anonKey) return NextResponse.next();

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

    // getUser() (not getSession()) — it revalidates the token with the auth
    // server instead of trusting whatever is in the cookie.
    const {
        data: { user },
    } = await supabase.auth.getUser();

    const { pathname } = request.nextUrl;

    // The front door is the product, not a password box. A signed-out visitor
    // arriving at portal.chipsstory.com wants to know what this is and whether
    // it works — both of which the public API reference answers, and it links
    // to the playground from its first screen. Sending them to /login instead
    // asks for credentials before saying what they are for, and there is
    // nothing at / for them to come back to afterwards: it is the account
    // dashboard, which is exactly what they do not have yet.
    if (!user && pathname === '/') {
        const docs = request.nextUrl.clone();
        docs.pathname = '/docs';
        docs.search = '';
        return NextResponse.redirect(docs);
    }

    // Everything else private still bounces to login, carrying where it was
    // going so the round trip lands back there.
    if (!user && !isPublic(pathname)) {
        const login = request.nextUrl.clone();
        login.pathname = '/login';
        login.search = `?next=${encodeURIComponent(pathname)}`;
        return NextResponse.redirect(login);
    }

    if (user && (pathname === '/login' || pathname === '/signup')) {
        const home = request.nextUrl.clone();
        home.pathname = '/';
        home.search = '';
        return NextResponse.redirect(home);
    }

    return response;
}

export const config = {
    // Everything except Next internals and static assets.
    matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)'],
};
