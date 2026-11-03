// app/lib/supabase-portal-admin.ts
//
// Service-role client for the PORTAL Supabase project (Chip Story API Portal),
// which is a different project from the consumer app's (see lib/supabase.ts).
//
// Two projects, so two admin clients. Keeping them in separate modules with
// separate env vars means you cannot reach the wrong database by forgetting
// which client you imported — the names are the documentation.
//
//   lib/supabase.ts        -> app data      (events, event_chips, snapshots)
//   lib/supabase-portal-admin.ts -> portal data (api_keys, api_usage, quotas)
//
// Bypasses RLS. Only the public API gate should use it: portal *pages* read
// through the user's session (lib/supabase-portal.ts) so RLS enforces org
// isolation there.

import { createClient, SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

export function getPortalAdmin(): SupabaseClient {
    if (client) return client;

    const url = process.env.PORTAL_SUPABASE_URL ?? process.env.NEXT_PUBLIC_PORTAL_SUPABASE_URL;
    const serviceKey = process.env.PORTAL_SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !serviceKey) {
        throw new Error(
            'Missing env: PORTAL_SUPABASE_URL / PORTAL_SUPABASE_SERVICE_ROLE_KEY'
        );
    }

    client = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
    return client;
}
