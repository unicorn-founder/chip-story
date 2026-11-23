// lib/replay/routes.ts
//
// Routes of the table replay flow: Tell a hand → Check the hand → the replay.
// Typed as Href by hand, as lib/hand/routes.ts is (typed routes are generated
// when Metro runs).

import type { Href } from 'expo-router';

export const REPLAY_ROUTES = {
    tell: '/hand/tell' as Href,
    check: '/hand/told' as Href,
    replay: (id: string) => ({ pathname: '/replay/[id]', params: { id } }) as unknown as Href,
};

/** Tell a hand, onto an event's timeline when there is one. */
export const tellRoute = (event?: { id: string; name: string } | null): Href =>
    (event ? { pathname: '/hand/tell', params: { eventId: event.id, eventName: event.name } } : '/hand/tell') as unknown as Href;
