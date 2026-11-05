'use server';

// Adds an email to public.waitlist in the Chip Story App Supabase project
// (supabase/app/migrations/20261103211152_waitlist.sql). The table has row-level
// security on and no policies, so only this server, with the service-role key,
// can write it. A plain PostgREST call keeps the Supabase client out of the
// marketing site.

export type WaitlistState = { status: 'idle' | 'joined' | 'error'; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Signing up twice is not an error: the second insert is ignored. */
export async function joinWaitlist(_previous: WaitlistState, formData: FormData): Promise<WaitlistState> {
    // A field people can't see: only bots fill it in. Pretend it worked.
    if (formData.get('website')) return { status: 'joined', message: 'You’re on the list.' };

    const email = String(formData.get('email') ?? '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 320) {
        return { status: 'error', message: 'That doesn’t look like an email address.' };
    }

    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
        console.error('waitlist: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');
        return { status: 'error', message: 'Something went wrong. Please try again.' };
    }

    const source = String(formData.get('source') ?? 'landing').slice(0, 40);
    const res = await fetch(`${url}/rest/v1/waitlist?on_conflict=email`, {
        method: 'POST',
        headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=ignore-duplicates,return=minimal',
        },
        body: JSON.stringify({ email, source }),
        cache: 'no-store',
    });
    if (!res.ok) {
        console.error('waitlist insert failed', res.status, await res.text().catch(() => ''));
        return { status: 'error', message: 'Something went wrong. Please try again.' };
    }
    return { status: 'joined', message: 'You’re on the list. We’ll email you when PokerCreator.ai launches.' };
}
