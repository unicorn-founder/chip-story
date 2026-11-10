// src/lib/supabase/server.ts
//
// SERVER-ONLY, user-scoped Supabase client for the Chip Story App project — the
// one the mobile app signs into, so the same account and rows show up here. The
// browser half lives in browser.ts; this module imports `next/headers` and
// cannot be pulled into a Client Component bundle.
//
// Deliberately the anon key and the user's JWT, never the service role: the
// events / stack_snapshots RLS policies are what keep one player's rows from
// another's, exactly as on the phone.

import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';

export function supabaseConfig(): { url: string; anonKey: string } | null {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return url && anonKey ? { url, anonKey } : null;
}

/**
 * Server Components, Server Actions and Route Handlers. Server Components
 * cannot write cookies, so the `setAll` catch swallows that case; the proxy
 * (src/proxy.ts) refreshes the session on every request instead.
 */
export async function createClient(): Promise<SupabaseClient> {
    const config = supabaseConfig();
    if (!config) throw new Error('Missing env: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY');
    const cookieStore = await cookies();

    return createServerClient(config.url, config.anonKey, {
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

/** The signed-in user, revalidated with the auth server; null when signed out. */
export async function getUser() {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    return user;
}
