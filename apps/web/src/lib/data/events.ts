// src/lib/data/events.ts
//
// Tournaments (events) for the pages, through the user's session, or the demo
// fixtures in demo mode. The queries and rules are in lib/events.ts.

import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { DEMO_EVENTS, isDemo } from '@/lib/demo';
import { fetchEvent, fetchEventsWithSnapshots, type EventWithSnapshots } from '@/lib/events';

export async function listEvents(): Promise<EventWithSnapshots[]> {
    if (isDemo()) return DEMO_EVENTS;
    return fetchEventsWithSnapshots(await createClient());
}

export async function getEvent(id: string): Promise<EventWithSnapshots | null> {
    if (isDemo()) return DEMO_EVENTS.find((e) => e.id === id) ?? null;
    return fetchEvent(await createClient(), id).catch(() => null);
}
