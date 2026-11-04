// lib/hand/routes.ts
//
// Routes of the hand reel flow. Typed as Href by hand: typed routes are
// generated when Metro runs, and these files are newer than the last run.
// Open the flow with `router.push(HAND_REEL_ROUTE)`.

import type { Href } from 'expo-router';
import { problemSlots, type HandDraft } from '@/lib/hand/store';

export const HAND_ROUTES = {
    pick: '/hand/pick' as Href,
    record: '/hand/record' as Href,
    reading: '/hand/reading' as Href,
    fix: '/hand/fix' as Href,
    players: '/hand/players' as Href,
    betting: '/hand/betting' as Href,
    editor: '/hand/editor' as Href,
};

/** Entry point for the Capture sheet's "Make a hand reel" and Studio's "Hand reel" template. */
export const HAND_REEL_ROUTE = HAND_ROUTES.pick;

/** Where the flow goes once the cards are read: fix-up, players (a bet hand) or the editor. */
export function nextAfterCards(d: HandDraft): Href {
    if (problemSlots(d).length) return HAND_ROUTES.fix;
    return afterCardsFixed(d);
}

export function afterCardsFixed(d: HandDraft): Href {
    return d.kind === 'betting' && d.actions.length === 0 ? HAND_ROUTES.players : HAND_ROUTES.editor;
}
