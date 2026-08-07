'use server';

// app/portal/actions.ts
//
// Server actions for the portal. Everything here runs through the *user's*
// Supabase session, so the RLS policies from the api_portal migration are what
// authorise each write — these actions add convenience, not privilege.
//
// The one thing that genuinely must happen server-side is key generation: the
// plaintext secret is created here, hashed here, and returned to the browser
// exactly once in the action's result. It is never stored anywhere we can read
// it back.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createPortalServerClient } from '@/lib/supabase-portal';
import { generateApiKey, type ApiKeyEnvironment } from '@/lib/api-keys';

export interface ActionResult {
    ok: boolean;
    error?: string;
}

export interface CreateKeyResult extends ActionResult {
    /** Present only on success, and only in this one response. */
    plaintext?: string;
    name?: string;
}

function slugify(name: string): string {
    const base = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
    return base || 'org';
}

export async function createOrganization(
    _prev: ActionResult | null,
    formData: FormData
): Promise<ActionResult> {
    const name = String(formData.get('name') ?? '').trim();
    if (name.length < 2) return { ok: false, error: 'Enter a company name.' };
    if (name.length > 120) return { ok: false, error: 'That name is too long.' };

    const supabase = await createPortalServerClient();

    // Slug collisions are plausible ("Acme"), so retry with a suffix rather
    // than making the user think of a unique name themselves.
    const base = slugify(name);
    for (let attempt = 0; attempt < 5; attempt++) {
        const slug = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
        const { error } = await supabase.rpc('api_create_org', { p_name: name, p_slug: slug });
        if (!error) {
            revalidatePath('/', 'layout');
            redirect('/');
        }
        // 23505 = unique_violation on the slug; anything else is a real failure.
        if (error.code !== '23505') {
            console.error('[portal] api_create_org failed', error);
            return { ok: false, error: 'Could not create the organization. Try again.' };
        }
    }
    return { ok: false, error: 'Could not find an available slug. Try a different name.' };
}

export async function createApiKey(
    _prev: CreateKeyResult | null,
    formData: FormData
): Promise<CreateKeyResult> {
    const orgId = String(formData.get('orgId') ?? '');
    const name = String(formData.get('name') ?? '').trim();
    const envRaw = String(formData.get('environment') ?? 'live');
    const environment: ApiKeyEnvironment = envRaw === 'test' ? 'test' : 'live';

    if (!orgId) return { ok: false, error: 'Missing organization.' };
    if (name.length < 1) return { ok: false, error: 'Give the key a name.' };
    if (name.length > 80) return { ok: false, error: 'That name is too long.' };

    const supabase = await createPortalServerClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'Your session expired. Sign in again.' };

    const key = generateApiKey(environment);

    const { error } = await supabase.from('api_keys').insert({
        org_id: orgId,
        name,
        key_hash: key.keyHash,
        prefix: key.prefix,
        last_four: key.lastFour,
        environment: key.environment,
        created_by: user.id,
    });

    if (error) {
        // RLS rejects the insert for non-admins; surface that plainly rather
        // than as a generic failure.
        console.error('[portal] key insert failed', error);
        return {
            ok: false,
            error:
                error.code === '42501'
                    ? 'You need the owner or admin role to create keys.'
                    : 'Could not create the key. Try again.',
        };
    }

    revalidatePath('/keys');
    return { ok: true, plaintext: key.plaintext, name };
}

export async function revokeApiKey(
    _prev: ActionResult | null,
    formData: FormData
): Promise<ActionResult> {
    const keyId = String(formData.get('keyId') ?? '');
    if (!keyId) return { ok: false, error: 'Missing key.' };

    const supabase = await createPortalServerClient();
    const { error } = await supabase
        .from('api_keys')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', keyId)
        .is('revoked_at', null);

    if (error) {
        console.error('[portal] key revoke failed', error);
        return {
            ok: false,
            error:
                error.code === '42501'
                    ? 'You need the owner or admin role to revoke keys.'
                    : 'Could not revoke the key. Try again.',
        };
    }

    revalidatePath('/keys');
    return { ok: true };
}

export async function signOut(): Promise<void> {
    const supabase = await createPortalServerClient();
    await supabase.auth.signOut();
    redirect('/login');
}
