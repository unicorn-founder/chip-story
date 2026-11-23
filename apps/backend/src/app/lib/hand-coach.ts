// app/lib/hand-coach.ts
//
// A coach's review of a told hand, for a table replay's Review mode: a verdict,
// a short note and a one-line summary per street, and the lesson. The model
// judges and writes; every number is worked out here. Where the hero faced a
// bet, the pot odds come from the hand (apps/web lib/reel/replay.ts
// decisions(), the synced copy), the model names the villain's likely range,
// and the hero's equity against that range is enumerated with the runout
// evaluator (app/lib/runout/equity.ts). If those numbers say a call was
// right and the model said fold (or the other way round), the numbers win:
// the verdict and its chip follow them. Notes carry {need} and {have}, filled
// in after.

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { gatewayCost } from '@/app/lib/gateway-cost';
import { onceMoreIfUnfit } from '@/app/lib/chat-retry';
import { HAND_CHAT_MODEL } from '@/app/lib/hand-chat';
import { cardId, eval7 } from '@/app/lib/runout/equity';
import { chips, decisions, describeHand, heroIndex, type CoachStreet, type Decision, type ReplayHand } from '@/app/lib/reel-render/replay';

const CALL_TIMEOUT_MS = 60_000;
const STREETS = ['preflop', 'flop', 'turn', 'river'] as const;

const schema = z.object({
    streets: z.array(z.object({
        street: z.enum(STREETS),
        verdict: z.enum(['good', 'ok', 'close', 'mistake', 'none']).describe('none when the hero had no decision worth judging on this street.'),
        label: z.string().describe('Two or three words in capitals for the chip: "CALL OK", "FINE", "FOLD", "JAM", "ALL IN".'),
        note: z.string().describe('At most 170 characters, plain and direct, to the hero ("you"). Where the hero faced a bet, use {need} for the pot odds and {have} for their equity; never write a percentage yourself.'),
        short: z.string().describe('At most 48 characters for the verdict card.'),
        villainRange: z.string().describe('Where the hero faced a bet: the hands the villain plays this way here, as hand classes ("AKs AQo 77+ KQs A5s"). Empty otherwise.'),
    })).max(4),
    lesson: z.string().describe('At most 90 characters: the one thing to take from the hand.'),
});

const RULES = `
You are a sharp, honest poker coach reviewing one hand for a short video.
For each street the hand reached, judge the hero's decision: good, ok, close,
mistake, or none when there was nothing to decide. Keep it plain: what the
spot is, why, and what to do. Talk to the hero as "you". Think in ranges, not
in the villain's actual cards, even when they were shown.

Where the hero faced a bet, give the villain's range for that action, and
write the note with {need} (pot odds) and {have} (the hero's equity against
that range), each standing for a bare percentage like "28%": "you need {need}
and have {have}". The app works both out and fills them in. Never write a
percentage or an equity yourself.

Some details were assumed by the app, not told by the player (listed under
Assumed). Judge with them, but don't lean on a guess as if it were told.
`.trim();

// ── Ranges ────────────────────────────────────────────────────────────

const R = '23456789TJQKA';
const SUITS = 'shdc';

/** "AKs AQo 77+ KQs A2s-A5s ATs+ 22-55 AK" → every two-card combo, minus `dead`. */
export function combos(spec: string, dead: Set<number>): number[][] {
    const out = new Map<string, number[]>();
    const add = (r1: string, r2: string, kind: 's' | 'o' | 'p' | '') => {
        for (const s1 of SUITS) for (const s2 of SUITS) {
            if (kind === 'p' || r1 === r2) { if (s1 >= s2) continue; }
            else if (kind === 's' && s1 !== s2) continue;
            else if (kind === 'o' && s1 === s2) continue;
            const a = cardId(r1 + s1), b = cardId(r2 + s2);
            if (a === b || dead.has(a) || dead.has(b)) continue;
            out.set([a, b].sort((x, y) => x - y).join(), [a, b]);
        }
    };
    for (const raw of spec.toUpperCase().replace(/,/g, ' ').split(/\s+/).filter(Boolean)) {
        const tok = raw.replace(/S$/, 's').replace(/O$/, 'o');
        const m = /^([2-9TJQKA])([2-9TJQKA])([so]?)(\+?)(?:-([2-9TJQKA])([2-9TJQKA])([so]?))?$/.exec(tok);
        if (!m) continue;
        const [, a, b, k, plus, ea, eb] = m;
        const kind = (a === b ? 'p' : k) as 's' | 'o' | 'p' | '';
        if (a === b) {
            const lo = R.indexOf(a), hi = plus ? 12 : ea ? R.indexOf(ea) : lo;
            for (let i = Math.min(lo, hi); i <= Math.max(lo, hi); i++) add(R[i], R[i], 'p');
        } else {
            const top = R.indexOf(a) > R.indexOf(b) ? a : b, low = top === a ? b : a;
            const lo = R.indexOf(low);
            const hi = plus ? R.indexOf(top) - 1 : eb ? R.indexOf(eb === top ? ea : eb) : lo;
            for (let i = Math.min(lo, hi); i <= Math.max(lo, hi); i++) add(top, R[i], kind);
        }
    }
    return [...out.values()];
}

/** The hero's equity, percent, against every combo in `range` on `board` (exact past the flop, sampled before it). */
export function equityVsRange(hero: string[], board: string[], range: number[][]): number | null {
    const h = hero.map(cardId), b = board.map(cardId);
    const used = new Set([...h, ...b]);
    const live = range.filter(([x, y]) => !used.has(x) && !used.has(y));
    if (!live.length) return null;
    let win = 0, total = 0;
    const need = 5 - b.length;
    const exact = need <= 2;
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (const v of live) {
        const deck: number[] = [];
        for (let id = 0; id < 52; id++) if (!used.has(id) && id !== v[0] && id !== v[1]) deck.push(id);
        const settle = (run: number[]) => {
            const sh = eval7([...h, ...b, ...run]), sv = eval7([...v, ...b, ...run]);
            win += sh > sv ? 1 : sh === sv ? 0.5 : 0; total++;
        };
        if (exact) {
            if (need === 0) settle([]);
            else if (need === 1) for (const c of deck) settle([c]);
            else for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) settle([deck[i], deck[j]]);
        } else {
            const samples = Math.max(40, Math.round(6000 / live.length));
            for (let s = 0; s < samples; s++) {
                const pick: number[] = [];
                while (pick.length < need) { const c = deck[Math.floor(rnd() * deck.length)]; if (!pick.includes(c)) pick.push(c); }
                settle(pick);
            }
        }
    }
    return Math.round((win / total) * 1000) / 10;
}

// ── The review ────────────────────────────────────────────────────────

function describe(h: ReplayHand): string {
    const hero = h.seats[heroIndex(h)];
    const bb = (n: number) => `${+(n / h.bb).toFixed(1)}bb`;
    const lines = [
        `${h.title}. Blinds ${chips(h, h.sb)}/${chips(h, h.bb)}${h.ante ? `, ante ${chips(h, h.ante)} (${h.anteMode === 'bb' ? 'big blind ante' : 'each'})` : ''}.`,
        `Hero: ${hero.pos}, ${hero.cards.filter(Boolean).join(' ')}, stack ${bb(hero.stack)}.`,
        ...h.seats.filter((s) => s.involved && !s.hero).map((s) => `Villain: ${s.name} in ${s.pos}, stack ${bb(s.stack)}${s.cards.every(Boolean) ? `, showed ${s.cards.join(' ')}` : ''}.`),
        ...describeHand(h).map((st) => `${st.street}${st.board.length ? ` [${st.board.filter(Boolean).join(' ')}]` : ''}: ${st.lines.join('; ') || 'no betting'}`),
        `Assumed (not told): ${h.assumed.map((a) => `${a.label} ${a.value}`).join('; ') || 'nothing'}.`,
    ];
    return lines.join('\n');
}

const relabel = (move: Decision['move'], verdict: CoachStreet['verdict']): string | null => {
    const called = move === 'call' || move === 'allin' || move === 'raise';
    if (verdict === 'mistake') return called ? 'FOLD' : 'CALL';
    if (verdict === 'close') return 'CLOSE';
    if (verdict === 'good' || verdict === 'ok') return called ? 'CALL OK' : 'GOOD FOLD';
    return null;
};

export async function coachHand(h: ReplayHand, lang: string): Promise<{ streets: CoachStreet[]; lesson: string; costUsd: number }> {
    const spots = decisions(h);
    const hero = h.seats[heroIndex(h)];
    const res = await onceMoreIfUnfit('hand/coach', () => generateText({
        abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
        model: HAND_CHAT_MODEL,
        system: `${RULES}\n\nWrite the notes, shorts and lesson in ${lang === 'de' ? 'German' : lang === 'es' ? 'Spanish' : lang === 'fr' ? 'French' : lang === 'it' ? 'Italian' : lang === 'pt' ? 'Portuguese' : 'English'}; labels stay in English capitals.`,
        messages: [{ role: 'user', content: `${describe(h)}\n\nBets the hero faced:\n${spots.map((d) => `  ${d.street}: ${chips(h, d.toCall)} to call into ${chips(h, d.pot)}; hero ${d.move === 'allin' ? 'called all in' : d.move === 'raise' ? 'raised' : `${d.move}ed`}`).join('\n') || '  none'}` }],
        output: Output.object({ schema }),
    }));
    const o = res.output;
    const played = new Set(h.actions.map((a) => a.street));
    const streets: CoachStreet[] = [];
    for (const st of STREETS) {
        if (!played.has(st)) continue;
        const c = o.streets.find((x) => x.street === st);
        if (!c) continue;
        const spot = spots.find((d) => d.street === st);
        let { verdict, label } = c;
        let have: number | undefined;
        const need = spot?.need;
        if (spot && c.villainRange.trim() && hero.cards.every(Boolean)) {
            const dead = new Set([...(hero.cards as string[]), ...spot.board].map(cardId));
            const range = combos(c.villainRange, dead);
            const eq = range.length ? equityVsRange(hero.cards as string[], spot.board, range) : null;
            if (eq != null) {
                have = eq;
                // The numbers decide a call or a fold against a bet.
                const called = spot.move !== 'fold';
                const edge = eq - spot.need;
                const byNumbers: CoachStreet['verdict'] = Math.abs(edge) < 2.5 ? 'close' : (edge > 0) === called ? (Math.abs(edge) > 6 ? 'good' : 'ok') : 'mistake';
                if (byNumbers !== verdict && (byNumbers === 'mistake' || verdict === 'mistake' || byNumbers === 'close')) verdict = byNumbers;
                // Where there are numbers, the chip says the same thing every time.
                label = relabel(spot.move, verdict) ?? label;
            }
        }
        const fill = (text: string) => text
            .replace(/\{need\}/g, need != null ? `${Math.round(need)}%` : 'the pot odds')
            .replace(/\{have\}/g, have != null ? `${Math.round(have)}%` : 'enough');
        streets.push({
            street: st, verdict, label: label.toUpperCase().slice(0, 18), note: fill(c.note).slice(0, 220), short: fill(c.short).slice(0, 60),
            ...(need != null ? { need } : {}), ...(have != null ? { have } : {}), on: verdict !== 'none' || st === 'river',
        });
    }
    return { streets, lesson: o.lesson.slice(0, 110), costUsd: gatewayCost(res.providerMetadata) };
}
