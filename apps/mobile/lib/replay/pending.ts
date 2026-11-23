// lib/replay/pending.ts
//
// The hand on its way from Tell a hand (app/hand/tell.tsx) to Check the hand
// (app/hand/told.tsx): what was read from the words, and the event it goes on.
// Check the hand changes it as assumptions are changed, then makes the replay
// from it, or, opened from a replay's Edit hand, saves it back to that replay.

import { useSyncExternalStore } from 'react';
import type { ToldHand } from '@/lib/replay/web/replay';

export interface PendingHand {
    told: ToldHand;
    eventId: string | null;
    /** Editing this replay's hand rather than making a new one. */
    replayId?: string;
}

let pending: PendingHand | null = null;
const listeners = new Set<() => void>();

export function setPendingHand(p: PendingHand | null) {
    pending = p;
    listeners.forEach((fn) => fn());
}

export function usePendingHand(): PendingHand | null {
    return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => pending, () => pending);
}
