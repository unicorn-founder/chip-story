// src/app/playground/samples.ts
//
// The curated photos the docs-page demo can run against.
//
// EMPTY BY DESIGN until you add photos you own. The demo card does not render
// at all while this list is empty, so the public docs never show a broken
// widget — see Playground.tsx.
//
// ─────────────────────────────────────────────────────────────────────────────
// DO NOT put user snapshots here.
//
// The 459 photos under roboflow/stack-images are real uploads from app users;
// two sampled at random contained clearly identifiable faces. Your privacy
// policy scopes photo use to model training behind a consent prompt, which does
// not cover publishing them as marketing. Use photos you shot yourself, or ones
// you have written permission to publish.
// ─────────────────────────────────────────────────────────────────────────────
//
// To add one:
//   1. Drop the JPEG in portal/public/samples/
//   2. Add an entry below with the denominations actually on the table
//   3. Set expectedTotal from a hand count, so the demo can show accuracy
//      honestly rather than just asserting a number
//
// Photos must satisfy the framing rules (one row, side by side, even distance)
// or the API will reject them — except the one you deliberately choose not to,
// via expectRejection.

export interface PlaygroundDenomination {
    value: number;
    /** Improves accuracy — cross-checks OCR and recovers unreadable faces. */
    color_name?: string;
    /** Hex swatch, used only by the colour-distance fallback tier. */
    color?: string;
}

export interface PlaygroundSample {
    /** Stable slug, used as the request key. Never a filesystem path. */
    id: string;
    /** Shown on the picker chip, e.g. "Tournament table, 5 denominations". */
    label: string;
    /** Filename under portal/public/samples/. */
    file: string;
    denominations: PlaygroundDenomination[];
    /** Hand-counted ground truth. Rendered next to the API's answer. */
    expectedTotal?: number;
    /**
     * Set for a deliberately badly-framed photo. The demo then presents a 422
     * as the expected, correct outcome — showing that the API says "I can't be
     * sure" instead of inventing a total, which is a stronger pitch than four
     * green results in a row.
     */
    expectRejection?: boolean;
    /** One line of context under the result. */
    note?: string;
}

// These keep the photo's own frame and BLUR everything outside the horizontal
// band holding the stacks — people at the table survive only as unrecognisable
// colour, while the subject stays sharp. The band comes from the framing
// detector's own boxes, so it is exactly the region the pipeline counts.
// Denominations come from each photo's own event_chips rows.
//
// DO NOT RE-CROP OR RESIZE THESE. Measured 2026-08-16: re-framing the same five
// photos to 9:16 changed their counts on THREE of five, with the blur switched
// off, so it is the crop and not the blur. Cropping changes what fraction of
// the frame the stacks occupy, and Roboflow rescales whatever it is handed to
// the model's input size — so a re-crop silently changes apparent chip size,
// which this model is very sensitive to (a chip band is around 13px tall). Blur
// is nearly free; geometry is not. Aspect therefore follows the source photo.
//
// AND VERIFY THE FILE YOU SHIP, NOT ITS ANCESTOR. The first attempt at these
// verified the original photos, then published blurred, cropped, downscaled
// derivatives that had never been through the pipeline. Two of them counted
// wrong on the public docs page. `scratchpad` scripts aside, the check that
// matters is: run portal/public/samples/<file> through the framing model and
// the counting model and compare against expectedTotal.
export const SAMPLES: PlaygroundSample[] = [
    {
        id: 'row-of-seven',
        label: 'Seven stacks · one row',
        file: 'row-of-seven.jpg',
        denominations: [
            { value: 500, color_name: 'Purple', color: '#a18ed1' },
            { value: 1000, color_name: 'Yellow', color: '#f1cb5e' },
            { value: 5000, color_name: 'Red', color: '#ee8b8d' },
            { value: 25000, color_name: 'Green', color: '#bbdeb3' },
            { value: 100000, color_name: 'Blue', color: '#7bcaf8' },
        ],
    },
    {
        id: 'wynn-four',
        label: 'Four stacks · large denominations',
        file: 'wynn-four.jpg',
        denominations: [
            { value: 1000, color_name: 'Yellow', color: '#d3bf74' },
            { value: 5000, color_name: 'Pink', color: '#de6a82' },
            { value: 25000, color_name: 'Green', color: '#67af8b' },
        ],
    },
    {
        id: 'apt-four',
        label: 'Four stacks · mixed heights',
        file: 'apt-four.jpg',
        denominations: [
            { value: 100, color_name: 'Black', color: '#524c46' },
            { value: 500, color_name: 'Red', color: '#f95452' },
            { value: 1000, color_name: 'Yellow', color: '#f0bf28' },
            { value: 5000, color_name: 'Blue', color: '#70a5b9' },
        ],
    },
    // The five below were added 2026-08-16 under three gates: counted perfectly
    // under the shipped config (fullImage @ 0.6) — 160 of 249 labelled images
    // qualified; labelled INDEPENDENTLY, since an `ai_confirmed` label is the
    // pipeline's own output and quoting it as accuracy would be circular; and
    // looked at one by one, which rejected two otherwise-good candidates, one
    // with a player's hand in the sharp band and one with a "PLAYER COPY"
    // registration slip beside the stacks. Every count below was then
    // re-verified on the published file itself.
    {
        id: 'ept-five-even',
        label: 'Five stacks · 90 chips',
        file: 'ept-five-even.jpg',
        expectedTotal: 240000,
        note: 'Four stacks of twenty and one of ten — the densest photo here, read in a single segmentation pass.',
        denominations: [
            { value: 100, color_name: 'Purple', color: '#b08a76' },
            { value: 500, color_name: 'Pink', color: '#cb5665' },
            { value: 1000, color_name: 'Yellow', color: '#c0a144' },
            { value: 5000, color_name: 'Blue', color: '#697ca2' },
            { value: 25000, color_name: 'Yellow-Green', color: '#bdd75f' },
            { value: 100000, color_name: 'Gray', color: '#b97d6a' },
        ],
    },
    {
        id: 'high-denoms',
        label: 'Five stacks · six-figure chips',
        file: 'high-denoms.jpg',
        expectedTotal: 1640000,
        note: '1.64M off 67 chips. Miscounting one 100,000 chip costs more than miscounting every 500 on the table, which is why the count comes back per stack.',
        denominations: [
            { value: 100, color_name: 'Purple', color: '#b08a76' },
            { value: 500, color_name: 'Pink', color: '#cb5665' },
            { value: 1000, color_name: 'Yellow', color: '#c0a144' },
            { value: 5000, color_name: 'Blue', color: '#697ca2' },
            { value: 25000, color_name: 'Yellow-Green', color: '#bdd75f' },
            { value: 100000, color_name: 'Gray', color: '#b97d6a' },
        ],
    },
    {
        id: 'pokerstars-four',
        label: 'Four stacks · four denominations',
        file: 'pokerstars-four.jpg',
        expectedTotal: 85800,
        note: 'Every stack a different denomination, each read from its printed face rather than inferred from colour.',
        denominations: [
            { value: 100, color_name: 'Purple', color: '#a98678' },
            { value: 500, color_name: 'Red', color: '#fe7754' },
            { value: 1000, color_name: 'Orange', color: '#fca857' },
            { value: 5000, color_name: 'Blue', color: '#a9b7b7' },
        ],
    },
    {
        id: 'three-mixed',
        label: 'Three stacks · one three high',
        file: 'three-mixed.jpg',
        expectedTotal: 127000,
        note: 'A three-chip stack beside a twenty. Short stacks used to be the weak case; counting on the full frame is what fixed them.',
        denominations: [
            { value: 1000, color_name: 'Yellow', color: '#c6c34f' },
            { value: 5000, color_name: 'Maroon', color: '#533134' },
            { value: 25000, color_name: 'Green', color: '#258368' },
        ],
    },
    {
        id: 'home-game-750',
        label: 'Home game · unusual denominations',
        file: 'home-game-750.jpg',
        expectedTotal: 37500,
        note: 'Not a casino set: 750 is in play, and two stacks share a denomination. You define the denominations, so nothing is hard-coded to house standards.',
        denominations: [
            { value: 100, color_name: 'White', color: '#93a185' },
            { value: 250, color_name: 'Black', color: '#a1b295' },
            { value: 500, color_name: 'Red', color: '#833030' },
            { value: 750, color_name: 'Blue', color: '#203d62' },
            { value: 1000, color_name: 'Green', color: '#20613c' },
        ],
    },
    {
        id: 'depth-rejected',
        label: 'Stacks in depth · rejected',
        file: 'depth-rejected.jpg',
        expectRejection: true,
        note: 'Stacks sit at different distances rather than in one row, so the far ones are both occluded and at a different scale. The API refuses instead of guessing.',
        // This event has duplicate values registered (1000 as both Yellow and
        // Red, 25000 twice). The API requires unique values, so it is deduped
        // here — irrelevant in practice, since framing rejects before counting.
        denominations: [
            { value: 100, color_name: 'Black' },
            { value: 500, color_name: 'Purple' },
            { value: 1000, color_name: 'Yellow' },
            { value: 5000, color_name: 'Red' },
            { value: 25000, color_name: 'Green' },
            { value: 100000, color_name: 'Blue' },
        ],
    },
    {
        id: 'clumped-rejected',
        label: 'Stacks bunched · rejected',
        file: 'clumped-rejected.jpg',
        expectRejection: true,
        note: 'Neighbouring stacks overlap heavily, so a stack hidden behind another cannot be counted.',
        denominations: [
            { value: 100, color_name: 'Black' },
            { value: 500, color_name: 'Purple' },
            { value: 1000, color_name: 'Yellow' },
            { value: 5000, color_name: 'Red' },
            { value: 25000, color_name: 'Green' },
            { value: 100000, color_name: 'Blue' },
        ],
    },
];

export function findSample(id: string): PlaygroundSample | undefined {
    return SAMPLES.find((s) => s.id === id);
}
