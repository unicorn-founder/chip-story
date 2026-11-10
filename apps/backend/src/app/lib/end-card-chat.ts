// app/lib/end-card-chat.ts
//
// Designing the creator's end card by chat — what every hand reel ends on: one
// of the app's templates (apps/mobile/components/hand/end-card.tsx), the call
// to action, the line under the handle, the two brand colours, and a background
// drawn with Nano Banana. Used by the hand chat in the editor (an "end-card"
// operation, app/lib/hand-chat) and in the end card editor (app/api/brand/chat).
// It also moves and sounds: the card's length, how each element comes in, goes
// and loops, a music bed, sound effects and extra texts. Returns the change, never a whole card; the app applies
// it to the profile and can undo it.

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { gatewayCost } from '@/app/lib/gateway-cost';
import { onceMoreIfUnfit } from '@/app/lib/chat-retry';

/** The hand chat's model (app/lib/hand-chat imports this file, so it is read here, not imported). */
const MODEL = process.env.HAND_CHAT_MODEL ?? 'anthropic/claude-sonnet-5.5';

export const TEMPLATES = ['spotlight', 'black', 'brand', 'gradient', 'card', 'lower', 'poster', 'split', 'neon'] as const;

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

/**
 * A field the model may get wrong: a value out of range, not in the list or
 * the wrong shape is dropped, so one bad field never costs the whole answer
 * ("No object generated: response did not match schema"). The ranges still
 * reach the model in the schema; lengths are said in the descriptions and cut
 * by the apps.
 */
export const loose = <T extends z.ZodType>(s: T) => s.optional().catch(undefined);

/** One change to the end card: only the fields that change. */
export const endCardFields = {
    template: loose(z.enum(TEMPLATES)).describe('end-card: the layout.'),
    cta: loose(z.string()).describe('end-card: the call to action on its button, short (at most 40 characters).'),
    line: loose(z.string()).describe('end-card: the line under the handle ("Twitch · YouTube"), "" for none, at most 40 characters.'),
    primary: loose(hex).describe('end-card: the main brand colour, #RRGGBB.'),
    secondary: loose(hex).describe('end-card: the second brand colour, #RRGGBB.'),
    art: loose(z.string()).describe('end-card: a background to draw, in English, one vivid sentence (at most 300 characters); leave out to keep the current one.'),
    noArt: loose(z.boolean()).describe('end-card: true to remove the drawn background.'),
    handle: loose(z.string()).describe('end-card: the Instagram @handle, only when the player gives it.'),
    duration: loose(z.number().min(2).max(6)).describe('end-card: how long it runs, seconds.'),
    bgMove: loose(z.enum(['none', 'zoom-in', 'zoom-out', 'pan', 'drift', 'shake'])).describe('end-card: how the background art moves on its own, a slow camera move.'),
    bgFx: loose(z.array(z.enum(['embers', 'sparkles', 'snow', 'smoke', 'rain', 'glow'])).max(4)).describe('end-card: effects over the background, replacing the ones there; [] for none.'),
    bgStrength: loose(z.number().min(0.1).max(1)).describe('end-card: how strong the motion and effects are, 0.1–1.'),
    bgAnimate: loose(z.string()).describe('end-card: how the background art itself should come to life, in English, one sentence of at most 300 characters ("the dragon breathes fire, embers drift"); "none" to stop it.'),
    overlay: loose(z.union([z.number().min(0).max(1), z.literal('default')])).describe('end-card: how dark the layer between the background and the card is, 0–1 (lower shows more of the art), or "default" for the layout\'s own.'),
    anims: loose(z.array(z.object({
        element: z.enum(['avatar', 'handle', 'cta', 'line', 'all']),
        in: loose(z.enum(['none', 'fade', 'pop', 'slide', 'bounce', 'type'])),
        out: loose(z.enum(['none', 'fade'])),
        loop: loose(z.enum(['none', 'pulse', 'float', 'sway', 'wiggle', 'hop', 'spin'])),
        at: loose(z.number().min(0).max(6)),
        speed: loose(z.number().min(0.15).max(1.2)),
    })).max(6)).describe('end-card: how elements animate; only the fields that change.'),
    music: loose(z.string()).describe('end-card: a music id from the list, or "none".'),
    musicVolume: loose(z.number().min(0).max(1)),
    sounds: loose(z.array(z.object({ fx: z.string(), at: z.number().min(0).max(6) })).max(4)).describe('end-card: sound effects to add, ids from the list.'),
    clearSounds: loose(z.boolean()).describe('end-card: true to remove the sounds already on it (before adding any).'),
    texts: loose(z.array(z.object({ text: z.string(), position: z.enum(['top', 'middle', 'bottom']), anim: loose(z.enum(['none', 'fade', 'pop', 'slide', 'bounce', 'type'])), at: loose(z.number().min(0).max(6)) })).max(3)).describe('end-card: extra texts to add on top, each at most 40 characters.'),
    clearTexts: loose(z.boolean()).describe('end-card: true to remove the extra texts already on it.'),
    kit: loose(z.string()).describe('end-card: a style kit id from the kit list to draw the card in, or "none".'),
    kitPieces: loose(z.array(z.string()).max(3)).describe('end-card: pieces of that kit to add as layers: "mascot" or a sticker name from the kit list.'),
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
    /** How it moves and sounds now. */
    design?: {
        duration: number;
        anims: Record<string, { in: string; out: string; loop: string; at: number; speed: number }>;
        music: string | null;
        sounds: { name: string; at: number }[];
        texts: string[];
        kit?: string | null;
        /** The layer over the background now, 0–1; null for a layout without one. */
        overlay?: number | null;
        /** How the background moves now; `animated` is the motion of its clip, if it has one. */
        bg?: { move: string; fx: string[]; strength: number; animated: string | null };
    };
    /** What the app has: music beds and sound effects, by id. */
    catalog?: { music: { id: string; name: string; mood: string }[]; sounds: { id: string; name: string }[]; kits?: { id: string; name: string; stickers: string[] }[] };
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
  The card goes out in public reels, so a character from a game, show, film
  or brand (a Pokémon, a superhero, a mascot) is never drawn, nor anything
  made to look like it: describe an original creature with its own shape and
  colours that keeps only the mood ("a storm dragon of black scales and blue
  lightning"), and say plainly in the reply that you can't draw that
  character itself, so you drew an original one. Never call it "<name>-style".
- "handle" only when they tell you their Instagram name. Without a handle the
  card can't show: ask for it.
It is also a short clip of its own:
- "duration" 2–6 seconds.
- The background can come alive. "bgMove" is a slow camera move over the art
  (zoom-in, zoom-out, pan, drift, shake, none) and "bgFx" effects over it
  (embers, sparkles, snow, smoke, rain, glow); "bgStrength" 0.1–1. Both are
  instant and free: use them whenever they want it livelier or more alive.
- "bgAnimate" makes the art itself move with a video model: describe the motion
  of what is in the picture in one English sentence ("the dragon flaps its wings
  and breathes fire, embers swirl"). It needs a background (art or a kit), takes
  one to two minutes and counts as one of their drawings, so only when they ask
  for the background or its characters to move. "none" stops it. The clip is a
  five-second loop with a still camera that keeps the middle calm for the card:
  a creature beats its wings, swoops, turns and breathes fire where it is, but
  it can't fly right across the card. Describe that motion, and when they ask
  for it to fly across, say so in a few words. Rewriting the motion doesn't
  change those limits, so don't promise more on a second try.
- "overlay": how dark the layer between the background and the card is, 0–1.
  Lower shows more of the art ("I want to see more of the background": go
  about 0.2 lower than now); "default" goes back to the layout's own. Lower and
  split have none.
- "anims": per element (avatar, handle, cta = the button, line, or all) how it
  comes in ("in": fade, pop, slide up, bounce, type = typewriter for text, none),
  goes ("out": fade at the end) and loops ("loop": pulse); "at" when it starts in
  seconds, "speed" how long it takes. Stagger them for a lively card (avatar at
  0, handle 0.2, button 0.45, line 0.65).
- "music": one id from the music list, "none" to remove it; "musicVolume" 0–1.
- "sounds": effects from the sound list by id, with "at" in seconds (a whoosh
  as the card comes in, a pop as the button lands). "clearSounds" first to
  replace what's there.
- "texts": up to three short extra lines on top ("GG", "Day 47 of the grind")
  at a position, with an animation; "clearTexts" to replace them.
- "kit": draw the card in one of the player's style kits (its own end card art
  and colours) by id from the kit list, "none" to go back; "kitPieces" adds
  that kit's "mascot" or stickers by name on top. When they mention a kit or
  want the card to match their style, use it.
Say in a sentence what you changed.
`.trim();

export function describeEndCard(c: EndCardNow): string {
    return [
        'The end card now:',
        `  handle ${c.handle ? `@${c.handle}` : 'none yet'}; template ${c.template}; art ${c.art ? 'a drawn background' : 'none'}`,
        `  call to action "${c.cta}"; line "${c.line}"; colours ${c.primary ?? 'from the reel style'} / ${c.secondary ?? 'orange'}`,
        ...(c.on === undefined ? [] : [`  this reel ${c.on ? 'ends on it' : 'has it turned off'}`]),
        ...(c.design ? [
            `  style kit ${c.design.kit ?? 'none'}; length ${c.design.duration}s; overlay ${c.design.overlay ?? 'none'}; background motion ${c.design.bg ? `${c.design.bg.move}, effects ${c.design.bg.fx.join(', ') || 'none'}, strength ${c.design.bg.strength}${c.design.bg.animated ? `, animated: "${c.design.bg.animated}"` : ''}` : 'none'}; music ${c.design.music ?? 'none'}; sounds ${c.design.sounds.map((x) => `${x.name} at ${x.at}s`).join(', ') || 'none'}; extra texts ${c.design.texts.map((x) => `"${x}"`).join(', ') || 'none'}`,
            ...Object.entries(c.design.anims).map(([k, a]) => `  ${k}: in ${a.in} at ${a.at}s over ${a.speed}s, out ${a.out}, loop ${a.loop}`),
        ] : []),
        ...(c.catalog ? [
            `Music list: ${c.catalog.music.map((m) => `${m.id} (${m.name}, ${m.mood})`).join('; ')}`,
            `Sound list: ${c.catalog.sounds.map((x) => `${x.id} (${x.name})`).join('; ')}`,
            `Kit list: ${c.catalog.kits?.length ? c.catalog.kits.map((k) => `${k.id} (${k.name}; stickers ${k.stickers.join(', ') || 'none'})`).join('; ') : 'none yet'}`,
        ] : []),
    ].join('\n');
}

const replySchema = z.object({
    change: z.object(endCardFields).describe('Only the fields that change; empty when nothing does.'),
    reply: z.string().describe('One or two short sentences: what you changed, or your one question.'),
    suggestions: z.array(z.string()).describe('Up to three short next requests, as the player would say them ("Make it neon", "A Vegas skyline behind it"). '),
});
export type EndCardReply = z.infer<typeof replySchema>;

const LANG_NAME: Record<string, string> = { en: 'English', de: 'German', es: 'Spanish', it: 'Italian', fr: 'French', pt: 'Portuguese' };

/** One turn of the end card chat in Your brand. */
export async function endCardChat(card: EndCardNow, turns: { role: 'user' | 'assistant'; text: string }[], lang: string): Promise<EndCardReply & { costUsd: number }> {
    const res = await onceMoreIfUnfit('brand/chat', () => generateText({
        abortSignal: AbortSignal.timeout(45_000),
        model: MODEL,
        system: `You help a poker creator design the end card of their short videos.\n\n${END_CARD_RULES}\n\nReply in ${LANG_NAME[lang] ?? 'English'}.\n\n${describeEndCard(card)}`,
        messages: turns.map((x) => ({ role: x.role, content: x.text })),
        output: Output.object({ schema: replySchema }),
    }));
    return { ...res.output, suggestions: res.output.suggestions.slice(0, 3), costUsd: gatewayCost(res.providerMetadata) };
}
