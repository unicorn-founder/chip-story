// app/lib/runout/read-runout.ts
//
// Reads a poker all-in runout from a phone video: both players' hole cards, the
// five board cards in deal order, and the moment each street is face up. Feeds
// the runout reel (overlay + equity per street), which the app renders itself.
//
// INPUT is a frame mosaic, not a video. The client samples the video at a fixed
// rate and tiles the frames row by row into one JPEG (ffmpeg's `tile` filter:
// the app has ffmpeg-kit, scripts/runout-read.mjs uses ffmpeg). One upload, no
// video decoding on Vercel, and frame i sits at a known time, i / fps.
//
// TWO MODEL CALLS, because one cannot do both jobs well within a sane image
// budget:
//
//   1. Overview — every frame (or every other, past MAX_OVERVIEW_FRAMES) at low
//      resolution. Enough to see WHEN cards turn face up and roughly WHAT they
//      are, and to pick the frames where each hand is clearest.
//   2. Verify — full-resolution frames only around each reveal plus the chosen
//      clearest frames. Re-reads every card with a confidence, and settles the
//      first face-up frame per street.
//
// A card both passes agree on and pass 2 calls "high" is reported as sure.
// Anything else is flagged, and the app's confirm screen must make the user
// look at it — that, not a bigger model, is what makes a wrong read harmless.
//
// "near" / "far" are by distance from the camera. The person filming is almost
// always the near hand, so the app should default near = "me" and let the user
// swap.

import sharp from 'sharp';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { ALL_CARDS, CardCode } from '@/app/lib/runout/equity';

/** Gateway model string. Overridable for A/B runs without a deploy. */
export const RUNOUT_MODEL = process.env.RUNOUT_MODEL ?? 'anthropic/claude-sonnet-5.5';

/** Past this, the overview takes every other frame. ~60 small frames is ~6K tokens. */
const MAX_OVERVIEW_FRAMES = 60;
const OVERVIEW_WIDTH = 320;
/** Frames before / after each overview reveal that the verify pass looks at, in
 *  overview steps. The overview can be a whole step late on top of its own
 *  misjudgement, so the window has to scale with the step: a fixed ±4 frames
 *  cut the turn off at the window's edge on the first real clip. */
const VERIFY_BEFORE_STEPS = 2;
const VERIFY_AFTER_STEPS = 1;
const CALL_TIMEOUT_MS = 50_000;

export interface MosaicSpec {
    /** Frames per second the video was sampled at. */
    fps: number;
    /** Tiles per row in the mosaic. */
    cols: number;
    /** Real frames in the mosaic; the last row may be padded with blanks. */
    frameCount: number;
}

const card = z.enum(ALL_CARDS as [CardCode, ...CardCode[]]);
const maybeCard = card.nullable();
const frameNo = z.number().int().nonnegative().nullable();

const overviewSchema = z.object({
    near: z.array(maybeCard).length(2).describe('Hole cards of the player closest to the camera.'),
    far: z.array(maybeCard).length(2).describe('Hole cards of the player farther from the camera.'),
    board: z.array(maybeCard).length(5).describe('Board cards in deal order: flop (3), turn, river.'),
    flopFrame: frameNo,
    turnFrame: frameNo,
    riverFrame: frameNo,
    nearClearestFrame: frameNo,
    farClearestFrame: frameNo,
    boardClearestFrame: frameNo,
    notes: z.string().describe('Anything unusual: cards never shown, a camera pan, more than two hands.'),
});
type Overview = z.infer<typeof overviewSchema>;

const readCard = z.object({ card: maybeCard, confidence: z.enum(['high', 'low']) });
const verifySchema = z.object({
    near: z.array(readCard).length(2),
    far: z.array(readCard).length(2),
    board: z.array(readCard).length(5),
    flopFrame: frameNo,
    turnFrame: frameNo,
    riverFrame: frameNo,
    notes: z.string(),
});
type Verify = z.infer<typeof verifySchema>;

export type Street = 'flop' | 'turn' | 'river';

export interface RunoutRead {
    near: (CardCode | null)[];
    far: (CardCode | null)[];
    board: (CardCode | null)[];
    /** Per slot: true when both passes agree and the verify pass is confident. */
    sure: { near: boolean[]; far: boolean[]; board: boolean[] };
    reveals: Record<Street, { frame: number; t: number } | null>;
    /** Human-readable reasons the confirm screen should stop the user. */
    flags: string[];
    notes: string[];
    model: string;
    usage: { inputTokens: number; outputTokens: number; calls: number };
}

const RULES = `
Card codes are rank then suit: ranks 2 3 4 5 6 7 8 9 T J Q K A (T = ten), suits
s h d c. Examples: "As" ace of spades, "Td" ten of diamonds, "9c" nine of clubs.

Use null for any card you cannot read with certainty. A wrong card is far worse
than a missing one: the user confirms every card afterwards, and a null tells
them where to look. Never guess a suit from the colour alone — hearts and
diamonds are both red, spades and clubs both black.

Cards are often rotated, seen at a steep angle, or upside down because they
face another seat. Read them anyway: every card prints its rank and suit in two
opposite corners. For a 6 or 9 that could be either way up, count the pips — a
six has two columns of three, a nine has four, one in the middle, then four.

Frames are numbered; frame N was captured at N divided by the sampling rate.
A street's frame is the FIRST frame in which all of that street's cards lie
face up on the table — not the frame where the dealer starts turning them, but
also not later than that: count them as face up even while the dealer's hand
still partly covers them or is spreading them. The overlay shows the cards at
this moment, so a late frame makes it lag behind the video. Use null if that
street is never dealt in the clip.

The board cards are dealt as a flop of three, then the turn, then the river.
Report them in that order. When the flop lies in a row, keep the left-to-right
(or top-to-bottom) order as seen; the turn and river are the cards that appear
later.
`.trim();

async function sliceTiles(mosaic: Buffer, spec: MosaicSpec) {
    const meta = await sharp(mosaic).metadata();
    if (!meta.width || !meta.height) throw new Error('Mosaic has no dimensions.');
    const rows = Math.ceil(spec.frameCount / spec.cols);
    const w = Math.floor(meta.width / spec.cols), h = Math.floor(meta.height / rows);
    if (w < 64 || h < 64) throw new Error(`Mosaic tiles are ${w}x${h}; check cols/frameCount.`);
    return {
        w, h,
        /** JPEG of frame i, optionally downscaled to `width`. */
        tile: (i: number, width?: number) =>
            sharp(mosaic)
                .extract({ left: (i % spec.cols) * w, top: Math.floor(i / spec.cols) * h, width: w, height: h })
                .resize(width && width < w ? { width } : undefined)
                .jpeg({ quality: 82 })
                .toBuffer(),
    };
}

type Part =
    | { type: 'text'; text: string }
    | { type: 'image'; image: string; mediaType: 'image/jpeg' };

async function framesContent(frames: number[], spec: MosaicSpec, tile: (i: number) => Promise<Buffer>): Promise<Part[]> {
    const images = await Promise.all(frames.map(tile));
    return frames.flatMap((f, k) => [
        { type: 'text' as const, text: `Frame ${f} (t=${(f / spec.fps).toFixed(2)}s):` },
        { type: 'image' as const, image: images[k].toString('base64'), mediaType: 'image/jpeg' as const },
    ]);
}

async function ask<T>(schema: z.ZodType<T>, content: Part[], usage: RunoutRead['usage']): Promise<T> {
    let lastError: unknown;
    const deadline = Date.now() + CALL_TIMEOUT_MS * 1.6;
    for (let attempt = 1; attempt <= 2; attempt++) {
        const remaining = deadline - Date.now();
        if (remaining < 10_000) break;
        try {
            const res = await generateText({
                abortSignal: AbortSignal.timeout(Math.min(CALL_TIMEOUT_MS, remaining)),
                model: RUNOUT_MODEL,
                messages: [{ role: 'user', content }],
                output: Output.object({ schema }),
            });
            usage.calls++;
            usage.inputTokens += res.usage.inputTokens ?? 0;
            usage.outputTokens += res.usage.outputTokens ?? 0;
            return res.output;
        } catch (e) {
            lastError = e;
            console.warn(`[runout] model call attempt ${attempt} failed`, e instanceof Error ? e.message.slice(0, 120) : e);
        }
    }
    // Surface it — a failing gateway (402 when credit runs out) must not look
    // like "no cards visible", which is how the chip OCR once hid an outage.
    throw new Error(`Card reading failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function overviewFrames(spec: MosaicSpec): number[] {
    const step = Math.ceil(spec.frameCount / MAX_OVERVIEW_FRAMES);
    const out: number[] = [];
    for (let i = 0; i < spec.frameCount; i += step) out.push(i);
    if (out[out.length - 1] !== spec.frameCount - 1) out.push(spec.frameCount - 1);
    return out;
}

function verifyFrames(o: Overview, spec: MosaicSpec): number[] {
    const set = new Set<number>();
    const clamp = (f: number) => Math.max(0, Math.min(spec.frameCount - 1, f));
    const step = Math.ceil(spec.frameCount / MAX_OVERVIEW_FRAMES);
    for (const f of [o.flopFrame, o.turnFrame, o.riverFrame]) {
        if (f === null) continue;
        for (let d = -(VERIFY_BEFORE_STEPS * step + 2); d <= VERIFY_AFTER_STEPS * step + 1; d++) set.add(clamp(f + d));
    }
    for (const f of [o.nearClearestFrame, o.farClearestFrame, o.boardClearestFrame]) if (f !== null) set.add(clamp(f));
    // The finished board almost always sits still at the end of the clip, and
    // that is where it is sharpest. The overview does not reliably pick it as
    // the clearest board frame, and without it the verify pass refused a board
    // that was perfectly legible.
    const last = spec.frameCount - 1;
    for (const f of [last, last - Math.round(spec.fps / 2), last - Math.round(spec.fps)]) set.add(clamp(f));
    return [...set].sort((a, b) => a - b);
}

export async function readRunout(
    mosaic: Buffer,
    spec: MosaicSpec,
    onPhase?: (phase: string, detail?: Record<string, unknown>) => void,
): Promise<RunoutRead> {
    const { tile } = await sliceTiles(mosaic, spec);
    const usage = { inputTokens: 0, outputTokens: 0, calls: 0 };

    // ── Pass 1: overview ────────────────────────────────────────────────────
    const ovFrames = overviewFrames(spec);
    const overview = await ask(overviewSchema, [
        {
            type: 'text',
            text: `
These ${ovFrames.length} frames are sampled at ${spec.fps / Math.ceil(spec.frameCount / MAX_OVERVIEW_FRAMES)} per second
from a phone video of a heads-up poker all-in: both players' hole cards are face
up on the table and the dealer deals the board. Frames are small; read what you
can and pick the frames where each set of cards is clearest, so they can be
looked at again in full resolution.

${RULES}
            `.trim(),
        },
        ...(await framesContent(ovFrames, spec, (i) => tile(i, OVERVIEW_WIDTH))),
        { type: 'text', text: 'Report the hole cards, the board, the first face-up frame of each street, and the clearest frames.' },
    ], usage);
    onPhase?.('overview', { frames: ovFrames.length, overview });

    // ── Pass 2: verify at full resolution ───────────────────────────────────
    const vFrames = verifyFrames(overview, spec);
    const verify: Verify = await ask(verifySchema, [
        {
            type: 'text',
            text: `
These are full-resolution frames from a phone video of a heads-up poker all-in,
sampled at ${spec.fps} per second. They are the frames around each moment a
street was dealt, plus the frames where each player's hole cards are clearest.

A first look at smaller frames read:
  near player (closest to camera): ${fmt(overview.near)}
  far player: ${fmt(overview.far)}
  board in deal order: ${fmt(overview.board)}
  flop / turn / river first face up at frames ${overview.flopFrame} / ${overview.turnFrame} / ${overview.riverFrame}

That first look may be wrong. Read every card again yourself from these frames,
and give each a confidence: "high" only when rank AND suit are clearly legible
in at least one frame here. Settle the exact first face-up frame of each street.

${RULES}
            `.trim(),
        },
        ...(await framesContent(vFrames, spec, (i) => tile(i))),
    ], usage);
    onPhase?.('verify', { frames: vFrames.length });

    return merge(overview, verify, spec, usage);
}

const fmt = (cards: (string | null)[]) => cards.map((c) => c ?? '??').join(' ');

function merge(o: Overview, v: Verify, spec: MosaicSpec, usage: RunoutRead['usage']): RunoutRead {
    const flags: string[] = [];
    const slot = (name: string, first: (CardCode | null)[], second: { card: CardCode | null; confidence: 'high' | 'low' }[]) => {
        const cards = second.map((s) => s.card);
        // A null from the low-resolution overview is "too small to read", not a
        // disagreement, so a confident full-resolution read still counts as sure.
        const sure = second.map((s, i) => s.card !== null && s.confidence === 'high' && (first[i] === null || s.card === first[i]));
        second.forEach((s, i) => {
            if (s.card === null) flags.push(`${name} card ${i + 1} could not be read.`);
            else if (s.card !== first[i] && first[i] !== null) flags.push(`${name} card ${i + 1}: read as ${first[i]}, then ${s.card}.`);
            else if (s.confidence === 'low') flags.push(`${name} card ${i + 1} (${s.card}) is uncertain.`);
        });
        return { cards, sure };
    };
    const near = slot('Near hand', o.near, v.near);
    const far = slot('Far hand', o.far, v.far);
    const board = slot('Board', o.board, v.board);

    const all = [...near.cards, ...far.cards, ...board.cards].filter((c): c is CardCode => c !== null);
    const dupes = all.filter((c, i) => all.indexOf(c) !== i);
    if (dupes.length) {
        flags.push(`The same card was read twice: ${[...new Set(dupes)].join(', ')}.`);
        // A duplicate means at least one read is wrong and we cannot tell which.
        for (const group of [near, far, board]) group.cards.forEach((c, i) => { if (c && dupes.includes(c)) group.sure[i] = false; });
    }

    const reveal = (street: Street, a: number | null, b: number | null) => {
        const f = b ?? a;
        if (f === null) { flags.push(`No ${street} found in the clip.`); return null; }
        if (a !== null && b !== null && Math.abs(a - b) > Math.ceil(spec.frameCount / MAX_OVERVIEW_FRAMES) + 1) {
            flags.push(`The ${street} timing is uncertain (frame ${a} vs ${b}).`);
        }
        return { frame: f, t: Math.round((f / spec.fps) * 100) / 100 };
    };
    const reveals = {
        flop: reveal('flop', o.flopFrame, v.flopFrame),
        turn: reveal('turn', o.turnFrame, v.turnFrame),
        river: reveal('river', o.riverFrame, v.riverFrame),
    };
    if (reveals.flop && reveals.turn && reveals.turn.frame <= reveals.flop.frame) flags.push('Turn appears before the flop.');
    if (reveals.turn && reveals.river && reveals.river.frame <= reveals.turn.frame) flags.push('River appears before the turn.');

    return {
        near: near.cards, far: far.cards, board: board.cards,
        sure: { near: near.sure, far: far.sure, board: board.sure },
        reveals, flags,
        notes: [o.notes, v.notes].filter(Boolean),
        model: RUNOUT_MODEL, usage,
    };
}
