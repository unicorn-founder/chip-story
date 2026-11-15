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
//      are, and to pick the frames where each hand is clearest. It also boxes
//      where the cards lie; with pass 2's board boxes these come back as
//      `cardBoxes`, so the reel's overlays can be kept off the cards.
//   2. Verify — full-resolution frames only around each reveal plus the chosen
//      clearest frames. Re-reads every card with a confidence, and settles the
//      first face-up frame per street.
//
//   3. Board zoom — the board is the smallest thing in the clip and usually the
//      farthest from the camera: on a 464px-wide phone clip its cards are ~25px
//      tall, and the verify pass refused all five. Pass 2 also reports where
//      the board lies in a few settled frames; those regions are cropped,
//      enlarged and read again. Enlarging adds no detail, but the model sees
//      each card across many more image pixels, and that is what read it.
//      RUNOUT_ZOOM=0 turns it off for A/B runs.
//
// A card both passes agree on and pass 2 calls "high" is reported as sure; on
// the board, a confident zoom read that no other confident read contradicts.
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
import { gatewayCost } from '@/app/lib/gateway-cost';

/** Gateway model string. Overridable for A/B runs without a deploy. */
export const RUNOUT_MODEL = process.env.RUNOUT_MODEL ?? 'anthropic/claude-sonnet-5.5';
const RUNOUT_ZOOM = process.env.RUNOUT_ZOOM !== '0';
/** Each pass can run on its own model. The zoom call sends only a handful of
 *  small crops, so Opus costs little there (~$0.04 a clip) and reads the blurry
 *  board best; Sonnet stays on the overview and verify. Measured on 5 clips:
 *  Sonnet + Opus zoom ~$0.16 a clip, Opus throughout ~$0.26 and no better, and a
 *  different model per pass is what makes the verify/zoom agreement in
 *  zoomSlot() independent evidence (Opus throughout twice marked a wrong Qc
 *  sure). Haiku for the overview mistimed streets and was dropped. */
const RUNOUT_OVERVIEW_MODEL = process.env.RUNOUT_OVERVIEW_MODEL;
const RUNOUT_ZOOM_MODEL = process.env.RUNOUT_ZOOM_MODEL ?? 'anthropic/claude-opus-5.5';
/** Anthropic effort for every call; unset leaves the model's default (high on
 *  Sonnet 5.5, medium on Opus 5.5), and that is the setting to keep. low and
 *  medium cut a read to 12-28s but lost the street timing and read the board
 *  in reverse order (5/9 on a clip the default reads 9/9). */
const RUNOUT_EFFORT = process.env.RUNOUT_EFFORT as Effort | undefined;
type Effort = 'low' | 'medium' | 'high';

/** Per-call overrides for A/B runs; the route only accepts them with the eval key. */
export interface ReadOptions {
    model?: string;
    overviewModel?: string;
    zoomModel?: string;
    zoom?: boolean;
    effort?: Effort;
    verifyCrops?: boolean;
    /** The caller's tally, so a read that fails after some calls still says what it spent. */
    usage?: ReadUsage;
    /** Stops the read (the app's Cancel, app/api/runout/cancel): the call in flight is aborted and no further call is made. */
    signal?: AbortSignal;
}

/** Verify on crops of the board and each hand instead of whole frames. Whole
 *  frames are most of a read's tokens, and nearly all of each one is table,
 *  chips and people. The overview locates the cards; frames it gave no box for
 *  are still sent whole. RUNOUT_VERIFY_CROPS=1 turns it on. */
const RUNOUT_VERIFY_CROPS = process.env.RUNOUT_VERIFY_CROPS === '1';
/** Margin around an overview box, as a fraction of its size. Overview boxes
 *  come from 320px frames and the camera moves between them, so they are
 *  generous; the board's also has to leave room for cards still to come. */
const CROP_MARGIN = { near: 0.35, far: 0.35, board: 0.5 } as const;
/** A crop never covers less than this fraction of the frame on either axis. */
const CROP_MIN_FRACTION = 0.3;
/** Long edge of a verify crop: small crops are enlarged, which is what made
 *  the zoom pass read the board, and none costs more than ~350 tokens. */
const CROP_LONG_EDGE = 512;

/** Board crops for the zoom pass: at most this many, enlarged to this long edge. */
const MAX_ZOOM_CROPS = 5;
const ZOOM_LONG_EDGE = 1200;
/** Margin added around the reported board box, as a fraction of its size.
 *  Model boxes are loose and sometimes clip the outer card. */
const ZOOM_MARGIN = 0.25;

/** Past this, the overview takes every other frame. ~60 small frames is ~6K tokens. */
const MAX_OVERVIEW_FRAMES = 60;
const OVERVIEW_WIDTH = 320;
/** Frames before / after each overview reveal that the verify pass looks at, in
 *  overview steps. The overview can be a whole step late on top of its own
 *  misjudgement, so the window has to scale with the step: a fixed ±4 frames
 *  cut the turn off at the window's edge on the first real clip. */
const VERIFY_BEFORE_STEPS = 2;
const VERIFY_AFTER_STEPS = 1;
/** One model call. A verify call carries 40–70K tokens of frames; on a slow
 *  gateway morning those took 76–155s for the whole read, and a 50s cap failed
 *  half the clips in an A/B run. The route's maxDuration has to cover three. */
const CALL_TIMEOUT_MS = 90_000;

export interface MosaicSpec {
    /** Frames per second the video was sampled at. */
    fps: number;
    /** Tiles per row in the mosaic. */
    cols: number;
    /** Real frames in the mosaic; the last row may be padded with blanks. */
    frameCount: number;
}

/** Face-up hands beyond near and far the reader reports: up to a six-way pot. */
const MAX_OTHERS = 4;

/** Frames the overview may ask to have looked at again. It used to put these
 *  in its notes ("re-check around frames 84, 105, 120 and 138"), which nothing
 *  read; on that clip they were exactly the deal the verify pass never saw. */
const MAX_RECHECK = 8;
/** Most frames added to cover a stretch where the overview saw board cards but
 *  timed no street. ~800 tokens each at 576px, so a miss costs ~16K more. */
const MAX_GAP_FRAMES = 20;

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
    boardClearestFrame: frameNo.describe(
        'The frame where the most board cards lie face up and still, even if they are too small to read here: '
        + 'it is where they are read again. Null only if no board card is ever in view.',
    ),
    nearShownFrame: frameNo.describe('First frame in which the near hand is face up. 0 if face up from the start.'),
    farShownFrame: frameNo.describe('First frame in which the far hand is face up, e.g. at showdown. Null if never shown.'),
    others: z.array(z.object({
        cards: z.array(maybeCard).length(2),
        shownFrame: frameNo.describe('First frame in which this hand is face up.'),
        clearestFrame: frameNo,
        where: z.string().describe('Where this hand lies, e.g. "top left, by the yellow wristband", so the next pass finds the same hand.'),
    })).max(MAX_OTHERS).describe(
        'Hole cards of every OTHER player whose hand is turned face up in the clip, beyond the near and far player: '
        + 'a third or fourth player all in, or shown at showdown. Empty for a hand between two players.',
    ),
    recheckFrames: z.array(z.number().int().nonnegative()).max(MAX_RECHECK).describe(
        'Frames worth a second look at full resolution: where cards are dealt, turned over or lie face up but are '
        + 'too small to read or to time here. Empty if everything above is settled.',
    ),
    notes: z.string().describe('Anything unusual: cards never shown, a mucked hand, a camera pan.'),
});
type Overview = z.infer<typeof overviewSchema>;

const box = z.array(z.number().min(0).max(1)).length(4);
/** 'other' is any further hand; the overview gives no box for it, so its frames go whole. */
type Region = 'near' | 'far' | 'board' | 'other';
type BoxedRegion = Exclude<Region, 'other'>;
const overviewRegionsSchema = overviewSchema.extend({
    regions: z.array(z.object({
        frame: z.number().int().nonnegative(),
        near: box.nullable(),
        far: box.nullable(),
        board: box.nullable(),
    })).describe(
        'For up to 10 of these frames spread over the clip (each street\'s first face-up frame, each clearest frame, '
        + 'each hand\'s first face-up frame, the last frame, and any frame after the camera moves): boxes '
        + '[left, top, right, bottom], as fractions of the frame width and height, around the near player\'s hole '
        + 'cards, the far player\'s hole cards, and the board (where its cards lie or will be dealt). Null where those '
        + 'cards are not in view.',
    ),
});
type OverviewRegions = z.infer<typeof overviewRegionsSchema>;

const readCard = z.object({ card: maybeCard, confidence: z.enum(['high', 'low']) });
const verifySchema = z.object({
    near: z.array(readCard).length(2),
    far: z.array(readCard).length(2),
    board: z.array(readCard).length(5),
    flopFrame: frameNo,
    turnFrame: frameNo,
    riverFrame: frameNo,
    nearShownFrame: frameNo,
    farShownFrame: frameNo,
    others: z.array(z.object({
        cards: z.array(readCard).length(2),
        shownFrame: frameNo,
    })).max(MAX_OTHERS).describe('Every other face-up hand, in the same order as the first look listed them; add any it missed at the end.'),
    boardBoxes: z.array(z.object({
        frame: z.number().int().nonnegative(),
        cards: z.number().int().min(1).max(5).describe('How many board cards lie face up in this frame.'),
        box: z.array(z.number().min(0).max(1)).length(4).describe('[left, top, right, bottom] around all face-up board cards, as fractions of the frame width and height.'),
    })).describe('Up to 5 frames where the board is still and in view: the latest with all five cards, and where possible one with only the flop and one with flop and turn.'),
    notes: z.string(),
});
type Verify = z.infer<typeof verifySchema>;

const zoomSchema = z.object({
    crops: z.array(z.object({
        frame: z.number().int().nonnegative(),
        board: z.array(maybeCard).length(5).describe('What THIS crop alone shows, in deal order: null for a card not dealt yet, covered, or not clearly legible in this crop.'),
    })).describe('One entry per crop, read independently of the others.'),
    board: z.array(readCard).length(5).describe('Board cards in deal order: flop (3), turn, river.'),
    notes: z.string(),
});
type Zoom = z.infer<typeof zoomSchema>;

export type Street = 'flop' | 'turn' | 'river';
/** [left, top, right, bottom], as fractions of the frame width and height. */
export type CardBox = [number, number, number, number];
export type StartStreet = 'preflop' | Street;

export interface RunoutRead {
    near: (CardCode | null)[];
    far: (CardCode | null)[];
    board: (CardCode | null)[];
    /** Per slot: true when both passes agree and the verify pass is confident. */
    sure: { near: boolean[]; far: boolean[]; board: boolean[] };
    reveals: Record<Street, { frame: number; t: number } | null>;
    /**
     * The street already on the table when the clip starts. A clip of a hand
     * with betting often begins on the flop; the overlay then has no preflop
     * state, though equity is still computed for every street.
     */
    startStreet: StartStreet;
    /** When each hand is first face up. For a hand that is bet down to a
     *  showdown the far hand appears only at the end; equity is shown from the
     *  start anyway, worked out afterwards from the cards revealed here. */
    shown: { near: { frame: number; t: number } | null; far: { frame: number; t: number } | null };
    /** Hands beyond near and far that are turned face up (a three-way all-in), in
     *  the order the reader found them. Empty between two players. */
    others: { cards: (CardCode | null)[]; sure: boolean[]; shown: { frame: number; t: number } | null }[];
    /** False when none of the hands is the filmer's (a spectator or the dealer
     *  filmed it): near and far are then just the first two hands found, and the
     *  app should not call either one "me". */
    hero: boolean;
    /**
     * Where the cards lie, so the reel's overlays can be kept off them: on each
     * frame the reader located them, a box around every face-up hand and one
     * around the board (where its cards lie or will be dealt), sorted by frame.
     * Hands are by where they lie, not matched to the near/far slots above. The
     * model's boxes are loose and only cover some frames, so pad them and hold
     * each one until the next frame that has one.
     */
    cardBoxes: { frame: number; t: number; hands: CardBox[]; board: CardBox | null }[];
    /** Human-readable reasons the confirm screen should stop the user. */
    flags: string[];
    notes: string[];
    model: string;
    usage: ReadUsage;
}

/** What a read spent: tokens per model, and the gateway's dollar cost of the calls that answered. */
export interface ReadUsage { inputTokens: number; outputTokens: number; calls: number; costUsd: number; byModel: Record<string, { inputTokens: number; outputTokens: number }> }

export const newReadUsage = (): ReadUsage => ({ inputTokens: 0, outputTokens: 0, calls: 0, costUsd: 0, byModel: {} });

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
street is never dealt in the clip. If a street's cards are already face up in
the first frame (the clip starts mid-hand), its frame is 0.

The hand is not necessarily an all-in. Players may bet, call and check between
streets, and one or both hands may stay face down until a showdown at the end.
Report each hand's cards from whichever frame shows them, and the first frame in
which each hand is face up (0 if it is face up from the start, null if it is
never shown, e.g. mucked). Chips moving and dealers' hands between streets are
betting, not new cards.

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

async function ask<T>(schema: z.ZodType<T>, content: Part[], usage: RunoutRead['usage'], model: string, effort?: Effort, signal?: AbortSignal): Promise<T> {
    let lastError: unknown;
    const deadline = Date.now() + CALL_TIMEOUT_MS * 1.6;
    for (let attempt = 1; attempt <= 2; attempt++) {
        signal?.throwIfAborted();
        const remaining = deadline - Date.now();
        if (remaining < 10_000) break;
        const timeout = AbortSignal.timeout(Math.min(CALL_TIMEOUT_MS, remaining));
        try {
            const res = await generateText({
                abortSignal: signal ? AbortSignal.any([timeout, signal]) : timeout,
                model,
                messages: [{ role: 'user', content }],
                output: Output.object({ schema }),
                ...(effort ? { providerOptions: { anthropic: { effort } } } : {}),
            });
            usage.calls++;
            usage.costUsd += gatewayCost(res.providerMetadata);
            usage.inputTokens += res.usage.inputTokens ?? 0;
            usage.outputTokens += res.usage.outputTokens ?? 0;
            const m = (usage.byModel[model] ??= { inputTokens: 0, outputTokens: 0 });
            m.inputTokens += res.usage.inputTokens ?? 0;
            m.outputTokens += res.usage.outputTokens ?? 0;
            return res.output;
        } catch (e) {
            // Stopped on purpose: no second attempt.
            if (signal?.aborted) throw signal.reason;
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

/** The frames the verify pass looks at, each with the cards it is there for:
 *  the board around each reveal and once it is complete, a hand where it is
 *  clearest and where it is turned face up. */
function verifyFrames(o: Overview, spec: MosaicSpec): Map<number, Set<Region>> {
    const out = new Map<number, Set<Region>>();
    const clamp = (f: number) => Math.max(0, Math.min(spec.frameCount - 1, f));
    const add = (f: number, r: Region) => {
        const k = clamp(f);
        if (!out.has(k)) out.set(k, new Set());
        out.get(k)!.add(r);
    };
    const step = Math.ceil(spec.frameCount / MAX_OVERVIEW_FRAMES);
    for (const f of [o.flopFrame, o.turnFrame, o.riverFrame]) {
        if (f === null) continue;
        for (let d = -(VERIFY_BEFORE_STEPS * step + 2); d <= VERIFY_AFTER_STEPS * step + 1; d++) add(f + d, 'board');
    }
    if (o.nearClearestFrame !== null) add(o.nearClearestFrame, 'near');
    if (o.farClearestFrame !== null) add(o.farClearestFrame, 'far');
    if (o.boardClearestFrame !== null) add(o.boardClearestFrame, 'board');
    // A hand turned over at showdown is in view for a few seconds at most, so
    // the frames around that moment are where its cards can be read at all.
    const shownAt: [number | null, Region][] = [[o.nearShownFrame, 'near'], [o.farShownFrame, 'far'], ...o.others.map((x) => [x.shownFrame, 'other'] as [number | null, Region])];
    for (const [f, r] of shownAt) {
        if (f === null || f === 0) continue;
        for (let d = -1; d <= step + 2; d++) add(f + d, r);
    }
    for (const x of o.others) if (x.clearestFrame !== null) add(x.clearestFrame, 'other');
    // Whatever the overview could see happening but not read. Its region is
    // unknown, so in crop mode these frames go whole.
    for (const f of o.recheckFrames ?? []) {
        for (let d = -1; d <= step; d++) add(f + d, 'other');
    }
    // A street the overview did not time gets no window above, so the verify
    // pass never sees it dealt: it then finds the board already down, cannot
    // time it, and orders the cards by where they lie. When a street is missing
    // but its cards (or a later street) were seen, cover the whole stretch it
    // must lie in, from the last timed street before it to the first after.
    for (const g of untimedStretches(o, spec)) {
        const stride = Math.max(step, Math.ceil((g.to - g.from) / MAX_GAP_FRAMES));
        for (let f = g.from; f <= g.to; f += stride) add(f, 'board');
    }
    // The finished board almost always sits still at the end of the clip, and
    // that is where it is sharpest. The overview does not reliably pick it as
    // the clearest board frame, and without it the verify pass refused a board
    // that was perfectly legible.
    const last = spec.frameCount - 1;
    for (const f of [last, last - Math.round(spec.fps / 2), last - Math.round(spec.fps)]) add(f, 'board');
    // But a clip can end on something else (the player's face after the hand),
    // and the river estimate can be seconds early. The board stays put while
    // the pot is pushed, so the few seconds after the river are where the zoom
    // pass finds a still, complete board.
    if (o.riverFrame !== null) {
        for (let k = 1; k <= 8; k++) add(o.riverFrame + k * Math.round(spec.fps / 2), 'board');
    }
    return new Map([...out].sort((a, b) => a[0] - b[0]));
}

/** Frame ranges in which a street the overview did not time must have been
 *  dealt: one per run of untimed streets whose cards, or a later street, were
 *  seen. A street simply not dealt in the clip (no cards, nothing after) is
 *  left alone. */
export function untimedStretches(o: Pick<Overview, 'flopFrame' | 'turnFrame' | 'riverFrame' | 'board'>, spec: MosaicSpec): { from: number; to: number; streets: Street[] }[] {
    const frames = [o.flopFrame, o.turnFrame, o.riverFrame];
    const names: Street[] = ['flop', 'turn', 'river'];
    const slots = [[0, 1, 2], [3], [4]];
    const seen = (i: number) => slots.slice(i).some((s) => s.some((k) => o.board[k] !== null)) || frames.slice(i + 1).some((f) => f !== null);
    const out: { from: number; to: number; streets: Street[] }[] = [];
    for (let i = 0; i < 3; i++) {
        if (frames[i] !== null || !seen(i)) continue;
        let j = i;
        while (j + 1 < 3 && frames[j + 1] === null) j++;
        const before = frames.slice(0, i).filter((f): f is number => f !== null);
        const after = frames.slice(j + 1).find((f): f is number => f !== null);
        out.push({ from: before.length ? Math.max(...before) : 0, to: after ?? spec.frameCount - 1, streets: names.slice(i, j + 1) });
        i = j;
    }
    return out;
}

/** A crop rectangle, in fractions of the frame. */
type Rect = [number, number, number, number];

/** The overview box for region r nearest to frame f, widened by its margin. */
function cropRect(regions: OverviewRegions['regions'], f: number, r: BoxedRegion): Rect | null {
    let best: { frame: number; box: number[] } | null = null;
    for (const g of regions) {
        const b = g[r];
        if (!b || !(b[2] > b[0] && b[3] > b[1])) continue;
        if (!best || Math.abs(g.frame - f) < Math.abs(best.frame - f)) best = { frame: g.frame, box: b };
    }
    if (!best) return null;
    const [l, t, rt, btm] = best.box;
    const grow = (lo: number, hi: number): [number, number] => {
        const m = (hi - lo) * CROP_MARGIN[r];
        let a = lo - m, b = hi + m;
        if (b - a < CROP_MIN_FRACTION) { const c = (a + b) / 2; a = c - CROP_MIN_FRACTION / 2; b = c + CROP_MIN_FRACTION / 2; }
        // Slide back inside the frame rather than lose width at an edge.
        if (a < 0) { b -= a; a = 0; }
        if (b > 1) { a -= b - 1; b = 1; }
        return [Math.max(0, a), Math.min(1, b)];
    };
    const [x0, x1] = grow(l, rt), [y0, y1] = grow(t, btm);
    return [x0, y0, x1, y1];
}

async function regionCrop(tile: (i: number) => Promise<Buffer>, w: number, h: number, f: number, rect: Rect): Promise<Buffer> {
    const left = Math.floor(rect[0] * w), top = Math.floor(rect[1] * h);
    const width = Math.max(32, Math.min(w - left, Math.ceil((rect[2] - rect[0]) * w)));
    const height = Math.max(32, Math.min(h - top, Math.ceil((rect[3] - rect[1]) * h)));
    const scale = CROP_LONG_EDGE / Math.max(width, height);
    return sharp(await tile(f))
        .extract({ left, top, width, height })
        .resize({ width: Math.round(width * scale), kernel: 'lanczos3' })
        .jpeg({ quality: 85 })
        .toBuffer();
}

const REGION_LABEL: Record<BoxedRegion, string> = { near: "near player's hole cards", far: "far player's hole cards", board: 'board' };

/** Verify content in crop mode, and the board crop rect per frame, which the
 *  zoom pass needs to map board boxes back onto the whole frame. */
async function cropsContent(
    frames: Map<number, Set<Region>>, regions: OverviewRegions['regions'], spec: MosaicSpec,
    tile: (i: number) => Promise<Buffer>, w: number, h: number,
): Promise<{ parts: Part[]; boardRects: Map<number, Rect>; whole: number }> {
    const boardRects = new Map<number, Rect>();
    const jobs: { label: string; img: Promise<Buffer> }[] = [];
    let whole = 0;
    for (const [f, want] of frames) {
        const at = `Frame ${f} (t=${(f / spec.fps).toFixed(2)}s)`;
        const rects = [...want].map((r) => [r, r === 'other' ? null : cropRect(regions, f, r)] as const);
        if (rects.some(([, rect]) => rect === null)) {
            // A set of cards the overview never boxed (any further hand among them): send the frame whole.
            jobs.push({ label: `${at}, whole frame:`, img: tile(f) });
            whole++;
            continue;
        }
        for (const [r, rect] of rects) {
            if (r === 'board') boardRects.set(f, rect!);
            jobs.push({ label: `${at}, crop of the ${REGION_LABEL[r as BoxedRegion]}:`, img: regionCrop(tile, w, h, f, rect!) });
        }
    }
    const images = await Promise.all(jobs.map((j) => j.img));
    const parts = jobs.flatMap((j, k) => [
        { type: 'text' as const, text: j.label },
        { type: 'image' as const, image: images[k].toString('base64'), mediaType: 'image/jpeg' as const },
    ]);
    return { parts, boardRects, whole };
}

export async function readRunout(
    mosaic: Buffer,
    spec: MosaicSpec,
    onPhase?: (phase: string, detail?: Record<string, unknown>) => void,
    opts: ReadOptions = {},
): Promise<RunoutRead> {
    const { tile, w, h } = await sliceTiles(mosaic, spec);
    const usage = opts.usage ?? newReadUsage();
    const model = opts.model ?? RUNOUT_MODEL;
    const overviewModel = opts.overviewModel ?? RUNOUT_OVERVIEW_MODEL ?? model;
    const zoomModel = opts.zoomModel ?? RUNOUT_ZOOM_MODEL ?? model;
    const effort = opts.effort ?? RUNOUT_EFFORT;
    const crops = opts.verifyCrops ?? RUNOUT_VERIFY_CROPS;

    // ── Pass 1: overview ────────────────────────────────────────────────────
    const ovFrames = overviewFrames(spec);
    const overview: Overview & Partial<OverviewRegions> = await ask<Overview & Partial<OverviewRegions>>(overviewRegionsSchema, [
        {
            type: 'text',
            text: `
These ${ovFrames.length} frames are sampled at ${spec.fps / Math.ceil(spec.frameCount / MAX_OVERVIEW_FRAMES)} per second
from a phone video of a poker hand: an all-in with the hands face up while the
board is dealt, or a hand that is bet street by street and shown down at the
end. Usually two players, but three or more can be all in. The near player is
the one closest to the camera, the far player an opponent; every further hand
that is turned face up goes under "others". The clip may start after the flop.
Frames are small; read what
you can and pick the frames where each set of cards is clearest, so they can be
looked at again in full resolution.
Also say where the cards lie in the frame, so that only those parts need to be
looked at again and the reel's graphics can be kept off them: boxes around each
player's hole cards and around the board, on frames spread over the clip, and on
a frame after each time the camera moves.

${RULES}
            `.trim(),
        },
        ...(await framesContent(ovFrames, spec, (i) => tile(i, OVERVIEW_WIDTH))),
        { type: 'text', text: 'Report the hole cards (and any further face-up hands), the board, the first face-up frame of each street and of each hand, and the clearest frames.' },
    ], usage, overviewModel, effort, opts.signal);
    onPhase?.('overview', { frames: ovFrames.length, overview });

    // ── Pass 2: verify at full resolution ───────────────────────────────────
    const vFrames = verifyFrames(overview, spec);
    const cropped = crops && overview.regions?.length
        ? await cropsContent(vFrames, overview.regions, spec, (i) => tile(i), w, h)
        : null;
    const verify: Verify = await ask(verifySchema, [
        {
            type: 'text',
            text: `
${cropped ? `These are full-resolution crops from a phone video of a poker hand,
sampled at ${spec.fps} per second, each cut around the board or around one
player's hole cards; a few may be whole frames. Each is labelled with its frame
and what it shows. They are from the frames around each moment a street was
dealt or a hand was turned face up, plus the frames where each player's hole
cards are clearest.` : `These are full-resolution frames from a phone video of a poker hand,
sampled at ${spec.fps} per second. They are the frames around each moment a
street was dealt or a hand was turned face up, plus the frames where each
player's hole cards are clearest.`}

A first look at smaller frames read:
  near player (closest to camera): ${fmt(overview.near)}
  far player: ${fmt(overview.far)}
  board in deal order: ${fmt(overview.board)}
  flop / turn / river first face up at frames ${overview.flopFrame} / ${overview.turnFrame} / ${overview.riverFrame}
  near / far hand first face up at frames ${overview.nearShownFrame} / ${overview.farShownFrame}
${overview.others.length ? overview.others.map((x, k) => `  other hand ${k + 1} (${x.where}): ${fmt(x.cards)}, first face up at frame ${x.shownFrame}`).join('\n') : '  no other face-up hands'}
${untimedStretches(overview, spec).map((g) => `\nThe first look could not time the ${g.streets.join(' and ')}, so frames ${g.from}–${g.to} are
spread over the stretch where ${g.streets.length > 1 ? 'they were' : 'it was'} dealt: find the first frame with each street's
cards face up, and take the deal order from the order the cards appear, not
from where they lie.`).join('')}
That first look may be wrong, and it often misses a third hand. Check every
frame for face-up hole cards that belong to neither the near nor the far player:
often a pair at the edge of the frame after the camera moves, or by another seat
at showdown. Each such pair is a further player; list it under "others". Read every card again yourself from these frames,
and give each a confidence: "high" only when rank AND suit are clearly legible
in at least one frame here. Settle the exact first face-up frame of each street
and of each hand.

Also say where the board lies, so it can be enlarged and read again: for up to
5 of these frames where the board is still and fully in view, give a box around
all its face-up cards${cropped ? ', as fractions of the width and height of the image shown for that frame (its board crop, or the whole frame)' : ''}. Prefer the latest frames with all five cards, and where
the clip has them, one frame with only the flop and one with flop and turn, so
the deal order can be checked.

${RULES}
            `.trim(),
        },
        ...(cropped ? cropped.parts : await framesContent([...vFrames.keys()], spec, (i) => tile(i))),
    ], usage, model, effort, opts.signal);
    if (cropped) {
        // Board boxes on a crop come back in the crop's own coordinates.
        for (const b of verify.boardBoxes) {
            const r = cropped.boardRects.get(b.frame);
            if (!r) continue;
            const sx = r[2] - r[0], sy = r[3] - r[1];
            b.box = [r[0] + b.box[0] * sx, r[1] + b.box[1] * sy, r[0] + b.box[2] * sx, r[1] + b.box[3] * sy];
        }
    }
    onPhase?.('verify', { frames: vFrames.size, ...(cropped ? { wholeFrames: cropped.whole } : {}) });

    // ── Pass 3: board zoom ──────────────────────────────────────────────────
    let zoom: Zoom | null = null;
    const boxes = (opts.zoom ?? RUNOUT_ZOOM) ? zoomBoxes(verify, spec) : [];
    if (boxes.length) {
        const crops = await Promise.all(boxes.map((b) => boardCrop(tile, w, h, b)));
        zoom = await ask(zoomSchema, [
            {
                type: 'text',
                text: `
These are enlarged crops of the board from a phone video of a poker hand, cut
from frames after each street was dealt. The board cards are small in the
video, so the crops are blurry; read them as carefully as you can.

Earlier reads of the whole frames:
  near player: ${fmt(verify.near.map((c) => c.card))}
  far player: ${fmt(verify.far.map((c) => c.card))}
${verify.others.map((x, k) => `  other player ${k + 1}: ${fmt(x.cards.map((c) => c.card))}\n`).join('')}  board in deal order: ${fmt(verify.board.map((c) => c.card))}
Those hole cards cannot also be on the board. The board read may be wrong or
missing; read every board card again from the crops. The crop with fewer cards
shows which cards came first: the flop is the three cards already there in the
earliest crop, then the turn, then the river.

Read each crop on its own first and report, per crop, the cards legible in
that crop alone; then give the board. Give each board card a confidence: "high"
only when rank AND suit are clearly legible in at least one crop.

${RULES}
                `.trim(),
            },
            ...crops.flatMap((img, k) => [
                { type: 'text' as const, text: `Crop of frame ${boxes[k].frame} (t=${(boxes[k].frame / spec.fps).toFixed(2)}s), ${boxes[k].cards} board card${boxes[k].cards === 1 ? '' : 's'} face up:` },
                { type: 'image' as const, image: img.toString('base64'), mediaType: 'image/jpeg' as const },
            ]),
        ], usage, zoomModel, effort, opts.signal);
        onPhase?.('zoom', { crops: boxes.length });
    }

    const models = [...new Set([overviewModel, model, ...(zoom ? [zoomModel] : [])])].join(' + ');
    return merge(overview, verify, zoom, spec, usage, models);
}

/** The verify pass's board boxes worth enlarging: valid, distinct frames,
 *  fullest boards first, capped at MAX_ZOOM_CROPS. */
function zoomBoxes(v: Verify, spec: MosaicSpec): Verify['boardBoxes'] {
    const seen = new Set<number>();
    return v.boardBoxes
        .filter((b) => b.frame < spec.frameCount && b.box[2] > b.box[0] && b.box[3] > b.box[1])
        .filter((b) => !seen.has(b.frame) && seen.add(b.frame))
        .sort((a, b) => b.cards - a.cards || b.frame - a.frame)
        .slice(0, MAX_ZOOM_CROPS)
        .sort((a, b) => a.frame - b.frame);
}

/** Cut the board out of a full-resolution frame, with margin, and enlarge it. */
async function boardCrop(tile: (i: number) => Promise<Buffer>, w: number, h: number, b: Verify['boardBoxes'][number]): Promise<Buffer> {
    const [l, t, r, btm] = b.box;
    const mx = (r - l) * ZOOM_MARGIN, my = (btm - t) * ZOOM_MARGIN;
    const left = Math.max(0, Math.floor((l - mx) * w)), top = Math.max(0, Math.floor((t - my) * h));
    const width = Math.max(32, Math.min(w - left, Math.ceil((r - l + 2 * mx) * w)));
    const height = Math.max(32, Math.min(h - top, Math.ceil((btm - t + 2 * my) * h)));
    const scale = ZOOM_LONG_EDGE / Math.max(width, height);
    return sharp(await tile(b.frame))
        .extract({ left, top, width: Math.min(width, w - left), height: Math.min(height, h - top) })
        .resize({ width: Math.round(width * scale), kernel: 'lanczos3' })
        .sharpen()
        .jpeg({ quality: 90 })
        .toBuffer();
}

const fmt = (cards: (string | null)[]) => cards.map((c) => c ?? '??').join(' ');

/** The card boxes both passes gave, per frame. The verify pass saw full
 *  resolution, so its board box wins on a frame both boxed. */
function cardBoxes(o: Partial<OverviewRegions>, v: Verify, spec: MosaicSpec): RunoutRead['cardBoxes'] {
    const ok = (b: number[] | null | undefined): b is CardBox => !!b && b.length === 4 && b[2] > b[0] && b[3] > b[1];
    const byFrame = new Map<number, { hands: CardBox[]; board: CardBox | null }>();
    const at = (f: number) => byFrame.get(f) ?? byFrame.set(f, { hands: [], board: null }).get(f)!;
    for (const g of o.regions ?? []) {
        if (g.frame >= spec.frameCount) continue;
        for (const b of [g.near, g.far]) if (ok(b)) at(g.frame).hands.push(b);
        if (ok(g.board)) at(g.frame).board = g.board;
    }
    for (const b of v.boardBoxes) if (b.frame < spec.frameCount && ok(b.box)) at(b.frame).board = b.box;
    return [...byFrame]
        .sort(([a], [b]) => a - b)
        .map(([frame, e]) => ({ frame, t: Math.round((frame / spec.fps) * 100) / 100, ...e }));
}

function merge(o: Overview & Partial<OverviewRegions>, v: Verify, z: Zoom | null, spec: MosaicSpec, usage: RunoutRead['usage'], model: string): RunoutRead {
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
    // Every face-up hand as both passes read it. Further hands are matched to
    // the first look by position; one the verify pass names but can't read a
    // card of is noise, not a player.
    type Raw = { first: (CardCode | null)[]; second: Verify['near']; shownFrame: number | null };
    const readSome = (h: Raw) => h.second.some((c) => c.card !== null) || h.first.some((c) => c !== null);
    const nearRaw: Raw = { first: o.near, second: v.near, shownFrame: v.nearShownFrame ?? o.nearShownFrame };
    const farRaw: Raw = { first: o.far, second: v.far, shownFrame: v.farShownFrame ?? o.farShownFrame };
    const otherRaw: Raw[] = v.others
        .map((x, k) => ({ first: o.others[k]?.cards ?? [null, null], second: x.cards, shownFrame: x.shownFrame ?? o.others[k]?.shownFrame ?? null }))
        .filter(readSome);
    // The person filming is usually the near player, but a spectator or the
    // dealer films two other players: the near slot stays empty and the second
    // hand lands under "others", and the app showed an empty "Me" row and a
    // three-way pot for a heads-up hand, with equity waiting on cards that do
    // not exist. With no near hand and a further one read, the hands move up a
    // slot and `hero` says none of them is the filmer's.
    const hero = readSome(nearRaw) || otherRaw.length === 0;
    const raws = hero ? [nearRaw, farRaw, ...otherRaw] : [farRaw, ...otherRaw].filter(readSome);
    const named = (i: number) => (!hero ? `Player ${i + 1} hand` : i === 0 ? 'Near hand' : i === 1 ? 'Far hand' : `Player ${i + 1} hand`);
    const hands = raws.map((h, i) => ({ ...slot(named(i), h.first, h.second), shownFrame: h.shownFrame }));
    const none = { cards: [null, null] as (CardCode | null)[], sure: [false, false], shownFrame: null as number | null };
    const near = hands[0] ?? none, far = hands[1] ?? none, others = hands.slice(2);
    const board = z ? zoomSlot(v.board, z, flags) : slot('Board', o.board, v.board);

    const all = [...near.cards, ...far.cards, ...others.flatMap((x) => x.cards), ...board.cards].filter((c): c is CardCode => c !== null);
    const dupes = all.filter((c, i) => all.indexOf(c) !== i);
    if (dupes.length) {
        flags.push(`The same card was read twice: ${[...new Set(dupes)].join(', ')}.`);
        // A duplicate means at least one read is wrong and we cannot tell which.
        for (const group of [near, far, ...others, board]) group.cards.forEach((c, i) => { if (c && dupes.includes(c)) group.sure[i] = false; });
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

    // Deal order comes from seeing each street land. A board card whose street
    // was never timed has no basis for its slot, however legible the card: on
    // an in-app read of a clean clip, no street was timed and the board came
    // back reversed with four of five cards marked sure.
    // A street "timed" no later than the one before it wasn't seen landing on its
    // own either: on a three-way clip whose deal was off camera, all three came
    // back at one frame and four board cards were marked sure.
    const seen: Record<Street, boolean> = {
        flop: !!reveals.flop,
        turn: !!reveals.turn && (!reveals.flop || reveals.turn.frame > reveals.flop.frame),
        river: !!reveals.river && (!reveals.turn || reveals.river.frame > reveals.turn.frame),
    };
    const streetOf: Street[] = ['flop', 'flop', 'flop', 'turn', 'river'];
    board.sure.forEach((s, i) => {
        if (s && !seen[streetOf[i]]) {
            board.sure[i] = false;
            flags.push(`Board card ${i + 1} (${board.cards[i]}): the ${streetOf[i]} was not timed, so its place in the deal is unchecked.`);
        }
    });

    // Frame 0 means "already on the table when the clip starts".
    const startStreet: StartStreet = reveals.river?.frame === 0 ? 'river' : reveals.turn?.frame === 0 ? 'turn' : reveals.flop?.frame === 0 ? 'flop' : 'preflop';
    const at = (f: number | null) => (f === null ? null : { frame: f, t: Math.round((f / spec.fps) * 100) / 100 });
    const shown = { near: at(near.shownFrame), far: at(far.shownFrame) };
    if (!shown.far && far.cards.every((c) => c === null)) flags.push('The far hand is never shown — mark it as mucked, or pick the cards if you know them.');

    return {
        near: near.cards, far: far.cards, board: board.cards, hero,
        sure: { near: near.sure, far: far.sure, board: board.sure },
        reveals, startStreet, shown,
        others: others.map((x) => ({ cards: x.cards, sure: x.sure, shown: at(x.shownFrame) })),
        cardBoxes: cardBoxes(o, v, spec),
        flags,
        notes: [o.notes, v.notes, z?.notes ?? ''].filter(Boolean),
        model, usage,
    };
}

/** Board slots when the zoom pass ran. The enlarged crops are the best view of
 *  the board, so their read wins. It is sure only when the verify pass read the
 *  same card from the whole frames and no crop disagrees. Agreement between
 *  crops is not enough: they are one blurry card read by one model in one call,
 *  and on a 464px clip two crops agreed on a confident Qc for the Qs. Two
 *  passes (ideally two models) naming the same card is independent evidence. */
function zoomSlot(
    second: { card: CardCode | null; confidence: 'high' | 'low' }[],
    z: Zoom,
    flags: string[],
) {
    const cards = z.board.map((zc, i) => zc.card ?? second[i].card);
    const sure = z.board.map((zc, i) => {
        if (zc.card === null || zc.confidence !== 'high') return false;
        const seen = z.crops.map((c) => c.board[i]).filter((c): c is CardCode => c !== null);
        const agree = seen.filter((c) => c === zc.card).length;
        return second[i].card === zc.card && agree >= 1 && agree === seen.length;
    });
    z.board.forEach((zc, i) => {
        if (cards[i] === null) flags.push(`Board card ${i + 1} could not be read.`);
        else if (zc.card && second[i].card && zc.card !== second[i].card) flags.push(`Board card ${i + 1}: read as ${second[i].card}, then ${zc.card} when enlarged.`);
        else if (!sure[i]) flags.push(`Board card ${i + 1} (${cards[i]}) is uncertain.`);
    });
    return { cards, sure };
}
