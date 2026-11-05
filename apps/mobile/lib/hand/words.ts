// lib/hand/words.ts
//
// The words a reel writes for itself — hooks and key-moment captions — in the
// phone's language: German on a German phone, English everywhere else. Felix's
// own reels read "Zehner gegen Ass-König" and "ASS AM FLOP!", and a caption
// in the viewer's slang is half the point. The app's own screens stay English.

import type { CardCode } from '@/lib/hand/cards';

export type ReelLang = 'en' | 'de';

/** The phone's language, as far as the reel's words go. */
export function reelLang(): ReelLang {
    try {
        const locale = Intl.DateTimeFormat().resolvedOptions().locale ?? '';
        return /^de\b/i.test(locale) ? 'de' : 'en';
    } catch {
        return 'en';
    }
}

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
};

const ORDER = '23456789TJQKA';

/** "Ace", "Ass": one card's rank. */
export function rankWord(card: CardCode, lang: ReelLang): string {
    return RANKS[lang][card[0]][0];
}

/**
 * Two hole cards the way players say them. English keeps the short form the
 * hooks always used ("pocket tens", "AK", "J10 suited"); German says
 * "Zehner", "Ass-König", "Bube-Zehn suited".
 */
export function handWord(cards: (CardCode | null)[], lang: ReelLang): string | null {
    if (!cards[0] || !cards[1]) return null;
    const [a, b] = [cards[0][0], cards[1][0]];
    const suited = cards[0][1] === cards[1][1] ? ' suited' : '';
    if (a === b) return lang === 'de' ? RANKS.de[a][1] : `pocket ${RANKS.en[a][1].toLowerCase()}`;
    const [hi, lo] = ORDER.indexOf(a) > ORDER.indexOf(b) ? [a, b] : [b, a];
    if (lang === 'de') return `${RANKS.de[hi][0]}-${RANKS.de[lo][0]}${suited}`;
    return `${hi === 'T' ? '10' : hi}${lo === 'T' ? '10' : lo}${suited}`;
}

/** Made hands worth a hook or a caption, by equity.ts's hand names. One pair is no story. */
const MADE: Record<ReelLang, Record<string, string>> = {
    en: {
        'Two pair': 'Two pair', 'Three of a kind': 'Trips', 'Straight': 'A straight', 'Flush': 'A flush',
        'Full house': 'A full house', 'Four of a kind': 'Quads', 'Straight flush': 'A straight flush',
    },
    de: {
        'Two pair': 'Zwei Paare', 'Three of a kind': 'Drilling', 'Straight': 'Straße', 'Flush': 'Flush',
        'Full house': 'Full House', 'Four of a kind': 'Vierling', 'Straight flush': 'Straight Flush',
    },
};

export function madeWord(handName: string | null | undefined, lang: ReelLang): string | null {
    return (handName && MADE[lang][handName]) || null;
}

const STREET: Record<ReelLang, Record<'flop' | 'turn' | 'river', string>> = {
    en: { flop: 'flop', turn: 'turn', river: 'river' },
    de: { flop: 'Flop', turn: 'Turn', river: 'River' },
};

/** Phrases, each a function of the words that fill it. */
export const PHRASES = {
    en: {
        vs: (a: string, b: string) => `${a} vs ${b}`,
        thenThe: (pct: number, street: 'flop' | 'turn' | 'river') => `${pct}% … and then the ${STREET.en[street]}`,
        dominated: 'Dominated… until the flop',
        downTo: (pct: number) => `Down to ${pct}% and still won it`,
        knowHow: (pct: number) => `${pct}% to win. You know how this ends`,
        called: 'Would you have called?',
        /** A street that turned it: "Ace on the flop!" */
        hit: (what: string, street: 'flop' | 'turn' | 'river') => `${capitalise(what)} on the ${STREET.en[street]}!`,
        /** Ahead from the start and it stayed that way: "Tens hold!", "AK holds!" */
        hold: (cards: CardCode[]) => (cards[0][0] === cards[1][0] ? `${RANKS.en[cards[0][0]][1]} hold!` : `${handWord(cards, 'en')} holds!`),
        /** The card that took it away: "Ace on the river…" */
        beat: (what: string, street: 'flop' | 'turn' | 'river') => `${capitalise(what)} on the ${STREET.en[street]}…`,
        /** A flop that turned it with no one card to name (a draw, two cards together). */
        whatAFlop: 'What a flop!',
        thatFlop: 'That flop…',
    },
    de: {
        vs: (a: string, b: string) => `${a} gegen ${b}`,
        thenThe: (pct: number, street: 'flop' | 'turn' | 'river') => `${pct}% … und dann der ${STREET.de[street]}`,
        dominated: 'Dominiert… bis zum Flop',
        downTo: (pct: number) => `Nur noch ${pct}% und trotzdem gewonnen`,
        knowHow: (pct: number) => `${pct}% zum Sieg. Ihr wisst, wie das ausgeht`,
        called: 'Hättet ihr gecallt?',
        hit: (what: string, street: 'flop' | 'turn' | 'river') => `${capitalise(what)} am ${STREET.de[street]}!`,
        hold: (cards: CardCode[]) => (cards[0][0] === cards[1][0] ? `${RANKS.de[cards[0][0]][1]} halten!` : `${handWord(cards, 'de')} hält!`),
        beat: (what: string, street: 'flop' | 'turn' | 'river') => `${capitalise(what)} am ${STREET.de[street]}…`,
        whatAFlop: 'Was für ein Flop!',
        thatFlop: 'Dieser Flop…',
    },
} as const;

function capitalise(s: string): string {
    return s ? s[0].toUpperCase() + s.slice(1) : s;
}
