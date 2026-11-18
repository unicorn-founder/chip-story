// app/lib/mixpanel.ts
//
// Product events for Mixpanel, sent from the server: what both clients do
// through the backend (hand reads, exports, Ask, drawings, styles, limits;
// app/lib/usage.ts sends them). Project "Chips Story", the one the phone app
// tracks into. distinct_id is the Supabase user id, the id the app identifies
// with, so these land on the same profile as the app's own events, and
// `platform` says which client asked (app/lib/plan.ts clientOf).
//
// Plain HTTP to the EU endpoint the app uses too, no SDK, and ip=0 so Vercel's
// address isn't taken for the user's location. MIXPANEL_TOKEN unset: nothing
// is sent. A failed send is logged and dropped; analytics never fails a request.

import { after } from 'next/server';
import { randomUUID } from 'node:crypto';

const ENDPOINT = 'https://api-eu.mixpanel.com/track?ip=0&verbose=1';
const TIMEOUT_MS = 3_000;

export type EventProps = Record<string, string | number | boolean | null | undefined>;

/** Sends one event and waits for Mixpanel's answer. Never throws. */
export async function sendEvent(userId: string, event: string, props: EventProps = {}): Promise<void> {
    const token = process.env.MIXPANEL_TOKEN?.trim();
    if (!token) return;
    const properties = { ...props, token, distinct_id: userId, time: Date.now(), $insert_id: randomUUID(), source: 'backend' };
    try {
        const res = await fetch(ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify([{ event, properties }]),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const answer = (await res.json().catch(() => null)) as { status?: number; error?: string } | null;
        if (!res.ok || answer?.status !== 1) console.error('[mixpanel]', event, res.status, answer?.error ?? '');
    } catch (e) {
        console.error('[mixpanel]', event, e instanceof Error ? e.message : e);
    }
}

/** Sends one event once the response is done (after()), or right away outside a request. */
export function track(userId: string, event: string, props?: EventProps): void {
    try {
        after(() => sendEvent(userId, event, props));
    } catch {
        void sendEvent(userId, event, props);
    }
}
