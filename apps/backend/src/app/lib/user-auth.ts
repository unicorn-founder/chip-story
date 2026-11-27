// app/lib/user-auth.ts
//
// Who is calling, for the app's routes: the app sends its Supabase session as
// `Authorization: Bearer <access_token>`, checked against the Chip Story App
// project. Scripts may instead send the eval secret (x-eval-key) and act for a
// user named in `x-user-id`, so the kit routes can be exercised end to end
// without signing in.
//
// Guests. The web studio lets a visitor try it before making an account: a
// Supabase anonymous user (is_anonymous). Anonymous sign-ins are on for the
// whole project, so anyone holding the public key could mint one; a route
// therefore turns guests away unless it opts in with { guests: true } — today
// a hand read, its cancel, a told hand (hand/replay), Ask, and usage. A request that came from a guest is
// remembered (isGuest), and app/lib/plan.ts puts it on the 'guest' plan, whose
// limits (app/lib/usage.ts) never reach RevenueCat.

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Requests whose signed-in user is a guest (anonymous), for planOf. */
const GUESTS = new WeakSet<Request>();

export interface CallerOptions {
    /** Let guests (anonymous users) through. Off by default. */
    guests?: boolean;
}

/** Whether this request's signed-in user is a guest. Only known after signedInUser / requestUser let it through. */
export function isGuest(req: Request): boolean {
    return GUESTS.has(req);
}

/** The signed-in user's id, or null when the bearer token is missing or invalid, or the user is a guest and the route doesn't take guests. */
export async function signedInUser(req: NextRequest, { guests = false }: CallerOptions = {}): Promise<string | null> {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    if (!m) return null;
    const { data, error } = await getSupabaseAdmin().auth.getUser(m[1]);
    if (error || !data.user) return null;
    if (data.user.is_anonymous) {
        if (!guests) return null;
        GUESTS.add(req);
    }
    return data.user.id;
}

/** The user a request acts for: signed in, or named by an eval-key script. */
export async function requestUser(req: NextRequest, options: CallerOptions = {}): Promise<string | null> {
    if (evalAuthed(req)) {
        const id = req.headers.get('x-user-id');
        return id && UUID.test(id) ? id : null;
    }
    return signedInUser(req, options);
}
