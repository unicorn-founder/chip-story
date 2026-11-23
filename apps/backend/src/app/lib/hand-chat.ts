// app/lib/hand-chat.ts
//
// The hand chat: turns what a player types or dictates about a hand ("blinds
// 25k/50k, I had 2.1M, the BB shoved and I called") into edits on the app's
// hand draft — and, in the editor, about the reel itself ("add a hook", "make
// it calmer", "a crying chip sticker on the river"): texts, images drawn with
// Nano Banana (app/api/hand/image), the style, kit, stamp and sounds. The app sends a summary of the draft and the conversation; this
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
import { END_CARD_RULES, describeEndCard, endCardFields, loose, type EndCardNow } from '@/app/lib/end-card-chat';
import { onceMoreIfUnfit } from '@/app/lib/chat-retry';

/** Gateway model string. Overridable without a deploy. */
export const HAND_CHAT_MODEL = process.env.HAND_CHAT_MODEL ?? 'anthropic/claude-sonnet-5.5';
const CALL_TIMEOUT_MS = 45_000;

const STREETS = ['preflop', 'flop', 'turn', 'river'] as const;
const ACTION_TYPES = ['post', 'check', 'bet', 'call', 'raise', 'allin', 'fold'] as const;
const card = z.enum(ALL_CARDS as [CardCode, ...CardCode[]]);
const chips = loose(z.number().nonnegative());

const opSchema = z.object({
    op: z.enum([
        'blinds', 'add-player', 'player', 'remove-player', 'action', 'clear-actions', 'board', 'flop-start',
        // The reel, in the editor only.
        'text', 'edit-text', 'remove-layer', 'image', 'look', 'auto-edit', 'create-kit', 'end-card',
    ]),
    seat: loose(z.number().int().min(0)).describe('player, remove-player, action: the seat.'),
    name: z.string().optional().describe('add-player, player: how the player calls this seat ("Tom", "BB").'),
    stack: chips.describe('add-player, player: chips at the start of the hand (behind on the flop for a clip that starts there).'),
    cards: loose(z.array(card.nullable()).length(2)).describe('add-player, player: hole cards, null for one not stated.'),
    me: z.boolean().optional().describe('player: true when this seat is the player you are talking to.'),
    unknown: z.boolean().optional().describe('player: true when this hand was mucked or never shown.'),
    smallBlind: chips,
    bigBlind: chips,
    ante: chips,
    level: loose(z.number().int().positive()),
    street: loose(z.enum(STREETS)).describe('action: its street. clear-actions: the one street to clear, null for all.'),
    type: loose(z.enum(ACTION_TYPES)).describe('action: what the player did.'),
    to: chips.describe('action, for bet, raise and post only: the TOTAL on that street after it.'),
    t: loose(z.number().nonnegative()).describe('action: seconds into the clip, only when the player says when.'),
    index: loose(z.number().int().min(0).max(4)).describe('board: 0-2 flop, 3 turn, 4 river.'),
    card: loose(card).describe('board: the card.'),
    value: z.boolean().optional().describe('flop-start: whether the clip starts on the flop.'),
    flopPot: chips.describe('flop-start: the pot when the clip starts on the flop.'),
    layer: z.string().optional().describe('edit-text, remove-layer: the id of a text or image listed under The reel.'),
    text: z.string().optional().describe('text, edit-text: the words on screen.'),
    from: loose(z.number().nonnegative()).describe('text, image, edit-text: seconds into the clip it appears.'),
    until: loose(z.number().nonnegative()).describe('text, image, edit-text: seconds into the clip it goes.'),
    position: loose(z.enum(['top', 'middle', 'bottom'])).describe('text, image: where on screen.'),
    prompt: z.string().optional().describe('image: what to draw, in English, a few concrete words. create-kit: the look of the new style, in English, one or two sentences.'),
    imageLook: loose(z.enum(['sticker', 'picture'])).describe('image: a cut-out sticker (default) or a full picture.'),
    styleId: z.string().optional().describe('look: one of the styles listed under The reel.'),
    kitId: z.string().optional().describe('look: one of the kits listed under The reel, or "none".'),
    density: loose(z.number().min(0).max(1)).describe('look: how busy the reel is, 0 calm to 1 busy.'),
    soundLevel: loose(z.number().min(0).max(1)).describe('look: how many sound effects play, 0 none to 1 all.'),
    stamp: loose(z.enum(['none', 'win', 'eliminated', 'win-eliminated', 'doubled', 'bad-beat', 'cooler'])).describe('look: the result stamp.'),
    outro: z.boolean().optional().describe('look: whether the reel ends on the creator\'s end card.'),
    watermark: z.boolean().optional().describe('look: the small Poker Creator mark.'),
    clipVolume: loose(z.number().min(0).max(1)).describe('look: the clip\'s own sound, 0 muted to 1 full.'),
    ...endCardFields,
});
export type HandChatOp = z.infer<typeof opSchema>;

const replySchema = z.object({
    ops: z.array(opSchema),
    reply: z.string().describe('One or two short sentences to the player: what you changed, or your one question.'),
    question: z.boolean().describe('True when the reply asks the player something.'),
    headline: z.string().optional().describe('With a question only: what does not add up, in two to five words ("Tom only had 120k").'),
    choices: z.array(z.string()).describe('With a question: two or three short answers the player can tap ("Yes, all-in", "It was a call"). Empty otherwise.'),
    suggestions: z.array(z.string()).describe('Up to three short things the player could say next, written as they would say them: what the hand still lacks ("The big blind is Tom", "On the flop I bet 300k"), or in the editor once the hand is in, an edit worth making ("Add a hook", "A shocked crowd sticker on the river", "Make it calmer"). Empty with a question.'),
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
    /** The reel, when the chat is opened in the editor: only then may it edit it. */
    reel?: HandChatReel;
}

export interface HandChatReel {
    texts: { id: string; text: string; from: number; to: number; hook: boolean }[];
    images: { id: string; label: string; from: number; to: number }[];
    styles: { id: string; name: string }[];
    styleId: string | null;
    kits: { id: string; name: string }[];
    kitId: string | null;
    density: number;
    soundLevel: number;
    stamp: string;
    outro: boolean;
    watermark: boolean;
    clipVolume: number;
    endCard: EndCardNow;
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

const REEL_RULES = `
You are also the player's editor: they are lazy and would rather say what they
want than tap through tools. Edit the reel listed under The reel the same way,
with operations, and say in a sentence what you did.

- "text" puts words on screen: short and punchy (at most eight words), in the
  language the player writes in, with "from"/"until" in seconds (leave them out
  to show it for three seconds from the start) and a "position".
- "edit-text" changes the words, or the times, of a text by its id; the hook is
  the opening text. "remove-layer" removes a text or image by id.
- "image" draws a picture with an image model and places it: "prompt" says what
  to draw in English, a few concrete words (subject, mood, style), never text or
  letters in it; "imageLook" sticker (cut out, the default) or picture (a full
  frame). Each one takes about fifteen seconds and counts against the player's
  drawings this month: draw only when they ask for an image, sticker, picture or
  meme, at most two per message.
- "look" sets the reel's look, only the fields that change: "styleId" and
  "kitId" from the lists under The reel ("none" for no kit), "density" (0 calm,
  1 busy), "soundLevel" (0 no effects, 1 all), "stamp", "outro" (the end card),
  "watermark", "clipVolume" (0 muted). "Calmer" or "busier" moves density by
  about 0.25.
- "auto-edit" lays the whole reel out again from the hand: the hook, overlays
  and badge come back fresh, their own photos and sounds stay. Use it when they
  ask to start the edit over, or to redo it after the hand changed a lot.
- "create-kit" designs a whole new style kit from a description: the board,
  player plates, callouts, card back and stickers drawn in one art style, ready
  in about a minute and then put on this reel. "prompt" is the look in English,
  one or two vivid sentences (theme, colours, materials, mood), in the player's
  idea, never a brand or a real person. The kit goes out in public reels, so a
  theme from a game, show or film keeps only its mood: original creatures,
  objects and colours of its own, never its characters, items or logos, nor
  anything made to look like them. Only when they ask for a new style, kit
  or theme of their own; it counts against their few new styles a month, so at
  most one per message. The app puts it on this reel by itself once it is
  drawn: never ask them to tell you when it's ready. To use a kit that already
  exists, use "look" instead.
- "end-card" designs the end card, below. It also turns it on for this reel.
- A request that is neither the hand nor the reel (exporting, posting): say in
  a sentence that you can't do that from the chat and change nothing.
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
        ...(d.reel ? describeReel(d.reel) : []),
    ].join('\n');
}

function describeReel(r: HandChatReel): string[] {
    const span = (x: { from: number; to: number }) => `${x.from.toFixed(1)}-${Math.min(x.to, 999).toFixed(1)}s`;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    return [
        'The reel:',
        ...(r.texts.length ? r.texts.map((x) => `  text ${x.id}${x.hook ? ' (the hook)' : ''}: "${x.text}" ${span(x)}`) : ['  no texts']),
        ...r.images.map((x) => `  image ${x.id}: ${x.label} ${span(x)}`),
        `  style ${r.styleId ?? 'none'}; styles: ${r.styles.map((x) => `${x.id} (${x.name})`).join(', ')}`,
        `  kit ${r.kitId ?? 'none'}; kits: ${r.kits.length ? r.kits.map((x) => `${x.id} (${x.name})`).join(', ') : 'none made yet'}`,
        `  how busy ${pct(r.density)}, sound effects ${pct(r.soundLevel)}, clip sound ${pct(r.clipVolume)}`,
        `  stamp ${r.stamp}; end card ${r.outro ? 'on' : 'off'}; watermark ${r.watermark ? 'on' : 'off'}`,
        describeEndCard(r.endCard),
    ];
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
    const res = await onceMoreIfUnfit('hand/chat', () => generateText({
        abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
        model: HAND_CHAT_MODEL,
        system: `${RULES}${draft.reel ? `\n\n${REEL_RULES}\n\n${END_CARD_RULES}` : ''}\n\nReply in ${LANG_NAME[lang] ?? 'English'}.\n\n${describe(draft)}`,
        messages,
        output: Output.object({ schema: replySchema }),
    }));
    const o = res.output;
    return { ...o, ops: o.ops.slice(0, 60), choices: o.choices.slice(0, 3), suggestions: o.suggestions.slice(0, 3), costUsd: gatewayCost(res.providerMetadata) };
}
