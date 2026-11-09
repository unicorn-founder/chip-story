// app/lib/hand-chat.ts
//
// The hand chat: turns what a player types or dictates about a hand ("blinds
// 25k/50k, I had 2.1M, the BB shoved and I called") into edits on the app's
// hand draft. The app sends a summary of the draft and the conversation; this
// returns edit operations, never a whole draft. The app replays them through
// its own betting engine (lib/hand/hand.ts) before applying anything, so a
// wrong parse is caught, never trusted, and the player can undo what went in.
//
// Operations are one flat object with every field optional rather than a
// union per kind: structured output keeps to a flat schema reliably, and the
// app reads only the fields its `op` uses. Optional, not nullable: Anthropic
// refuses a schema with more than 16 nullable fields.

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { ALL_CARDS, CardCode } from '@/app/lib/runout/equity';
import { gatewayCost } from '@/app/lib/gateway-cost';

/** Gateway model string. Overridable without a deploy. */
export const HAND_CHAT_MODEL = process.env.HAND_CHAT_MODEL ?? 'anthropic/claude-sonnet-5.5';
const CALL_TIMEOUT_MS = 45_000;

const STREETS = ['preflop', 'flop', 'turn', 'river'] as const;
const ACTION_TYPES = ['post', 'check', 'bet', 'call', 'raise', 'allin', 'fold'] as const;
const card = z.enum(ALL_CARDS as [CardCode, ...CardCode[]]);
const chips = z.number().nonnegative().optional();

const opSchema = z.object({
    op: z.enum(['blinds', 'add-player', 'player', 'remove-player', 'action', 'clear-actions', 'board', 'flop-start']),
    seat: z.number().int().min(0).optional().describe('player, remove-player, action: the seat.'),
    name: z.string().optional().describe('add-player, player: how the player calls this seat ("Tom", "BB").'),
    stack: chips.describe('add-player, player: chips at the start of the hand (behind on the flop for a clip that starts there).'),
    cards: z.array(card.nullable()).length(2).optional().describe('add-player, player: hole cards, null for one not stated.'),
    me: z.boolean().optional().describe('player: true when this seat is the player you are talking to.'),
    unknown: z.boolean().optional().describe('player: true when this hand was mucked or never shown.'),
    smallBlind: chips,
    bigBlind: chips,
    ante: chips,
    level: z.number().int().positive().optional(),
    street: z.enum(STREETS).optional().describe('action: its street. clear-actions: the one street to clear, null for all.'),
    type: z.enum(ACTION_TYPES).optional().describe('action: what the player did.'),
    to: chips.describe('action, for bet, raise and post only: the TOTAL on that street after it.'),
    t: z.number().nonnegative().optional().describe('action: seconds into the clip, only when the player says when.'),
    index: z.number().int().min(0).max(4).optional().describe('board: 0-2 flop, 3 turn, 4 river.'),
    card: card.optional().describe('board: the card.'),
    value: z.boolean().optional().describe('flop-start: whether the clip starts on the flop.'),
    flopPot: chips.describe('flop-start: the pot when the clip starts on the flop.'),
});
export type HandChatOp = z.infer<typeof opSchema>;

const replySchema = z.object({
    ops: z.array(opSchema).max(60),
    reply: z.string().describe('One or two short sentences to the player: what you changed, or your one question.'),
    question: z.boolean().describe('True when the reply asks the player something.'),
    headline: z.string().optional().describe('With a question only: what does not add up, in two to five words ("Tom only had 120k").'),
    choices: z.array(z.string()).max(3).describe('With a question: two or three short answers the player can tap ("Yes, all-in", "It was a call"). Empty otherwise.'),
    suggestions: z.array(z.string()).max(3).describe('Up to three short things the player could tell next to fill in what the hand still lacks, written as they would say them ("The big blind is Tom", "On the flop I bet 300k"). Empty when nothing is missing or with a question.'),
});
export type HandChatReply = z.infer<typeof replySchema>;

/** What the app sends of its draft: only what the chat may read or change. */
export interface HandChatDraft {
    players: { name: string; stack: number | null; cards: (string | null)[]; me: boolean; unknown: boolean }[];
    blinds: { smallBlind: number | null; bigBlind: number | null; ante: number | null; level: number | null };
    clipStartsOnFlop: boolean;
    flopPot: number | null;
    board: (string | null)[];
    reveals: { flop: number | null; turn: number | null; river: number | null };
    duration: number;
    actions: { street: string; seat: number; type: string; to?: number; t?: number }[];
}

export interface HandChatTurn { role: 'user' | 'assistant'; text: string }

const LANG_NAME: Record<string, string> = { en: 'English', de: 'German', es: 'Spanish', it: 'Italian', fr: 'French', pt: 'Portuguese' };

const RULES = `
You help a poker player fill in a hand for a short video of it: who was in the
hand, the blinds, the stacks, the hole cards and the betting. The app already
read the cards from the video where it could. Turn what the player tells you
into edit operations on the hand below, and say back in one or two short
sentences what you changed. If part of it is unclear, change what is clear and
ask one short question about the rest. If what they tell you cannot be played
as told (a raise bigger than the stack, a fold out of turn), change nothing for
it and ask, with a headline and the likely answers as choices.

- Amounts are chips, as plain numbers: "2.1M" is 2100000, "50k" is 50000, "25
  BB" or "25 bigs" is 25 times the big blind.
- Seats are numbered as listed. The seat marked "me" is the player you are
  talking to ("I", "me", "my"). A player you add with add-player takes the next
  seat number, in the order you add them; use that number in later operations.
- "player" changes a seat: set only the fields that change, leave out the rest.
  Rename a seat to how the player calls it ("the BB", "Tom") when they name it.
- Betting: one "action" per action, in the order played. bet, raise and post
  give "to", the player's TOTAL on that street after the action ("raises to
  120k"). call, check, fold and allin give no amount. When the player tells the
  betting again from the start, begin with "clear-actions" so nothing is
  entered twice.
- When the player says who posted the small and big blind and the blinds are
  known, begin the preflop with their "post" actions.
- Never invent stacks, cards or actions nobody mentioned. An opponent's stack
  may stay unknown; the app copes.
- "t" only when the player says when in the video an action happens ("at
  0:14" is 14); otherwise leave it out and the app places it after its street lands.
- Cards are rank then suit: "As", "Td", "9c". Set only cards the player states;
  keep cards already read unless they correct them.
- "flop-start" when they say the video starts on the flop, with the pot then.
`.trim();

const chipsText = (n: number | null) => (n === null ? 'unknown' : String(n));

function describe(d: HandChatDraft): string {
    const seats = d.players.map((p, i) => `  seat ${i}: ${p.name}${p.me ? ' (me)' : ''} · stack ${chipsText(p.stack)} · cards ${p.unknown ? 'mucked/unknown' : p.cards.map((c) => c ?? '??').join(' ')}`);
    const b = d.blinds;
    const at = (t: number | null) => (t === null ? 'not seen' : `${t.toFixed(1)}s`);
    const acts = d.actions.length
        ? d.actions.map((a, i) => `  ${i + 1}. ${a.street}: seat ${a.seat} ${a.type}${a.to ? ` to ${a.to}` : ''}${a.t !== undefined ? ` at ${a.t.toFixed(1)}s` : ''}`)
        : ['  none entered'];
    return [
        'The hand now:',
        ...seats,
        `  blinds ${chipsText(b.smallBlind)} / ${chipsText(b.bigBlind)}, ante ${chipsText(b.ante)}${b.level ? `, level ${b.level}` : ''}`,
        `  board ${d.board.map((c) => c ?? '??').join(' ')}; flop face up at ${at(d.reveals.flop)}, turn ${at(d.reveals.turn)}, river ${at(d.reveals.river)}; the clip is ${d.duration.toFixed(1)}s`,
        d.clipStartsOnFlop ? `  the clip starts on the flop, pot then ${chipsText(d.flopPot)}` : '  the clip starts preflop',
        'Betting entered:',
        ...acts,
    ].join('\n');
}

/**
 * One chat turn. `problems` are the app's reasons for refusing the edits this
 * returned last time (none of them were applied): the model gets one chance to
 * send corrected ones or ask.
 */
export async function handChat(draft: HandChatDraft, turns: HandChatTurn[], lang: string, problems: string[] = []): Promise<HandChatReply & { costUsd: number }> {
    const messages: { role: 'user' | 'assistant'; content: string }[] = turns.map((x) => ({ role: x.role, content: x.text }));
    if (problems.length) {
        // On the player's message itself, which stays the last turn.
        const last = messages[messages.length - 1];
        last.content += `\n\n(The app) Your edits for this message were not applied; replaying the betting refused them:\n${problems.map((p) => `- ${p}`).join('\n')}\nSend corrected operations, all of them, or ask the player.`;
    }
    const res = await generateText({
        abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
        model: HAND_CHAT_MODEL,
        system: `${RULES}\n\nReply in ${LANG_NAME[lang] ?? 'English'}.\n\n${describe(draft)}`,
        messages,
        output: Output.object({ schema: replySchema }),
    });
    return { ...res.output, costUsd: gatewayCost(res.providerMetadata) };
}
