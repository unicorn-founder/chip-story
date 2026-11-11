// forget-revenuecat-customer
//
// Deletes a deleted account's RevenueCat customer, so nothing of theirs stays
// behind there: the subscriber record, its attributes and the free launch grant
// (grant-launch-pro). RevenueCat keeps a customer forever otherwise, whoever
// deleted the account — the app's Delete account (delete-account), the web's
// Settings → Danger zone, or the Supabase dashboard.
//
// Called by the `forget_revenuecat_customer_on_delete` trigger on auth.users
// (see the migration of the same name) with `{ "user_id": "<uuid>" }`, after the
// row is gone. Deleting the customer doesn't cancel a store subscription; the
// apps say so before an account is deleted.
//
// There is no shared secret. The function only acts on a user id that no
// longer exists in auth.users, so a caller can't use it to wipe a live
// account's subscription record: at worst it deletes a customer whose account
// is already gone, which is the point.
//
// Secrets: RC_SECRET_KEY (a v1 secret key of the Chips Story RevenueCat
// project, the same one grant-launch-pro uses). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from 'npm:@supabase/supabase-js@2';

const RC = 'https://api.revenuecat.com/v1/subscribers';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(status: number, body: Record<string, unknown>) {
    if (status >= 400) console.error('[forget-revenuecat-customer]', status, JSON.stringify(body));
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
    if (req.method !== 'POST') return reply(405, { error: 'POST only' });

    const rcKey = Deno.env.get('RC_SECRET_KEY');
    if (!rcKey) return reply(500, { error: 'RC_SECRET_KEY is not set' });

    const { user_id: userId } = await req.json().catch(() => ({}));
    if (typeof userId !== 'string' || !UUID.test(userId)) return reply(400, { error: 'user_id must be a uuid' });

    // Only an account that's gone: a live one keeps its RevenueCat customer.
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data } = await admin.auth.admin.getUserById(userId);
    if (data?.user) return reply(409, { error: 'That account still exists' });

    const res = await fetch(`${RC}/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${rcKey}` },
    });
    // 404: RevenueCat never saw this customer (the account never opened the app), so there's nothing to delete.
    if (res.status === 404) return reply(200, { deleted: null, note: 'RevenueCat had no such customer' });
    if (!res.ok) return reply(502, { status: res.status, body: await res.text() });

    console.log('[forget-revenuecat-customer] deleted', userId);
    return reply(200, { deleted: userId });
});
