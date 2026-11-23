// lib/replay/pending.ts
//
// The hand on its way from Tell a hand (app/hand/tell.tsx) to Check the hand
// (app/hand/told.tsx): what was read from the words, and the event it goes on.
// Check the hand changes it as assumptions are changed, then makes a replay
// draft from it and opens the editor, or, opened from the editor's Hand tool,
// saves it back onto that replay draft.

import { useSyncExternalStore } from 'react';
import type { ToldHand } from '@/lib/replay/web/replay';
import type { HandDraft } from '@/lib/hand/store';

export interface PendingHand {
    told: ToldHand;
    /** The event it goes on, as a draft names it. */
    event: HandDraft['event'];
    /** Editing this replay draft's hand rather than making a new one. */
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
