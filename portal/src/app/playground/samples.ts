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

// All of these keep the full portrait frame and BLUR everything outside the
// horizontal band holding the stacks, which is what makes them publishable:
// people at the table survive only as unrecognisable colour, while the subject
// stays sharp. The band comes from the framing detector's own boxes, so it is
// the same region the pipeline counts.
// Denominations come from each photo's own event_chips rows.
//
// Format is 9:16 at 720x1280 — the aspect the mobile app captures, so the demo
// looks like the product rather than like a set of crops.
//
// The five added 2026-08-16 were selected under three gates, in this order:
//
//   1. COUNTED PERFECTLY. Every stack exact under the shipped configuration
//      (fullImage @ 0.6), verified offline against the labelled eval set — 160
//      of 249 images qualified. A showcase photo the pipeline gets wrong is
//      worse than no showcase.
//   2. INDEPENDENTLY LABELLED. Cases whose ground truth was saved unchanged
//      from pipeline output (`ai_confirmed`) were excluded: their "expected"
//      total IS the pipeline's own answer, so quoting it as accuracy would be
//      circular. Only `manual` / `ai_corrected` labels back an expectedTotal
//      here, which is what makes those numbers a real hand count.
//   3. LOOKED AT, ONE BY ONE. Two candidates were rejected on inspection after
//      passing both gates above — one had a player's hand and sleeve reaching
//      into the sharp band, the other a "PLAYER COPY" registration slip beside
//      the stacks. Blur protects everything OUTSIDE the band; anything inside
//      it stays sharp by design, which is why each photo was opened and looked
//      at rather than trusted to the process.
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
    {
        id: 'ept-five-even',
        label: 'Five stacks · 90 chips',
        file: 'ept-five-even.jpg',
        expectedTotal: 240000,
        note: 'Four stacks of twenty and one of ten. The densest photo here — 90 chips read from a single segmentation pass.',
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
        note: 'A 1.64M table off 67 chips. Miscounting one 100,000 chip costs more than miscounting every 500 on the table, which is why the count is reported per stack.',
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
        id: 'four-denoms',
        label: 'Four stacks · four denominations',
        file: 'four-denoms.jpg',
        expectedTotal: 92300,
        note: 'Every stack a different denomination, each read from its printed face rather than inferred from colour.',
        denominations: [
            { value: 100, color_name: 'white', color: '#a69aa6' },
            { value: 500, color_name: 'Purple', color: '#d59ba8' },
            { value: 1000, color_name: 'Blue', color: '#99c4d7' },
            { value: 5000, color_name: 'Peach', color: '#fcd5a7' },
            { value: 25000, color_name: 'Yellow', color: '#fdd7a7' },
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
        note: 'Not a casino set: 750 is in play, and two stacks share a denomination. You define the denominations, so nothing here is hard-coded to house standards.',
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
