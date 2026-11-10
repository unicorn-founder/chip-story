// src/components/endcard/AnimIcon.tsx
//
// The end card editor's animation icons (Figma 267:5056, Anim/None … Anim/Sway):
// one per way a part comes in, goes or loops, on a 20px grid with a 1.6 stroke
// in the current colour, so a tile's icon turns violet with its label when
// picked. Wiggle, Hop and Spin have no Figma icon yet; they're drawn in the
// same hand.

import type { AnimIn, AnimLoop } from '@/lib/reel/end-card';

const PATHS: Record<AnimIn | AnimLoop, string> = {
    none: '<circle cx="10" cy="10" r="7"/><path d="M5 15 15 5"/>',
    fade: '<path d="M16.87 8.63a7 7 0 0 1 0 2.74M15.82 6.11a7 7 0 0 0-1.93-1.93M11.37 3.13a7 7 0 0 0-2.74 0M6.11 4.18a7 7 0 0 0-1.93 1.93M3.13 8.63a7 7 0 0 0 0 2.74M4.18 13.89a7 7 0 0 0 1.93 1.93M8.63 16.87a7 7 0 0 0 2.74 0M13.89 15.82a7 7 0 0 0 1.93-1.93"/>',
    pop: '<circle cx="10" cy="10" r="3.4"/><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2"/>',
    slide: '<path d="M10 16V4M15 9l-5-5-5 5"/>',
    bounce: '<path d="M3 15c1.6-7 3.2-7 4.8 0 1.2-4.6 2.4-4.6 3.6 0 .8-2.6 1.6-2.6 2.4 0 .6-1.4 1.2-1.4 1.8 0"/>',
    type: '<path d="M4 5h4.5m0 0H13M8.5 5v10M15.5 6v9"/>',
    pulse: '<circle cx="10" cy="10" r="3"/><circle cx="10" cy="10" r="7" stroke-width="1.2" opacity="0.5"/>',
    float: '<path d="M3 12c2.3-2.4 4.7-2.4 7 0s4.7 2.4 7 0M10 4v4"/>',
    sway: '<path d="M10 16V6M6 4.5c2.6 1.6 5.4 1.6 8 0"/>',
    wiggle: '<path d="m3 10 2.3-3 2.9 6 2.8-6 2.8 6L16.6 7 17 7.5"/>',
    hop: '<path d="M4 14c1.5-5 3.5-7.5 6-7.5s4.5 2.5 6 7.5M3 16.5h14"/>',
    spin: '<path d="M16 10a6 6 0 1 1-1.76-4.24M16 3.5v3h-3"/>',
};

export function AnimIcon({ name }: { name: AnimIn | AnimLoop }) {
    return (
        <svg
            viewBox="0 0 20 20"
            width={20}
            height={20}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            dangerouslySetInnerHTML={{ __html: PATHS[name] }}
        />
    );
}
