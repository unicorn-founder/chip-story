// src/lib/supabase-portal-browser.ts
//
// Browser-side Supabase client for the portal. Split out from
// supabase-portal.ts because that module imports `next/headers`, which cannot be
// pulled into a Client Component bundle — importing either half from the wrong
// side is a build error rather than a runtime surprise, which is the point.

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

export function createPortalBrowserClient(): SupabaseClient {
    const url = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_PORTAL_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
        throw new Error('Missing env: NEXT_PUBLIC_PORTAL_SUPABASE_URL / NEXT_PUBLIC_PORTAL_SUPABASE_ANON_KEY');
    }
    return createBrowserClient(url, anonKey);
}
