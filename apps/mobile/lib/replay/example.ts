// lib/replay/example.ts
//
// The hand "Try an example" fills in on Tell a hand, as the web studio's
// (apps/web lib/demo.ts DEMO_TOLD): the read of its text, so the example
// builds a replay without asking the backend.

import type { ToldHand } from '@/lib/replay/web/replay';

export const EXAMPLE_TOLD: ToldHand = {
    text: 'Tournament hand: HJ opens at 15bb effective and I call 66 in the BB. Flop A72 rainbow, I check, HJ bets 3/4 pot, I call. Turn J, I check, HJ jams and I call. River is Q.',
    game: 'tournament', tableSize: null, blinds: { sb: null, bb: null, ante: null }, effectiveBb: 15,
    hero: { position: 'BB', cards: '66', stackBb: null },
    villains: [{ position: 'HJ', name: null, stackBb: null, cards: null }],
    preflop: [{ who: 'HJ', move: 'raise' }, { who: 'hero', move: 'call' }],
    flop: { cards: 'A72', texture: 'rainbow', actions: [{ who: 'hero', move: 'check' }, { who: 'HJ', move: 'bet', size: { kind: 'pot', value: 0.75 } }, { who: 'hero', move: 'call' }] },
    turn: { card: 'J', actions: [{ who: 'hero', move: 'check' }, { who: 'HJ', move: 'allin' }, { who: 'hero', move: 'call' }] },
    river: { card: 'Q', actions: [] },
};
