// grant-launch-pro
//
// Gives every new account lifetime Chips Story Pro while the App Store
// subscriptions are still in review. Until Apple approves them StoreKit returns
// no products, the paywall shows "Could not load subscription plans", and a new
// user has no way into the app. Existing users were granted by hand on
// 2026-11-04; this covers everyone who signs up after that.
//
// Called by the `grant_launch_pro_on_signup` trigger on auth.users (see the
// migration of the same name) with `{ "user_id": "<uuid>" }`. Retired on
// 2026-11-14 (20261114120000_drop_grant_launch_pro_on_signup): nothing calls it
// now, and already-granted users keep Pro.
//
// There is no shared secret. The function only acts on a user that exists and
// was created in the last 15 minutes, so a caller can do nothing beyond what
// the trigger already does for that user.
//
// RevenueCat's v1 promotional grant 404s for a customer it has never seen, and
// a brand-new account has not opened the app yet, so the customer is fetched
// first: a v1 GET creates it.
//
// Secrets: RC_SECRET_KEY (a v1 secret key of the Chips Story RevenueCat
// project). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from 'npm:@supabase/supabase-js@2';

const ENTITLEMENT = 'chips_story_pro';
const MAX_AGE_MS = 15 * 60 * 1000;
const RC = 'https://api.revenuecat.com/v1/subscribers';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(status: number, body: Record<string, unknown>) {
    if (status >= 400) console.error('[grant-launch-pro]', status, JSON.stringify(body));
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
    if (req.method !== 'POST') return reply(405, { error: 'POST only' });

    const rcKey = Deno.env.get('RC_SECRET_KEY');
    if (!rcKey) return reply(500, { error: 'RC_SECRET_KEY is not set' });

    const { user_id: userId } = await req.json().catch(() => ({}));
    if (typeof userId !== 'string' || !UUID.test(userId)) return reply(400, { error: 'user_id must be a uuid' });

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data.user) return reply(404, { error: 'No such user' });
    if (Date.now() - new Date(data.user.created_at).getTime() > MAX_AGE_MS) {
        return reply(403, { error: 'Only accounts created in the last 15 minutes' });
    }

    const headers = { Authorization: `Bearer ${rcKey}`, 'Content-Type': 'application/json' };
    const subscriber = `${RC}/${encodeURIComponent(userId)}`;

    const created = await fetch(subscriber, { headers });
    if (!created.ok) return reply(502, { step: 'create', status: created.status, body: await created.text() });

    const granted = await fetch(`${subscriber}/entitlements/${ENTITLEMENT}/promotional`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ duration: 'lifetime' }),
    });
    if (!granted.ok) return reply(502, { step: 'grant', status: granted.status, body: await granted.text() });

    console.log('[grant-launch-pro] granted', userId);
    return reply(200, { granted: userId });
});
