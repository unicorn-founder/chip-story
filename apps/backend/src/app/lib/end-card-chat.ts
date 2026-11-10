// app/lib/end-card-chat.ts
//
// Designing the creator's end card by chat — what every hand reel ends on: one
// of the app's templates (apps/mobile/components/hand/end-card.tsx), the call
// to action, the line under the handle, the two brand colours, and a background
// drawn with Nano Banana. Used by the hand chat in the editor (an "end-card"
// operation, app/lib/hand-chat) and on its own from Profile → Your brand
// (app/api/brand/chat). Returns the change, never a whole card; the app applies
// it to the profile and can undo it.

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { gatewayCost } from '@/app/lib/gateway-cost';

/** The hand chat's model (app/lib/hand-chat imports this file, so it is read here, not imported). */
const MODEL = process.env.HAND_CHAT_MODEL ?? 'anthropic/claude-sonnet-5.5';

export const TEMPLATES = ['spotlight', 'black', 'brand', 'gradient', 'card', 'lower', 'poster', 'split', 'neon'] as const;

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

/** One change to the end card: only the fields that change. */
export const endCardFields = {
    template: z.enum(TEMPLATES).optional().describe('end-card: the layout.'),
    cta: z.string().max(40).optional().describe('end-card: the call to action on its button, short.'),
    line: z.string().max(40).optional().describe('end-card: the line under the handle ("Twitch · YouTube"), "" for none.'),
    primary: hex.optional().describe('end-card: the main brand colour, #RRGGBB.'),
    secondary: hex.optional().describe('end-card: the second brand colour, #RRGGBB.'),
    art: z.string().max(300).optional().describe('end-card: a background to draw, in English, one vivid sentence; leave out to keep the current one.'),
    noArt: z.boolean().optional().describe('end-card: true to remove the drawn background.'),
    handle: z.string().max(40).optional().describe('end-card: the Instagram @handle, only when the player gives it.'),
};

/** The card as the app sends it. */
export interface EndCardNow {
    handle: string | null;
    template: string;
    cta: string;
    line: string;
    primary: string | null;
    secondary: string | null;
    art: boolean;
    /** In the editor: whether this reel ends on it. */
    on?: boolean;
}

export const END_CARD_RULES = `
The end card is what every one of the player's reels ends on, for three
seconds: their avatar, @handle, a call to action and a line under the handle,
in their two brand colours. Design it with one "end-card" operation, only the
fields that change:
- "template": spotlight (the last frame blurred and dimmed, centred), black
  (on black), brand (the whole frame in the main colour), gradient (main into
  second colour), card (a white profile card), lower (a bar low on the sharp
  frame), poster (the handle huge, type first), split (the bottom half in the
  main colour), neon (near black, the handle glowing).
- "cta": the button, short and punchy, in the player's language ("Follow for
  more poker"). "line": what goes under the handle ("Twitch · YouTube").
- "primary"/"secondary": colours as #RRGGBB that suit the look they describe.
- "art": a background drawn by an image model, one vivid English sentence
  (setting, mood, colours, never text or faces); it shows behind the card, and
  through the colour of black, brand, gradient and neon. Drawing takes about fifteen
  seconds and counts as one of their drawings, so only when they want a
  background or a look a template alone can't give. "noArt" removes it.
- "handle" only when they tell you their Instagram name. Without a handle the
  card can't show: ask for it.
Say in a sentence what you changed.
`.trim();

export function describeEndCard(c: EndCardNow): string {
    return [
        'The end card now:',
        `  handle ${c.handle ? `@${c.handle}` : 'none yet'}; template ${c.template}; art ${c.art ? 'a drawn background' : 'none'}`,
        `  call to action "${c.cta}"; line "${c.line}"; colours ${c.primary ?? 'from the reel style'} / ${c.secondary ?? 'orange'}`,
        ...(c.on === undefined ? [] : [`  this reel ${c.on ? 'ends on it' : 'has it turned off'}`]),
    ].join('\n');
}

const replySchema = z.object({
    change: z.object(endCardFields).describe('Only the fields that change; empty when nothing does.'),
    reply: z.string().describe('One or two short sentences: what you changed, or your one question.'),
    suggestions: z.array(z.string()).max(3).describe('Up to three short next requests, as the player would say them ("Make it neon", "A Vegas skyline behind it"). '),
});
export type EndCardReply = z.infer<typeof replySchema>;

const LANG_NAME: Record<string, string> = { en: 'English', de: 'German', es: 'Spanish', it: 'Italian', fr: 'French', pt: 'Portuguese' };

/** One turn of the end card chat in Your brand. */
export async function endCardChat(card: EndCardNow, turns: { role: 'user' | 'assistant'; text: string }[], lang: string): Promise<EndCardReply & { costUsd: number }> {
    const res = await generateText({
        abortSignal: AbortSignal.timeout(45_000),
        model: MODEL,
        system: `You help a poker creator design the end card of their short videos.\n\n${END_CARD_RULES}\n\nReply in ${LANG_NAME[lang] ?? 'English'}.\n\n${describeEndCard(card)}`,
        messages: turns.map((x) => ({ role: x.role, content: x.text })),
        output: Output.object({ schema: replySchema }),
    });
    return { ...res.output, costUsd: gatewayCost(res.providerMetadata) };
}
