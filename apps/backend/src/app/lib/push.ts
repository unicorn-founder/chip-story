// app/lib/push.ts
//
// Push notifications to the mobile app, through Expo's push service: the app
// registers its Expo push token (table push_tokens on the Chip Story App
// project, via register_push_token), and the server sends to every token of a
// user. Used to say a hand reel's read is done while the app is suspended or
// closed, which the app can't do itself.
//
// Never throws: a missed notification is not worth failing anything over. A
// token Expo says is no longer registered (the app was deleted, notifications
// turned off) is removed. With push security on in the Expo project, set
// EXPO_ACCESS_TOKEN.

import { getSupabaseAdmin } from '@/app/lib/supabase';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const TIMEOUT_MS = 10_000;

export interface PushMessage {
    title: string;
    body: string;
    /** Handed to the app's tap handler as the notification's data. */
    data?: Record<string, unknown>;
}

interface Ticket { status: 'ok' | 'error'; message?: string; details?: { error?: string } }

/** Sends `message` to every device the user registered. Resolves to how many were accepted. */
export async function pushToUser(userId: string, message: PushMessage): Promise<number> {
    try {
        const admin = getSupabaseAdmin();
        const { data: rows, error } = await admin.from('push_tokens').select('token').eq('user_id', userId);
        if (error) { console.error('[push] could not read tokens', error.message); return 0; }
        const tokens = (rows ?? []).map((r) => r.token as string);
        if (!tokens.length) return 0;

        const res = await fetch(EXPO_PUSH_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
            },
            body: JSON.stringify(tokens.map((to) => ({ to, sound: 'default', ...message }))),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) { console.error('[push] Expo answered', res.status, (await res.text()).slice(0, 200)); return 0; }
        const tickets = ((await res.json()) as { data?: Ticket[] }).data ?? [];

        // Tickets come back in the order the messages went out.
        const gone = tokens.filter((_, i) => tickets[i]?.status === 'error' && tickets[i]?.details?.error === 'DeviceNotRegistered');
        if (gone.length) {
            const { error: delError } = await admin.from('push_tokens').delete().in('token', gone);
            if (delError) console.error('[push] could not remove stale tokens', delError.message);
        }
        tickets.forEach((t, i) => {
            if (t.status === 'error' && t.details?.error !== 'DeviceNotRegistered') console.error('[push] not sent to', tokens[i].slice(0, 24), t.message);
        });
        return tickets.filter((t) => t.status === 'ok').length;
    } catch (e) {
        console.error('[push]', e instanceof Error ? e.message : e);
        return 0;
    }
}
