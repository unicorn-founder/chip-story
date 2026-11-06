// app/lib/user-auth.ts
//
// Who is calling, for the app's routes: the app sends its Supabase session as
// `Authorization: Bearer <access_token>`, checked against the Chip Story App
// project. Scripts may instead send the eval secret (x-eval-key) and act for a
// user named in `x-user-id`, so the kit routes can be exercised end to end
// without signing in.

import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed-in user's id, or null when the bearer token is missing or invalid. */
export async function signedInUser(req: NextRequest): Promise<string | null> {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    if (!m) return null;
    const { data, error } = await getSupabaseAdmin().auth.getUser(m[1]);
    return !error && data.user ? data.user.id : null;
}

/** The user a request acts for: signed in, or named by an eval-key script. */
export async function requestUser(req: NextRequest): Promise<string | null> {
    if (evalAuthed(req)) {
        const id = req.headers.get('x-user-id');
        return id && UUID.test(id) ? id : null;
    }
    return signedInUser(req);
}
