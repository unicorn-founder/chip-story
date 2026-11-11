'use server';

// Stores a message from the support page's contact form in
// public.support_messages in the Chip Story App Supabase project
// (supabase/app/migrations/20261111120000_support_messages.sql). Same shape as
// the waitlist: row-level security on with no policies, written with the
// service-role key over plain PostgREST.

export type SupportState = { status: 'idle' | 'sent' | 'error'; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SENT = 'Message sent! We’ll get back to you within 24 hours.';

export async function sendSupportMessage(_previous: SupportState, formData: FormData): Promise<SupportState> {
    // A field people can't see: only bots fill it in. Pretend it worked.
    if (formData.get('website')) return { status: 'sent', message: SENT };

    const name = String(formData.get('name') ?? '').trim();
    const email = String(formData.get('email') ?? '').trim().toLowerCase();
    const message = String(formData.get('message') ?? '').trim();
    if (!name || name.length > 200) return { status: 'error', message: 'Please tell us your name.' };
    if (!EMAIL.test(email) || email.length > 320) {
        return { status: 'error', message: 'That doesn’t look like an email address.' };
    }
    if (!message) return { status: 'error', message: 'Please write a message.' };
    if (message.length > 5000) return { status: 'error', message: 'Please keep your message under 5,000 characters.' };

    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
        console.error('support: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');
        return { status: 'error', message: 'Something went wrong. Please email us instead.' };
    }

    const res = await fetch(`${url}/rest/v1/support_messages`, {
        method: 'POST',
        headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
        },
        body: JSON.stringify({ name, email, message }),
        cache: 'no-store',
    });
    if (!res.ok) {
        console.error('support message insert failed', res.status, await res.text().catch(() => ''));
        return { status: 'error', message: 'Something went wrong. Please email us instead.' };
    }
    return { status: 'sent', message: SENT };
}
