// app/lib/user-auth.ts
//
// Who is calling, for the app's routes: the app sends its Supabase session as
// `Authorization: Bearer <access_token>`, checked against the Chip Story App
// project. Scripts may instead send the eval secret (x-eval-key) and act for a
// user named in `x-user-id`, so the kit routes can be exercised end to end
// without signing in.
//
// Guests. The web studio's Free plan needs no account: a visitor is a Supabase
// anonymous user (is_anonymous), who can still subscribe and later save the
// account with an email, Apple or Google. A request from a guest is remembered
// (isGuest), so app/lib/plan.ts can put a guest who hasn't paid on the 'guest'
// plan: Free's limits, plus a cap on all guests' reads together
// (app/lib/usage.ts), since anyone holding the public key can mint guests.

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Requests whose signed-in user is a guest (anonymous), for planOf. */
const GUESTS = new WeakSet<Request>();

/** Whether this request's signed-in user is a guest. Only known after signedInUser / requestUser. */
export function isGuest(req: Request): boolean {
    return GUESTS.has(req);
}

/** The signed-in user's id (a guest's too), or null when the bearer token is missing or invalid. */
export async function signedInUser(req: NextRequest): Promise<string | null> {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    if (!m) return null;
    const { data, error } = await getSupabaseAdmin().auth.getUser(m[1]);
    if (error || !data.user) return null;
    if (data.user.is_anonymous) GUESTS.add(req);
    return data.user.id;
}

/** The user a request acts for: signed in, or named by an eval-key script. */
export async function requestUser(req: NextRequest): Promise<string | null> {
    if (evalAuthed(req)) {
        const id = req.headers.get('x-user-id');
        return id && UUID.test(id) ? id : null;
    }
    return signedInUser(req);
}
