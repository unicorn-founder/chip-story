// delete-account
//
// Deletes the signed-in user's account: their files first, then the auth user,
// which takes every row of theirs with it by cascade (events and everything
// under them, reel kits, AI usage, reel reads, push tokens, hand clips).
// Called by the app's Delete account (apps/mobile/services/account.ts) with
// the user's session; deploy with JWT verification on.
//
// Files can't be deleted with SQL, so they go through the Storage API. Which
// ones are the user's is decided in the database (account_storage_paths, see
// the account_deletion migration). If removing files fails the account is kept,
// so a retry finds everything still there to delete.
//
// Deleting an account does not cancel a subscription; the app says so before
// it calls this.

import { createClient } from 'npm:@supabase/supabase-js@2';

/** The Storage API removes at most this many objects per call. */
const BATCH = 1000;

function reply(status: number, body: Record<string, unknown>) {
    if (status >= 400) console.error('[delete-account]', status, JSON.stringify(body));
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
    if (req.method !== 'POST') return reply(405, { error: 'POST only' });

    const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
    if (!token) return reply(401, { error: 'Sign in first' });

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return reply(401, { error: 'Sign in first' });

    const { data: paths, error: listError } = await admin.rpc('account_storage_paths', { uid: user.id });
    if (listError) return reply(500, { step: 'list', error: listError.message });

    const byBucket = new Map<string, string[]>();
    for (const p of (paths ?? []) as { bucket_id: string; name: string }[]) {
        byBucket.set(p.bucket_id, [...(byBucket.get(p.bucket_id) ?? []), p.name]);
    }
    let files = 0;
    for (const [bucket, names] of byBucket) {
        for (let i = 0; i < names.length; i += BATCH) {
            const { error } = await admin.storage.from(bucket).remove(names.slice(i, i + BATCH));
            if (error) return reply(500, { step: 'files', bucket, error: error.message });
            files += Math.min(BATCH, names.length - i);
        }
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) return reply(500, { step: 'user', error: deleteError.message });

    console.log('[delete-account] deleted', user.id, 'with', files, 'files');
    return reply(200, { deleted: user.id, files });
});
