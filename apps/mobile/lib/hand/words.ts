// lib/hand/words.ts
//
// The words a reel writes for itself — hooks and key-moment captions — in the
// app's language (lib/i18n): English, German, Spanish, Italian, French or
// Brazilian Portuguese, as players there caption their hands. Felix's own
// reels read "Zehner gegen Ass-König" and "ASS AM FLOP!", and a caption in the
// viewer's slang is half the point. The poker words the overlays draw
// (actions, streets, stamps) are lib/i18n/poker.ts; these agree with its hand
// names.

import type { CardCode } from '@/lib/hand/cards';
import { lang as appLang, type Lang } from '@/lib/i18n';

export type ReelLang = Lang;

/** The language the reel's words are written in: the app's. */
export function reelLang(): ReelLang {
    return appLang;
}

type Board = 'flop' | 'turn' | 'river';

/** Each rank as one card and as a pair, capitalised: the pair is the plural ("Tens", "Zehner", "Dieces"). */
const RANKS: Record<ReelLang, Record<string, [one: string, pair: string]>> = {
    en: {
        A: ['Ace', 'Aces'], K: ['King', 'Kings'], Q: ['Queen', 'Queens'], J: ['Jack', 'Jacks'], T: ['Ten', 'Tens'],
        '9': ['Nine', 'Nines'], '8': ['Eight', 'Eights'], '7': ['Seven', 'Sevens'], '6': ['Six', 'Sixes'],
        '5': ['Five', 'Fives'], '4': ['Four', 'Fours'], '3': ['Three', 'Threes'], '2': ['Deuce', 'Deuces'],
    },
    de: {
        A: ['Ass', 'Asse'], K: ['König', 'Könige'], Q: ['Dame', 'Damen'], J: ['Bube', 'Buben'], T: ['Zehn', 'Zehner'],
        '9': ['Neun', 'Neuner'], '8': ['Acht', 'Achter'], '7': ['Sieben', 'Siebener'], '6': ['Sechs', 'Sechser'],
        '5': ['Fünf', 'Fünfer'], '4': ['Vier', 'Vierer'], '3': ['Drei', 'Dreier'], '2': ['Zwei', 'Zweier'],
    },
    es: {
        A: ['As', 'Ases'], K: ['Rey', 'Reyes'], Q: ['Reina', 'Reinas'], J: ['Jota', 'Jotas'], T: ['Diez', 'Dieces'],
        '9': ['Nueve', 'Nueves'], '8': ['Ocho', 'Ochos'], '7': ['Siete', 'Sietes'], '6': ['Seis', 'Seises'],
        '5': ['Cinco', 'Cincos'], '4': ['Cuatro', 'Cuatros'], '3': ['Tres', 'Treses'], '2': ['Dos', 'Doses'],
    },
    it: {
        A: ['Asso', 'Assi'], K: ['Re', 'Re'], Q: ['Donna', 'Donne'], J: ['Fante', 'Fanti'], T: ['Dieci', 'Dieci'],
        '9': ['Nove', 'Nove'], '8': ['Otto', 'Otto'], '7': ['Sette', 'Sette'], '6': ['Sei', 'Sei'],
        '5': ['Cinque', 'Cinque'], '4': ['Quattro', 'Quattro'], '3': ['Tre', 'Tre'], '2': ['Due', 'Due'],
    },
    fr: {
        A: ['As', 'As'], K: ['Roi', 'Rois'], Q: ['Dame', 'Dames'], J: ['Valet', 'Valets'], T: ['Dix', 'Dix'],
        '9': ['Neuf', 'Neuf'], '8': ['Huit', 'Huit'], '7': ['Sept', 'Sept'], '6': ['Six', 'Six'],
        '5': ['Cinq', 'Cinq'], '4': ['Quatre', 'Quatre'], '3': ['Trois', 'Trois'], '2': ['Deux', 'Deux'],
    },
    pt: {
        A: ['Ás', 'Ases'], K: ['Rei', 'Reis'], Q: ['Dama', 'Damas'], J: ['Valete', 'Valetes'], T: ['Dez', 'Dez'],
        '9': ['Nove', 'Noves'], '8': ['Oito', 'Oitos'], '7': ['Sete', 'Setes'], '6': ['Seis', 'Seis'],
        '5': ['Cinco', 'Cincos'], '4': ['Quatro', 'Quatros'], '3': ['Três', 'Três'], '2': ['Dois', 'Duques'],
    },
};

const ORDER = '23456789TJQKA';

/** "Ace", "Ass": one card's rank. */
export function rankWord(card: CardCode, lang: ReelLang): string {
    return RANKS[lang][card[0]][0];
}

const plural = (rank: string, lang: ReelLang) => RANKS[lang][rank][1].toLowerCase();

/**
 * A pocket pair in the middle of a sentence (capitalised where it starts one).
 * German and Spanish say the plural alone ("Zehner", "dieces"); Italian, French
 * and Portuguese, whose plurals are often the singular ("dieci", "dix", "dez"),
 * say the pair ("coppia di dieci").
 */
const POCKET: Record<ReelLang, (rank: string) => string> = {
    en: (r) => `pocket ${plural(r, 'en')}`,
    de: (r) => RANKS.de[r][1],
    es: (r) => plural(r, 'es'),
    it: (r) => `coppia di ${plural(r, 'it')}`,
    fr: (r) => (r === 'A' ? 'paire d’as' : `paire de ${plural(r, 'fr')}`),
    pt: (r) => `par de ${plural(r, 'pt')}`,
};

/**
 * Two hole cards the way players say them. English keeps the short form the
 * hooks always used ("pocket tens", "AK", "J10 suited"); the others name the
 * ranks, high card first ("Ass-König", "As-Rey", "Fante-Dieci suited"), and
 * the pair as above. "Suited" is what players say in every one of them.
 */
export function handWord(cards: (CardCode | null)[], lang: ReelLang): string | null {
    if (!cards[0] || !cards[1]) return null;
    const [a, b] = [cards[0][0], cards[1][0]];
    const suited = cards[0][1] === cards[1][1] ? ' suited' : '';
    if (a === b) return POCKET[lang](a);
    const [hi, lo] = ORDER.indexOf(a) > ORDER.indexOf(b) ? [a, b] : [b, a];
    if (lang === 'en') return `${hi === 'T' ? '10' : hi}${lo === 'T' ? '10' : lo}${suited}`;
    return `${RANKS[lang][hi][0]}-${RANKS[lang][lo][0]}${suited}`;
}

/**
 * Made hands worth a hook or a caption, by equity.ts's hand names: lib/i18n/poker.ts's
 * names, with English's article. One pair is no story.
 */
const MADE: Record<ReelLang, Record<string, string>> = {
    en: {
        'Two pair': 'Two pair', 'Three of a kind': 'Trips', 'Straight': 'A straight', 'Flush': 'A flush',
        'Full house': 'A full house', 'Four of a kind': 'Quads', 'Straight flush': 'A straight flush',
    },
    de: {
        'Two pair': 'Zwei Paare', 'Three of a kind': 'Drilling', 'Straight': 'Straße', 'Flush': 'Flush',
        'Full house': 'Full House', 'Four of a kind': 'Vierling', 'Straight flush': 'Straight Flush',
    },
    es: {
        'Two pair': 'Doble pareja', 'Three of a kind': 'Trío', 'Straight': 'Escalera', 'Flush': 'Color',
        'Full house': 'Full', 'Four of a kind': 'Póker', 'Straight flush': 'Escalera de color',
    },
    it: {
        'Two pair': 'Doppia coppia', 'Three of a kind': 'Tris', 'Straight': 'Scala', 'Flush': 'Colore',
        'Full house': 'Full', 'Four of a kind': 'Poker', 'Straight flush': 'Scala colore',
    },
    fr: {
        'Two pair': 'Double paire', 'Three of a kind': 'Brelan', 'Straight': 'Quinte', 'Flush': 'Couleur',
        'Full house': 'Full', 'Four of a kind': 'Carré', 'Straight flush': 'Quinte flush',
    },
    pt: {
        'Two pair': 'Dois pares', 'Three of a kind': 'Trinca', 'Straight': 'Sequência', 'Flush': 'Flush',
        'Full house': 'Full house', 'Four of a kind': 'Quadra', 'Straight flush': 'Straight flush',
    },
};

export function madeWord(handName: string | null | undefined, lang: ReelLang): string | null {
    return (handName && MADE[lang][handName]) || null;
}

/** "The river", with its article: French players say la turn and la river. */
const THE: Record<ReelLang, Record<Board, string>> = {
    en: { flop: 'the flop', turn: 'the turn', river: 'the river' },
    de: { flop: 'der Flop', turn: 'der Turn', river: 'der River' },
    es: { flop: 'el flop', turn: 'el turn', river: 'el river' },
    it: { flop: 'il flop', turn: 'il turn', river: 'il river' },
    fr: { flop: 'le flop', turn: 'la turn', river: 'la river' },
    pt: { flop: 'o flop', turn: 'o turn', river: 'o river' },
};

/** "On the river": what a card came on. */
const ON: Record<ReelLang, Record<Board, string>> = {
    en: { flop: 'on the flop', turn: 'on the turn', river: 'on the river' },
    de: { flop: 'am Flop', turn: 'am Turn', river: 'am River' },
    es: { flop: 'en el flop', turn: 'en el turn', river: 'en el river' },
    it: { flop: 'al flop', turn: 'al turn', river: 'al river' },
    fr: { flop: 'au flop', turn: 'à la turn', river: 'à la river' },
    pt: { flop: 'no flop', turn: 'no turn', river: 'no river' },
};

/** A pocket pair as the subject of a sentence, with its article: "Los dieces", "Gli assi", "As damas". */
const THE_PAIR: Record<'es' | 'it' | 'fr' | 'pt', (rank: string) => string> = {
    es: (r) => `${r === 'Q' || r === 'J' ? 'Las' : 'Los'} ${plural(r, 'es')}`,
    it: (r) => `${r === 'Q' ? 'Le' : r === 'A' || r === '8' ? 'Gli' : 'I'} ${plural(r, 'it')}`,
    fr: (r) => `Les ${plural(r, 'fr')}`,
    pt: (r) => `${r === 'Q' ? 'As' : 'Os'} ${plural(r, 'pt')}`,
};

/** French typography: a narrow no-break space before ! ? : ; and %. */
const NB = ' ';

export interface Phrases {
    vs: (a: string, b: string) => string;
    /** A comeback from `pct`, turned on a street: "25% … and then the river". */
    thenThe: (pct: number, street: Board) => string;
    dominated: string;
    downTo: (pct: number) => string;
    knowHow: (pct: number) => string;
    called: string;
    /** A street that turned it: "Ace on the flop!" */
    hit: (what: string, street: Board) => string;
    /** Ahead from the start and it stayed that way: "Tens hold!", "AK holds!" */
    hold: (cards: CardCode[]) => string;
    /** The card that took it away: "Ace on the river…" */
    beat: (what: string, street: Board) => string;
    /** A flop that turned it with no one card to name (a draw, two cards together). */
    whatAFlop: string;
    thatFlop: string;
}

const pair = (cards: CardCode[]) => cards[0][0] === cards[1][0];

/** Phrases, each a function of the words that fill it. They speak to the viewer, as captions do. */
export const PHRASES: Record<ReelLang, Phrases> = {
    en: {
        vs: (a, b) => `${a} vs ${b}`,
        thenThe: (pct, street) => `${pct}% … and then ${THE.en[street]}`,
        dominated: 'Dominated… until the flop',
        downTo: (pct) => `Down to ${pct}% and still won it`,
        knowHow: (pct) => `${pct}% to win. You know how this ends`,
        called: 'Would you have called?',
        hit: (what, street) => `${capitalise(what)} ${ON.en[street]}!`,
        hold: (cards) => (pair(cards) ? `${RANKS.en[cards[0][0]][1]} hold!` : `${handWord(cards, 'en')} holds!`),
        beat: (what, street) => `${capitalise(what)} ${ON.en[street]}…`,
        whatAFlop: 'What a flop!',
        thatFlop: 'That flop…',
    },
    de: {
        vs: (a, b) => `${a} gegen ${b}`,
        thenThe: (pct, street) => `${pct}% … und dann ${THE.de[street]}`,
        dominated: 'Dominiert… bis zum Flop',
        downTo: (pct) => `Nur noch ${pct}% und trotzdem gewonnen`,
        knowHow: (pct) => `${pct}% zum Sieg. Ihr wisst, wie das ausgeht`,
        called: 'Hättet ihr gecallt?',
        hit: (what, street) => `${capitalise(what)} ${ON.de[street]}!`,
        hold: (cards) => (pair(cards) ? `${RANKS.de[cards[0][0]][1]} halten!` : `${handWord(cards, 'de')} hält!`),
        beat: (what, street) => `${capitalise(what)} ${ON.de[street]}…`,
        whatAFlop: 'Was für ein Flop!',
        thatFlop: 'Dieser Flop…',
    },
    es: {
        vs: (a, b) => `${a} contra ${b}`,
        thenThe: (pct, street) => `${pct}% … y entonces llegó ${THE.es[street]}`,
        dominated: 'Dominado… hasta el flop',
        downTo: (pct) => `Solo un ${pct}% y aun así la gané`,
        knowHow: (pct) => `${pct}% para ganar. Ya sabes cómo termina`,
        called: '¿Habrías pagado?',
        hit: (what, street) => `¡${capitalise(what)} ${ON.es[street]}!`,
        hold: (cards) => (pair(cards) ? `¡${THE_PAIR.es(cards[0][0])} aguantan!` : `¡${handWord(cards, 'es')} aguanta!`),
        beat: (what, street) => `${capitalise(what)} ${ON.es[street]}…`,
        whatAFlop: '¡Qué flop!',
        thatFlop: 'Ese flop…',
    },
    it: {
        vs: (a, b) => `${a} contro ${b}`,
        thenThe: (pct, street) => `${pct}% … e poi ${THE.it[street]}`,
        dominated: 'Dominato… fino al flop',
        downTo: (pct) => `Solo ${pct}% e l’ho vinta lo stesso`,
        knowHow: (pct) => `${pct}% per vincere. Sapete già come finisce`,
        called: 'Avreste callato?',
        hit: (what, street) => `${capitalise(what)} ${ON.it[street]}!`,
        hold: (cards) => (pair(cards) ? `${THE_PAIR.it(cards[0][0])} reggono!` : `${handWord(cards, 'it')} regge!`),
        beat: (what, street) => `${capitalise(what)} ${ON.it[street]}…`,
        whatAFlop: 'Che flop!',
        thatFlop: 'Quel flop…',
    },
    fr: {
        vs: (a, b) => `${a} contre ${b}`,
        thenThe: (pct, street) => `${pct}${NB}% … et puis ${THE.fr[street]}`,
        dominated: 'Dominé… jusqu’au flop',
        downTo: (pct) => `Plus que ${pct}${NB}% et je l’ai gagnée quand même`,
        knowHow: (pct) => `${pct}${NB}% pour gagner. Tu sais comment ça finit`,
        called: `Tu aurais suivi${NB}?`,
        hit: (what, street) => `${capitalise(what)} ${ON.fr[street]}${NB}!`,
        hold: (cards) => (pair(cards) ? `${THE_PAIR.fr(cards[0][0])} tiennent${NB}!` : `${handWord(cards, 'fr')} tient${NB}!`),
        beat: (what, street) => `${capitalise(what)} ${ON.fr[street]}…`,
        whatAFlop: `Quel flop${NB}!`,
        thatFlop: 'Ce flop…',
    },
    pt: {
        vs: (a, b) => `${a} contra ${b}`,
        thenThe: (pct, street) => `${pct}% … e aí veio ${THE.pt[street]}`,
        dominated: 'Dominado… até o flop',
        downTo: (pct) => `Só ${pct}% e ganhei mesmo assim`,
        knowHow: (pct) => `${pct}% para ganhar. Você já sabe como termina`,
        called: 'Você pagaria?',
        hit: (what, street) => `${capitalise(what)} ${ON.pt[street]}!`,
        hold: (cards) => (pair(cards) ? `${THE_PAIR.pt(cards[0][0])} seguram!` : `${handWord(cards, 'pt')} segura!`),
        beat: (what, street) => `${capitalise(what)} ${ON.pt[street]}…`,
        whatAFlop: 'Que flop!',
        thatFlop: 'Esse flop…',
    },
};

function capitalise(s: string): string {
    return s ? s[0].toUpperCase() + s.slice(1) : s;
}
