// src/lib/mixpanel-server.ts
//
// The web's few events for Mixpanel, from the server: what only the web sees
// (a sign-in through its auth routes). Everything that goes through the
// backend (reads, exports, Ask, drawings, styles, limits) the backend sends
// itself (apps/backend/src/app/lib/mixpanel.ts), with platform 'web'.
//
// Project "Chips Story", the phone app's: distinct_id is the Supabase user id,
// the id the app identifies with, so web and phone land on one profile. Unlike
// the Vercel events (lib/analytics.ts) this one carries the user id; the
// privacy policy says so. Plain HTTP to the EU endpoint, no SDK, ip=0 so the
// server's address isn't taken for the user's location. MIXPANEL_TOKEN unset:
// nothing is sent. after() keeps the function alive until it's sent.

import 'server-only';
import { after } from 'next/server';

const ENDPOINT = 'https://api-eu.mixpanel.com/track?ip=0&verbose=1';

export function trackMixpanel(userId: string, event: string, props: Record<string, string | number | boolean | null | undefined>) {
    const token = process.env.MIXPANEL_TOKEN?.trim();
    if (!token) return;
    const properties = { ...props, token, distinct_id: userId, time: Date.now(), $insert_id: crypto.randomUUID(), source: 'web' };
    const sent = fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify([{ event, properties }]),
        signal: AbortSignal.timeout(3_000),
    })
        .then(async (res) => {
            const answer = (await res.json().catch(() => null)) as { status?: number; error?: string } | null;
            if (!res.ok || answer?.status !== 1) console.error('[mixpanel]', event, res.status, answer?.error ?? '');
        })
        .catch((e: unknown) => console.error('[mixpanel]', event, e instanceof Error ? e.message : e));
    after(() => sent);
}
