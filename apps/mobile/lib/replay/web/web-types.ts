// GENERATED from apps/backend/src/app/lib/reel-render/web-types.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// app/lib/reel-render/web-types.ts
//
// The web app's types the renderer files read, which live outside lib/reel
// there (apps/web lib/data/profile.ts, components/ui/primitives.tsx). Kept by
// hand; the synced files (scripts/sync-renderer.mjs) import them from here.

import type { EndCardDesign } from './end-card';

export const END_CARDS = ['spotlight', 'black', 'brand', 'gradient', 'card', 'lower', 'poster', 'split', 'neon'] as const;
export type EndCardLayout = (typeof END_CARDS)[number];

export type Platform = 'tiktok' | 'youtube' | 'instagram';

export interface CreatorProfile {
    handle: string;
    avatarUrl: string | null;
    platforms: string;
    cta: string;
    primary: string;
    secondary: string;
    endCard: EndCardLayout;
    endCardOn: boolean;
    badgeOn: boolean;
    kitId: string | null;
    endCardDesign: EndCardDesign | null;
}
