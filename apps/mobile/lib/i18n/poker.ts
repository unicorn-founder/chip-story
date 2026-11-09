// lib/i18n/poker.ts
//
// The poker words a reel shows and the screens repeat, in each language as
// players there say them, not as a dictionary would. German, Italian and
// Brazilian players keep most English action words (Check, Call, Fold, All-in);
// French players say Parole, Suit, Tapis; Spanish players mix the two
// ("check", "paga", "sube"). BAD BEAT and COOLER stay English everywhere.
//
// The code keeps its English names (hand.ts labels a seat 'Fold', equity.ts
// names a hand 'Full house', a stamp is 'bad-beat') and asks here at the
// moment it shows one, so comparisons in the code never see a translation.

import type { HAND_NAMES } from '@/lib/hand/equity';
import type { StampKind } from '@/lib/hand/store';
import { lang, live, t } from './index';
import type { Lang } from './types';

export type HandName = (typeof HAND_NAMES)[number];

export interface PokerWords {
    fold: string;
    check: string;
    call: string;
    /** Followed by the amount: "Bet 4,000". */
    bet: string;
    /** Followed by the amount: "Raise to 12,000". */
    raiseTo: string;
    allIn: string;
    /** A seat that lost its whole stack. */
    eliminated: string;
    /** A pot split between the players. */
    chop: string;
    pot: string;
    /** The creator's own seat on the overlay. */
    you: string;
    preflop: string;
    flop: string;
    turn: string;
    river: string;
    hands: Record<HandName, string>;
    /** The result stamp; 'none' is the editor's label for no stamp. */
    stamps: Record<StampKind, string>;
}

const WORDS: Record<Lang, PokerWords> = {
    en: {
        fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raiseTo: 'Raise to', allIn: 'All-in',
        eliminated: 'Eliminated', chop: 'Chop', pot: 'Pot', you: 'You',
        preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River',
        hands: {
            'High card': 'High card', 'One pair': 'One pair', 'Two pair': 'Two pair', 'Three of a kind': 'Three of a kind',
            'Straight': 'Straight', 'Flush': 'Flush', 'Full house': 'Full house', 'Four of a kind': 'Four of a kind',
            'Straight flush': 'Straight flush',
        },
        stamps: {
            'none': 'None', 'win': 'WIN', 'eliminated': 'ELIMINATED', 'win-eliminated': 'WIN + ELIMINATED',
            'doubled': 'DOUBLED UP', 'bad-beat': 'BAD BEAT', 'cooler': 'COOLER',
        },
    },
    de: {
        fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raiseTo: 'Raise auf', allIn: 'All-in',
        eliminated: 'Ausgeschieden', chop: 'Split', pot: 'Pot', you: 'Du',
        preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River',
        hands: {
            'High card': 'Höchste Karte', 'One pair': 'Ein Paar', 'Two pair': 'Zwei Paare', 'Three of a kind': 'Drilling',
            'Straight': 'Straße', 'Flush': 'Flush', 'Full house': 'Full House', 'Four of a kind': 'Vierling',
            'Straight flush': 'Straight Flush',
        },
        stamps: {
            'none': 'Keiner', 'win': 'SIEG', 'eliminated': 'AUSGESCHIEDEN', 'win-eliminated': 'SIEG + RAUSGEWORFEN',
            'doubled': 'VERDOPPELT', 'bad-beat': 'BAD BEAT', 'cooler': 'COOLER',
        },
    },
    es: {
        fold: 'Fold', check: 'Check', call: 'Paga', bet: 'Apuesta', raiseTo: 'Sube a', allIn: 'All-in',
        eliminated: 'Eliminado', chop: 'Reparto', pot: 'Bote', you: 'Tú',
        preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River',
        hands: {
            'High card': 'Carta alta', 'One pair': 'Pareja', 'Two pair': 'Doble pareja', 'Three of a kind': 'Trío',
            'Straight': 'Escalera', 'Flush': 'Color', 'Full house': 'Full', 'Four of a kind': 'Póker',
            'Straight flush': 'Escalera de color',
        },
        stamps: {
            'none': 'Ninguno', 'win': 'VICTORIA', 'eliminated': 'ELIMINADO', 'win-eliminated': 'VICTORIA + ELIMINADO',
            'doubled': 'DOBLADO', 'bad-beat': 'BAD BEAT', 'cooler': 'COOLER',
        },
    },
    it: {
        fold: 'Fold', check: 'Check', call: 'Call', bet: 'Punta', raiseTo: 'Rilancia a', allIn: 'All-in',
        eliminated: 'Eliminato', chop: 'Split', pot: 'Piatto', you: 'Tu',
        preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River',
        hands: {
            'High card': 'Carta alta', 'One pair': 'Coppia', 'Two pair': 'Doppia coppia', 'Three of a kind': 'Tris',
            'Straight': 'Scala', 'Flush': 'Colore', 'Full house': 'Full', 'Four of a kind': 'Poker',
            'Straight flush': 'Scala colore',
        },
        stamps: {
            'none': 'Nessuno', 'win': 'VITTORIA', 'eliminated': 'ELIMINATO', 'win-eliminated': 'VITTORIA + ELIMINATO',
            'doubled': 'RADDOPPIATO', 'bad-beat': 'BAD BEAT', 'cooler': 'COOLER',
        },
    },
    fr: {
        fold: 'Couché', check: 'Parole', call: 'Suit', bet: 'Mise', raiseTo: 'Relance à', allIn: 'Tapis',
        eliminated: 'Éliminé', chop: 'Partage', pot: 'Pot', you: 'Toi',
        preflop: 'Préflop', flop: 'Flop', turn: 'Turn', river: 'River',
        hands: {
            'High card': 'Carte haute', 'One pair': 'Paire', 'Two pair': 'Double paire', 'Three of a kind': 'Brelan',
            'Straight': 'Quinte', 'Flush': 'Couleur', 'Full house': 'Full', 'Four of a kind': 'Carré',
            'Straight flush': 'Quinte flush',
        },
        stamps: {
            'none': 'Aucun', 'win': 'VICTOIRE', 'eliminated': 'ÉLIMINÉ', 'win-eliminated': 'VICTOIRE + ÉLIMINÉ',
            'doubled': 'DOUBLÉ', 'bad-beat': 'BAD BEAT', 'cooler': 'COOLER',
        },
    },
    pt: {
        fold: 'Fold', check: 'Check', call: 'Paga', bet: 'Aposta', raiseTo: 'Aumenta para', allIn: 'All-in',
        eliminated: 'Eliminado', chop: 'Dividido', pot: 'Pote', you: 'Você',
        preflop: 'Pré-flop', flop: 'Flop', turn: 'Turn', river: 'River',
        hands: {
            'High card': 'Carta alta', 'One pair': 'Par', 'Two pair': 'Dois pares', 'Three of a kind': 'Trinca',
            'Straight': 'Sequência', 'Flush': 'Flush', 'Full house': 'Full house', 'Four of a kind': 'Quadra',
            'Straight flush': 'Straight flush',
        },
        stamps: {
            'none': 'Nenhum', 'win': 'VITÓRIA', 'eliminated': 'ELIMINADO', 'win-eliminated': 'VITÓRIA + ELIMINADO',
            'doubled': 'DOBROU', 'bad-beat': 'BAD BEAT', 'cooler': 'COOLER',
        },
    },
};

/** The poker words in the app's current language (read live, so a switch in Profile reaches them). */
export const poker: PokerWords = live(() => WORDS[lang]);

/** The poker words in one language, for a reel made in another than the app's. */
export function pokerIn(l: Lang): PokerWords {
    return WORDS[l];
}

/**
 * A seat's label from lib/hand/hand.ts ("Fold", "All-in", "Bet 4,000",
 * "Raise to 12,000", "7M to call", "Eliminated", "Chop", "+8,000") as the
 * app's language shows it. Amounts and anything it does not know pass through
 * as they are.
 */
export function actionLabel(label: string, words: PokerWords = poker): string {
    const exact: Record<string, string> = {
        'Fold': words.fold, 'Check': words.check, 'Call': words.call, 'All-in': words.allIn,
        'Eliminated': words.eliminated, 'Chop': words.chop,
    };
    if (exact[label]) return exact[label];
    if (label.startsWith('Raise to ')) return `${words.raiseTo} ${label.slice('Raise to '.length)}`;
    if (label.startsWith('Bet ')) return `${words.bet} ${label.slice('Bet '.length)}`;
    if (label.endsWith(' to call')) return t.reel.overlay.toCall(label.slice(0, -' to call'.length));
    return label;
}

/** A hand name from lib/hand/equity.ts ("Full house") in the app's language. */
export function handName(name: string, words: PokerWords = poker): string {
    return words.hands[name as HandName] ?? name;
}
