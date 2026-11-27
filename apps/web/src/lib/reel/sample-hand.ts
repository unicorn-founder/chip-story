// src/lib/reel/sample-hand.ts
//
// The sample hand: a real clip anyone can open as their first reel, with no
// clip of their own and no read spent (Figma "First reel with a sample hand",
// 401:6764; app/(studio)/sample-actions.ts makes each copy). Felix's "Down to
// 7% and still won it" — A♣3♣ vs A♦2♥, a three on the river at 7% — chosen
// 2026-11-27 to be shown to everyone.
//
// Its clip and poster sit once in the public chip-photos bucket under
// samples/ (copied there from his account's reel 175d00c4-…). The read below
// is that reel's, kept to what ReadResult describes; a copy starts from it the
// way a fresh read starts (hand.ts firstDoc), so nothing of his edit, style or
// handle comes along.

import type { ReadResult } from './types';

export const SAMPLE_HAND = {
    title: 'Down to 7% and still won it',
    /** In the public chip-photos bucket. */
    clip: 'samples/down-to-7.mp4',
    poster: 'samples/down-to-7-poster.jpg',
    duration: 23.566666666666666,
    read: {
        near: ['Ac', '3c'],
        far: ['Ad', '2h'],
        board: ['9s', '7d', '2c', 'Ts', '3d'],
        sure: { near: [true, true], far: [true, true], board: [true, true, true, true, true] },
        reveals: { flop: { t: 13.33, frame: 80 }, turn: { t: 17.33, frame: 104 }, river: { t: 20.33, frame: 122 } },
        startStreet: 'preflop',
        shown: { near: { t: 0, frame: 0 }, far: { t: 5.5, frame: 33 } },
        others: [],
        hero: true,
        flags: [],
        equity: {
            streets: [
                { street: 'preflop', near: 56, far: 44, others: [] },
                { street: 'flop', near: 19, far: 81, others: [] },
                { street: 'turn', near: 7, far: 93, others: [] },
                { street: 'river', near: 100, far: 0, others: [] },
            ],
            winner: 'near',
            nearHand: 'One pair',
            farHand: 'One pair',
        },
    } satisfies ReadResult as ReadResult,
};

/** A file in the public chip-photos bucket, by its path there. */
export function publicStorageUrl(path: string): string {
    return `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')}/storage/v1/object/public/chip-photos/${path}`;
}
