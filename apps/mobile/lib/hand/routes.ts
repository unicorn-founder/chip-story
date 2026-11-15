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
    review: '/hand/review' as Href,
    fix: '/hand/fix' as Href,
    editor: '/hand/editor' as Href,
};

/** Entry point for the Add sheet's "Hand reel" tile. */
export const HAND_REEL_ROUTE = HAND_ROUTES.pick;

/** Where the flow goes once the cards are read: fix-up, or the editor. */
export function nextAfterCards(d: HandDraft): Href {
    if (problemSlots(d).length) return HAND_ROUTES.fix;
    return afterCardsFixed();
}

/** Straight to the editor: stacks, blinds and the betting are its Action tool
 *  (components/hand/hand-sheet), never steps in the way of a first reel. */
export function afterCardsFixed(): Href {
    return HAND_ROUTES.editor;
}
