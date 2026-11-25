// lib/replay/example.ts
//
// The hand "Try an example" fills in on Tell a hand, as the web studio's
// (apps/web lib/demo.ts DEMO_TOLD): the read of its text, so the example
// builds a replay without asking the backend.

import type { ToldHand } from '@/lib/replay/web/replay';

export const EXAMPLE_TOLD: ToldHand = {
    text: 'Tournament, blinds 500/1000/1000. HJ opens 2bb at 30bb effective and I call 66 in the BB. Flop 762 rainbow, I check, HJ bets 50% pot, I call. Turn 8, I check, HJ bets 6bb and I call. River 9, HJ jams and I call. He shows J10.',
    game: 'tournament', tableSize: null, blinds: { sb: 500, bb: 1000, ante: 1000 }, effectiveBb: 30,
    hero: { position: 'BB', cards: '66', stackBb: null },
    villains: [{ position: 'HJ', name: null, stackBb: null, cards: 'JT' }],
    preflop: [{ who: 'HJ', move: 'raise', size: { kind: 'bb', value: 2 } }, { who: 'hero', move: 'call' }],
    flop: { cards: '762', texture: 'rainbow', actions: [{ who: 'hero', move: 'check' }, { who: 'HJ', move: 'bet', size: { kind: 'pot', value: 0.5 } }, { who: 'hero', move: 'call' }] },
    turn: { card: '8', actions: [{ who: 'hero', move: 'check' }, { who: 'HJ', move: 'bet', size: { kind: 'bb', value: 6 } }, { who: 'hero', move: 'call' }] },
    river: { card: '9', actions: [{ who: 'HJ', move: 'allin' }, { who: 'hero', move: 'call' }] },
};
