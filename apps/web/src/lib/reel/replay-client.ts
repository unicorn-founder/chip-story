// src/lib/reel/replay-client.ts
//
// The browser's side of "Tell the hand": the backend reads the player's words
// into a ToldHand (hand/replay, one Ask message), lib/reel/replay.ts plays it.

import { callBackend } from '@/lib/backend';
import { isTold } from './replay-doc';
import type { Coach, CoachStreet, ToldHand } from './replay';

/** Throws BackendCallError (its message is the one to show, a limit's included). */
export async function readTold(text: string): Promise<{ told: ToldHand; reply: string }> {
    const res = await callBackend<{ told: unknown; reply: string }>('hand/replay', { text, lang: typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'en' });
    if (!isTold(res.told)) throw new Error('The hand didn’t come back right. Try again.');
    return { told: res.told, reply: res.reply ?? '' };
}

/** The coach's review of the hand: a note per street, numbers worked out on the server. Throws BackendCallError. */
export async function coachTold(told: ToldHand): Promise<Coach> {
    const res = await callBackend<{ streets: CoachStreet[]; lesson: string }>('hand/coach', { told, lang: typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'en' });
    if (!Array.isArray(res.streets)) throw new Error('The review didn’t come back right. Try again.');
    return { streets: res.streets, lesson: res.lesson ?? '', at: new Date().toISOString() };
}
