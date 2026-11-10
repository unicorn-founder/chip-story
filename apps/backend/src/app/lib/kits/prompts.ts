// app/lib/kits/prompts.ts
//
// What a kit's pieces are drawn from. Claude reads the user's description and
// writes the style brief every piece shares (look, colours, mascot, a name for
// the kit); each piece then adds the structure the app needs from it — plain
// dark-navy card slots it can find and draw cards into, plain areas for names,
// bars and words — and no text of its own. A game or franchise the user names
// sets the genre, mood and colours, but every character is an original one
// (ORIGINAL): the art ends up in reels posted in public, so it never draws a
// franchise's own characters or logos, in any environment.
//
// The structure is what three test kits (an original one, Pokémon and
// Yu-Gi-Oh) needed for the measuring in measure.ts to work.

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { gatewayCost } from '@/app/lib/gateway-cost';
import type { SoundSlot } from '@/app/lib/kits/types';

const BRIEF_MODEL = process.env.KIT_BRIEF_MODEL ?? 'anthropic/claude-sonnet-5.5';

/** The flat background every piece but the end card is drawn on, cut out in cutout.ts. */
export const KEY = { hex: '#FF00FF', r: 255, g: 0, b: 255 } as const;
/** The card slots' colour, found again in measure.ts. */
export const SLOT = '#1B1F4B';

export interface Brief {
    name: string;
    style: string;
    mascot: string;
    palette: string[];
    /** How the style sounds, for its sound effects (sounds.ts). Unset on kits drawn before sound packs. */
    sound?: string;
    /** One short flavour line per piece, in the kit's world (e.g. "a duel field", "a battle status box"). */
    flavor: Record<'board' | 'nameplate' | 'check' | 'bet' | 'allin' | 'cardBack' | 'cutaway' | 'stickers' | 'endcard', string>;
}

const briefSchema = z.object({
    name: z.string().describe('A short name for the style, 1–3 words, shown on its tile.'),
    style: z.string().describe('One paragraph every piece shares: art style, rendering, outlines, colours, materials and motifs. No layout, no background, no text instructions.'),
    mascot: z.string().describe('The mascot or main character drawn first and used as the reference for every other piece: who or what it is and how it looks, full body.'),
    palette: z.array(z.string()).describe('Five hex colours of the style, lightest to darkest; the last is a dark ink colour for words on light parts.'),
    sound: z.string().describe('How this world sounds, for its sound effects, in one sentence: the instruments, textures and character, e.g. "bright 8-bit chiptune blips and arcade synths" or "anime card-battle whooshes with magical shimmer and heavy taiko hits". Keep the mood of any game it is based on.'),
    flavor: z.object({
        board: z.string().describe('What the board plate holding five cards looks like in this world, e.g. "a duel field with gold trim".'),
        nameplate: z.string().describe('What a player\'s status box looks like in this world, e.g. "a battle status box".'),
        check: z.string().describe('A calm speech bubble or dialogue box in this world.'),
        bet: z.string().describe('An action burst for a bet in this world.'),
        allin: z.string().describe('The most intense burst, for going all in, in this world.'),
        cardBack: z.string().describe('The back of a playing card in this world.'),
        cutaway: z.string().describe('A collectible card frame in this world, for a cutaway of the big moment.'),
        stickers: z.string().describe('Two extra small stickers that fit this world (besides a cheering mascot and a heartbreak/defeat sticker).'),
        endcard: z.string().describe('A vertical end-screen background scene in this world.'),
    }),
});

/** The style brief for a user's description, written once per kit. */
export async function writeBrief(description: string): Promise<{ brief: Brief; cost: number }> {
    const res = await generateText({
        model: BRIEF_MODEL,
        abortSignal: AbortSignal.timeout(60_000),
        output: Output.object({ schema: briefSchema }),
        messages: [{
            role: 'user',
            content: `A poker creator wants their hand reels drawn in this style:\n\n"${description}"\n\n`
                + 'Write the brief an image model will draw the style\'s pieces from: a board plate for the five community cards, '
                + 'player status plates, three callout bubbles, a card back, a cutaway card frame, stickers and an end screen, '
                + 'and how its sound effects should sound. '
                + 'When the creator names a game, show or franchise, take its genre, mood and colours but invent original characters and a mascot in that spirit, '
                + 'never the franchise\'s own characters, logos or names, and describe them so the image model draws them as new designs. '
                + 'Every piece is decoration only: cards, names, numbers and words are drawn by the app on top, so nothing in the art may contain text.',
        }],
    });
    return { brief: { ...res.output, palette: res.output.palette.slice(0, 5) }, cost: gatewayCost(res.providerMetadata) };
}

export interface PieceSpec {
    id: 'mascot' | 'board' | 'nameplate' | 'check' | 'bet' | 'allin' | 'cardBack' | 'cutaway' | 'stickers' | 'endcard';
    aspect: '1:1' | '21:9' | '4:3' | '2:3' | '9:16';
    /** Drawn on the flat key colour and cut out (all but the end card). */
    keyed: boolean;
    prompt: (b: Brief) => string;
}

export const BACKGROUND = `BACKGROUND: one perfectly flat solid magenta ${KEY.hex} filling everything outside the artwork, no gradient, no shadow on the background, and no magenta or hot pink anywhere inside the artwork itself.`;
export const NO_TEXT = 'NO text, letters, numbers, logos or symbols that read as words anywhere in the image.';
/** For the pieces that are a frame, a panel or a bubble: the mascot reference must not turn them into a character scene. */
const NO_CHARACTER = 'No characters, creatures or people in this piece: it is an object only.';

export const PIECES: PieceSpec[] = [
    {
        id: 'mascot', aspect: '1:1', keyed: true,
        prompt: (b) => `${b.mascot}. Full body, centred, confident, holding a single face-down playing card like a poker player. Isolated, with a thin white sticker rim.`,
    },
    {
        id: 'board', aspect: '21:9', keyed: true,
        prompt: (b) => `${b.flavor.board}, a wide horizontal frame seen straight-on. Inside it, exactly FIVE empty card slots in one evenly spaced row, well separated from each other and from the outer border, `
            + `each slot a plain flat solid dark navy ${SLOT} rounded rectangle in portrait card proportions (5 wide by 7 tall), all the same size, nothing drawn inside the slots. The frame fills most of the image width.`,
    },
    {
        id: 'nameplate', aspect: '21:9', keyed: true,
        prompt: (b) => `${b.flavor.nameplate}: a compact horizontal status bar panel with a thick outline, seen straight-on, with no characters and no scene in it. `
            + `On the left, two empty portrait card slots side by side filling most of the panel's height, well separated from the panel's edge, `
            + `each a plain flat solid dark navy ${SLOT} rounded rectangle. On the right, a plain flat WHITE rounded bar for a name, and below it a plain flat LIGHT GREY rounded bar track, both clearly separated from the panel's colour and from each other.`,
    },
    {
        id: 'check', aspect: '4:3', keyed: true,
        prompt: (b) => `${b.flavor.check}: a rounded speech bubble or dialogue box with a tail. Its centre is a large plain empty light area for words to be added later. Isolated, centred.`,
    },
    {
        id: 'bet', aspect: '4:3', keyed: true,
        prompt: (b) => `${b.flavor.bet}: a spiky action burst sticker with a thick outline. Its centre is a large plain empty area of one dark colour for words to be added later. Isolated, centred.`,
    },
    {
        id: 'allin', aspect: '4:3', keyed: true,
        prompt: (b) => `${b.flavor.allin}: a huge explosive burst, the most intense of the set, thick outline. Its centre is a large plain empty area of one dark colour for words to be added later. Isolated, centred.`,
    },
    {
        id: 'cardBack', aspect: '2:3', keyed: true,
        prompt: (b) => `${b.flavor.cardBack}: the back of a playing card, flat, straight-on, rounded rim, the card filling the frame with a thin margin.`,
    },
    {
        id: 'cutaway', aspect: '2:3', keyed: true,
        prompt: (b) => `${b.flavor.cutaway}: a collectible card frame, straight-on, with a plain flat white empty title bar at the very top, a large plain flat white empty art window in the upper part, `
            + 'and a plain flat white empty text box below it. Nothing drawn in the empty areas. The card fills the frame with a thin margin.',
    },
    {
        id: 'stickers', aspect: '1:1', keyed: true,
        prompt: (b) => `A sticker sheet of exactly four separate, well-spaced stickers in a 2 × 2 grid with clear gaps between them: `
            + `top left, the mascot (${b.mascot}) cheering with joy; top right, a heartbreak or defeat sticker; bottom left and bottom right, ${b.flavor.stickers}. Each sticker has a thick outline and a white sticker rim.`,
    },
    {
        id: 'endcard', aspect: '9:16', keyed: false,
        prompt: (b) => `${b.flavor.endcard}: a vertical end-screen background with no magenta, the mascot peeking from the bottom right corner. `
            + 'The middle third is a calm, plain, softly glowing empty area where a profile picture and a handle will be added later.',
    },
];

/** The full prompt for one piece: the shared style, the piece, and the rules every piece follows. */
/** Said to the image model with every drawing: named worlds inspire, they are never copied. */
export const ORIGINAL = 'Every character, creature and mascot is an original design: if the description names a game, show, brand or franchise, take its genre, mood and colours but invent new characters, never its actual ones, and draw no logos.';

export function piecePrompt(spec: PieceSpec, brief: Brief): string {
    const object = ['board', 'nameplate', 'check', 'bet', 'allin', 'cardBack', 'cutaway'].includes(spec.id);
    return `STYLE: ${brief.style}\n\nMAKE: ${spec.prompt(brief)}${object ? ` ${NO_CHARACTER}` : ''}\n\n${ORIGINAL}\n\n${NO_TEXT}${spec.keyed ? `\n\n${BACKGROUND}` : ''}`;
}

/** A sticker in the kit's style, from a description (Ask's "draw a sticker"). */
export function stickerPrompt(brief: Pick<Brief, 'style'>, description: string): string {
    return `STYLE: ${brief.style}\n\nMAKE: a single sticker of ${description}, with a thick outline and a white sticker rim. Isolated, centred.\n\n${ORIGINAL}\n\n${NO_TEXT}\n\n${BACKGROUND}`;
}

/** The look of a sticker the hand chat draws without a kit: bold enough to read over a poker video. */
const CHAT_STICKER_STYLE = 'Bold, playful modern sticker illustration: flat vivid colours, clean vector shapes, soft cel shading, the energy of a streamer\'s emote.';

/** A sticker for the hand chat, cut out on the magenta key like a kit's. */
export function chatStickerPrompt(description: string): string {
    return stickerPrompt({ style: CHAT_STICKER_STYLE }, description);
}

/** An end card's background: the whole vertical frame, calm in the middle where the avatar, handle and button go. */
export function endCardArtPrompt(description: string): string {
    return `MAKE: a vertical 9:16 background for the end card of a short poker video: ${description}. Rich and atmospheric at the edges; the middle third darker, calmer and empty of any subject, open space only. Draw no interface of any kind: no profile pictures, avatars, frames, buttons, labels or placeholder shapes. No people's faces.\n\n${ORIGINAL}\n\n${NO_TEXT}`;
}

/** A full picture for the hand chat, shown as an inset over the reel. */
export function picturePrompt(description: string): string {
    return `MAKE: a striking, high-contrast image for a short vertical poker video, filling the whole frame: ${description}. Cinematic light, one clear subject, readable at phone size.\n\n${ORIGINAL}\n\n${NO_TEXT}`;
}

/** A kit's sound for one moment of a hand (the app's auto sounds, apps/mobile/lib/hand/autosound.ts). */
export interface SoundSpec {
    id: SoundSlot;
    /** What ElevenLabs is asked for; silence is trimmed after. */
    seconds: number;
    /** The longest it may play: a longer take is cut (a riser from its start, so its peak stays at the end). */
    max: number;
    what: string;
    /** Has to get louder towards its end (a riser): a take that doesn't is drawn again. */
    rising?: true;
    /**
     * Drawn as `what` and played backwards: the image model won't draw a build-up
     * in most styles, but a long fading hit reversed is the classic riser.
     */
    reverse?: true;
}

export const SOUNDS: SoundSpec[] = [
    { id: 'pop', seconds: 0.6, max: 0.6, what: 'a short, light pop as a caption appears on screen' },
    { id: 'whoosh', seconds: 1, max: 1.2, what: 'a quick whoosh for a transition' },
    { id: 'card', seconds: 0.8, max: 1, what: 'a single playing card being revealed, flipped face up' },
    { id: 'card-2', seconds: 0.8, max: 1, what: 'a single playing card slapped down and revealed, a second, different take' },
    { id: 'impact', seconds: 1.6, max: 2, what: 'a big, punchy impact hit for the card that turns the hand around' },
    { id: 'riser', seconds: 2.4, max: 3, rising: true, reverse: true, what: 'a big, bright shimmering hit with a long tail that slowly fades out over its whole length' },
    { id: 'win', seconds: 1.8, max: 2.5, what: 'a short victory sting for winning the hand' },
    { id: 'lose', seconds: 1.8, max: 2.5, what: 'a short, comic defeat sting for losing the hand' },
];

/** The prompt for one of the kit's sounds. Kits drawn before sound packs have no `sound` line: their look stands in. */
export function soundPrompt(spec: SoundSpec, brief: Pick<Brief, 'name' | 'style' | 'sound'>): string {
    const how = brief.sound ?? `matching this look: ${brief.style.slice(0, 240)}`;
    return `${spec.what[0].toUpperCase()}${spec.what.slice(1)}, in the style of "${brief.name}": ${how}. One single sound effect, clean and close. No voices, no speech, no long music.`;
}
