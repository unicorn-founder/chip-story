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

// All five are cropped to the stacks using the framing detector itself, which
// removed every person from frame and made the subject fill the image — better
// for detection and the only way these were publishable at all.
// Denominations come from each photo's own event_chips rows.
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
