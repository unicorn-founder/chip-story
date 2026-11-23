// app/lib/hand-replay.ts
//
// Reads a poker hand the player wrote or dictated ("HJ opens at 15bb effective
// and I call 66 in the BB. Flop A72 rainbow…") into a ToldHand: positions,
// stacks, blinds, cards and the betting, exactly as told. Nothing is invented
// here — every field the player didn't give stays null, and the web app's
// lib/reel/replay.ts fromTold() fills in the defaults (blinds, open size,
// suits, the folds nobody mentions) and shows the player each guess, so the
// replay never quietly makes things up.
//
// Same model and retry as the hand chat (app/lib/hand-chat.ts).

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { gatewayCost } from '@/app/lib/gateway-cost';
import { onceMoreIfUnfit } from '@/app/lib/chat-retry';
import { HAND_CHAT_MODEL } from '@/app/lib/hand-chat';

const CALL_TIMEOUT_MS = 45_000;

const MOVES = ['fold', 'check', 'call', 'bet', 'raise', 'allin'] as const;
// No nullable fields: the model's structured output takes at most 16 of them,
// so "not said" is 0, an empty string or "none", turned into null by toTold().
const pos = z.string().describe('UTG, UTG+1, UTG+2, MP, LJ, HJ, CO, BTN, SB or BB; empty when not said.');
const num = (what: string) => z.number().nonnegative().describe(`${what}; 0 when not said.`);
const action = z.object({
    who: z.string().describe('"hero" for the player telling the hand, else the position ("HJ") or the name they gave.'),
    move: z.enum(MOVES),
    sizeKind: z.enum(['none', 'chips', 'bb', 'pot', 'x']).describe('Only when the player said how much: chips; bb (big blinds); pot (a fraction of the pot, 3/4 pot is 0.75); x (times the bet faced, 3x). none for calls, checks, folds, all-ins, and bets or raises without a size.'),
    sizeValue: num('The size'),
});
const actions = z.array(action).max(30);

export const toldSchema = z.object({
    game: z.enum(['unknown', 'tournament', 'cash']),
    tableSize: num('Players dealt in, only when said ("9-handed", "6-max", "heads-up" is 2)'),
    sb: num('The small blind'),
    bb: num('The big blind'),
    ante: num('The ante'),
    effectiveBb: num('The effective stack in big blinds'),
    hero: z.object({ position: pos, cards: z.string().describe('As said: "66", "AKs", "Ah Kd"; empty when not said.'), stackBb: num('The hero\'s stack in big blinds') }),
    villains: z.array(z.object({ position: pos, name: z.string().describe('A name they gave; empty otherwise.'), stackBb: num('Their stack in big blinds'), cards: z.string().describe('Only when said or shown; empty otherwise.') })).max(8),
    preflop: actions,
    flop: z.object({ cards: z.string().describe('As said: "A72", "As 7d 2c"; empty when not said.'), texture: z.enum(['none', 'rainbow', 'monotone', 'two-tone']), actions }),
    turn: z.object({ card: z.string().describe('Empty when not said.'), actions }),
    river: z.object({ card: z.string().describe('Empty when not said.'), actions }),
    reply: z.string().describe('One short sentence to the player in their language: what you read, or the one thing you could not.'),
});

type Raw = z.infer<typeof toldSchema>;

/** The hand as apps/web lib/reel/replay.ts ToldHand has it: what wasn't said is null. */
export interface Told {
    game: 'tournament' | 'cash' | null;
    tableSize: number | null;
    blinds: { sb: number | null; bb: number | null; ante: number | null };
    effectiveBb: number | null;
    hero: { position: string | null; cards: string | null; stackBb: number | null };
    villains: { position: string | null; name: string | null; stackBb: number | null; cards: string | null }[];
    preflop: ToldAction[];
    flop: { cards: string | null; texture: 'rainbow' | 'monotone' | 'two-tone' | null; actions: ToldAction[] } | null;
    turn: { card: string | null; actions: ToldAction[] } | null;
    river: { card: string | null; actions: ToldAction[] } | null;
}
interface ToldAction { who: string; move: (typeof MOVES)[number]; size: { kind: 'chips' | 'bb' | 'pot' | 'x'; value: number } | null }

const str = (s: string) => (s.trim() ? s.trim() : null);
const n0 = (n: number) => (n > 0 ? n : null);
const acts = (list: Raw['preflop']): ToldAction[] => list.map((a) => ({
    who: a.who, move: a.move, size: a.sizeKind !== 'none' && a.sizeValue > 0 ? { kind: a.sizeKind, value: a.sizeValue } : null,
}));

export function toTold(r: Raw): Told {
    const street = <T extends { actions: Raw['preflop'] }>(x: T, cards: string) => (str(cards) || x.actions.length ? { ...x, actions: acts(x.actions) } : null);
    return {
        game: r.game === 'unknown' ? null : r.game,
        tableSize: r.tableSize >= 2 && r.tableSize <= 10 ? Math.round(r.tableSize) : null,
        blinds: { sb: n0(r.sb), bb: n0(r.bb), ante: r.ante > 0 ? r.ante : null },
        effectiveBb: n0(r.effectiveBb),
        hero: { position: str(r.hero.position), cards: str(r.hero.cards), stackBb: n0(r.hero.stackBb) },
        villains: r.villains.map((v) => ({ position: str(v.position), name: str(v.name), stackBb: n0(v.stackBb), cards: str(v.cards) })),
        preflop: acts(r.preflop),
        flop: street(r.flop, r.flop.cards) ? { cards: str(r.flop.cards), texture: r.flop.texture === 'none' ? null : r.flop.texture, actions: acts(r.flop.actions) } : null,
        turn: street(r.turn, r.turn.card) ? { card: str(r.turn.card), actions: acts(r.turn.actions) } : null,
        river: street(r.river, r.river.card) ? { card: str(r.river.card), actions: acts(r.river.actions) } : null,
    };
}

const RULES = `
You read a poker hand a player wrote or dictated, for a replay video of it.
Fill in only what the player said. Leave everything unsaid null or empty: the
app fills in defaults (blinds, open sizes, suits, stacks) and shows the player
what it assumed, so never guess here.

- "I", "me", "my" is the hero. The hero's position goes in hero.position,
  never in villains. Every other player who acts or is named is one villain.
- Positions: UTG, UTG+1, UTG+2, MP, LJ (lojack), HJ (hijack), CO (cutoff),
  BTN (button), SB, BB.
- Anything not said is 0, an empty string or "none" — never a guess.
- Stacks in big blinds: "15bb effective" is effectiveBb 15. A stack in chips
  becomes big blinds only when the blinds are known; otherwise leave it null.
- Betting, street by street, in the order played: "opens", "raises" are
  raise; "bets", "c-bets", "leads" are bet; "jams", "shoves", "all in" are
  allin; "flats", "calls" are call. A size only when said: "opens to 2.5bb" is
  sizeKind bb, sizeValue 2.5; "bets 3/4 pot" is pot 0.75; "raises to 12k" is
  chips 12000; "3x" is x 3. Do not add actions nobody said: the app adds the
  folds and checks the rules imply.
- Amounts are plain numbers: "50k" is 50000, "2.1M" is 2100000.
- Cards as said: keep suits only when the player gave them. "Rainbow",
  "monotone", "two-tone" go in flop.texture.
- game: tournament when they mention a tournament, bb ante, levels, ICM or
  "bb effective"; cash when they mention $ amounts or a cash game; else null.
`.trim();

const LANG_NAME: Record<string, string> = { en: 'English', de: 'German', es: 'Spanish', it: 'Italian', fr: 'French', pt: 'Portuguese' };

/** The hand as told, and what it cost. */
export async function readHand(text: string, lang: string): Promise<{ told: Told; reply: string; costUsd: number }> {
    const res = await onceMoreIfUnfit('hand/replay', () => generateText({
        abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
        model: HAND_CHAT_MODEL,
        system: `${RULES}\n\nWrite the reply in ${LANG_NAME[lang] ?? 'English'}.`,
        messages: [{ role: 'user', content: text }],
        output: Output.object({ schema: toldSchema }),
    }));
    return { told: toTold(res.output), reply: res.output.reply, costUsd: gatewayCost(res.providerMetadata) };
}
