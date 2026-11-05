// lib/hand/live.ts
//
// Fills the draft from the user's live event, if there is one: the event name
// and location for the overlay, the big blind, and "my" stack from the latest
// update — Figma's "We filled them in from Live". Read-only use of
// services/events.ts; never overwrites what the user already typed.

import { fetchEventsWithSnapshots, latestSnapshot, pickLiveEvent } from '@/services/events';
import { updateHandDraft } from '@/lib/hand/store';

export async function prefillFromLive(id: string): Promise<void> {
    const live = pickLiveEvent(await fetchEventsWithSnapshots().catch(() => []));
    if (!live) return;
    const snap = latestSnapshot(live);
    const at = snap ? new Date(snap.created_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null;
    updateHandDraft((d) => ({
        ...d,
        event: d.event ?? { id: live.id, name: live.name, location: live.location, meStackAt: snap ? at : null },
        blinds: d.blinds.bigBlind || !snap?.big_blind ? d.blinds : {
            ...d.blinds,
            bigBlind: snap.big_blind,
            smallBlind: d.blinds.smallBlind ?? snap.big_blind / 2,
            fromLive: true,
        },
        players: d.players.map((p) => (p.me && p.stack === null && snap ? { ...p, stack: snap.total_value } : p)),
    }), id);
}
