// components/event/game.ts
//
// The icon for each game type, as on the game-type cards of New event — 1
// (Figma 58:691) and the rows of the event switcher (59:1018).

import type { IconName } from '@/components/cs/icon';
import type { GameType } from '@/services/events';

export const GAME_ICON: Record<GameType, IconName> = {
    tournament: 'trophy',
    cash: 'banknote',
    home: 'home-game',
};
