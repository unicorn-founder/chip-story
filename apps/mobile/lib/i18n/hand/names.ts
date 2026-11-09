// lib/i18n/hand/names.ts — a seat's name as the hand screens show it.
//
// A draft stores its default names in English ('Opponent', 'Player 3'; see
// lib/hand/store.ts), and the code compares them, so they stay English there
// and are put into the app's language here, where a screen shows one. A name
// the user typed shows as typed.

import { t } from '../index';

export function playerName(name: string): string {
    if (name === 'Opponent') return t.hand.opponent;
    const n = /^Player (\d+)$/.exec(name);
    return n ? t.hand.playerN(Number(n[1])) : name;
}
