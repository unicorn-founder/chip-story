// src/lib/supabase-portal.ts
//
// SERVER-ONLY, user-scoped Supabase clients for the API portal. The browser
// half lives in supabase-portal-browser.ts — this module imports `next/headers`
// and cannot be pulled into a Client Component bundle.
//
// Deliberately NOT `getSupabaseAdmin()`. Portal pages read through the signed-in
// user's JWT so the RLS policies in the api_portal migration are the thing
// enforcing org isolation — a mistake in a query here returns nothing rather
// than another customer's API keys. The service-role client is reserved for the
// public API gate, where there is no user session to scope to.

import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';

function publicConfig(): { url: string; anonKey: string } {
    const url = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
        throw new Error(
            'Missing env: NEXT_PUBLIC_PORTAL_SUPABASE_URL / NEXT_PUBLIC_PORTAL_SUPABASE_ANON_KEY'
        );
    }
    return { url, anonKey };
}

/**
 * Server components and route handlers. `cookies()` is async in Next 16, so
 * this is async too.
 *
 * Server Components cannot write cookies; the `setAll` catch below swallows
 * that case. Session refresh therefore has to happen somewhere that CAN write —
 * the proxy (`src/proxy.ts`) does it on every portal request.
 */
export async function createPortalServerClient(): Promise<SupabaseClient> {
    const { url, anonKey } = publicConfig();
    const cookieStore = await cookies();

    return createServerClient(url, anonKey, {
        cookies: {
            getAll() {
                return cookieStore.getAll();
            },
            setAll(cookiesToSet) {
                try {
                    for (const { name, value, options } of cookiesToSet) {
                        cookieStore.set(name, value, options);
                    }
                } catch {
                    // Called from a Server Component — the proxy handles refresh.
                }
            },
        },
    });
}

/** The signed-in user, or null. */
export async function getPortalUser() {
    const supabase = await createPortalServerClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    return user;
}
