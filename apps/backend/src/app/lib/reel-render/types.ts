// GENERATED from apps/web/src/lib/reel/types.ts by apps/backend/scripts/sync-renderer.mjs.
// Edit the web file and run `npm run sync:renderer`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/types.ts
//
// A hand reel on the web. The read is the backend's (apps/backend/src/app/lib/
// runout/read-runout.ts RunoutRead, plus the equity the route adds); the doc is
// the reel the editor builds on top of it. Stored in reel_drafts
// (supabase/app/migrations/20261110120000_web_studio.sql).

import type { Platform } from './web-types';
import type { EndCardDesign } from './end-card';

/** Backend card code: rank then suit letter, "As", "Td", "9c". */
export type CardCode = string;
export type Street = 'preflop' | 'flop' | 'turn' | 'river';
type Seen = { frame: number; t: number } | null;

export interface StreetEquity {
    street: Street;
    near: number;
    far: number;
    others: number[];
}

/** What runout/read returns in its `result` phase (the fields the web uses). */
export interface ReadResult {
    near: (CardCode | null)[];
    far: (CardCode | null)[];
    board: (CardCode | null)[];
    sure: { near: boolean[]; far: boolean[]; board: boolean[] };
    reveals: Record<'flop' | 'turn' | 'river', Seen>;
    startStreet: Street;
    shown: { near: Seen; far: Seen };
    others: { cards: (CardCode | null)[]; sure: boolean[]; shown: Seen }[];
    hero: boolean;
    flags: string[];
    equity: {
        streets: StreetEquity[];
        winner: 'near' | 'far' | 'other' | 'split';
        nearHand?: string;
        farHand?: string;
    } | null;
}

export type LayerKind = 'text' | 'players' | 'runout' | 'stamp' | 'action' | 'image';

/** What a player did, for an action layer. */
export type ActionMove = 'check' | 'bet' | 'call' | 'raise' | 'all-in' | 'fold';

export interface ReelLayer {
    id: string;
    kind: LayerKind;
    /** Seconds on the clip. */
    from: number;
    until: number;
    /** Text and stamp layers. */
    text?: string;
    /** Vertical centre as a fraction of the frame; unset, each kind has its own place (lib/reel/render.ts). */
    y?: number;
    /** Horizontal centre as a fraction of the frame; unset, centred. */
    x?: number;
    animation?: 'pop' | 'fade' | 'type' | 'slide';
    /** Text layers: font size in pixels of the 1080-wide frame (the renderer's default when unset). */
    size?: number;
    /** Text layers: the pill's colour, "#RRGGBB" (the profile's primary when unset). */
    color?: string;
    /** Action layers: who acted (an index into seats()), what they did, and the amount as typed ("1,600"). */
    seat?: number;
    move?: ActionMove;
    amount?: string;
    /** Image layers: the picture's URL, its width as a fraction of the frame's, and its height ÷ width. */
    src?: string;
    width?: number;
    aspect?: number;
}

export type SafeArea = 'tiktok' | 'reels' | 'shorts' | 'off';

export interface ReelDoc {
    v: 1;
    /** The text layer that opens the reel; kept in step with its layer. */
    hookId: string | null;
    layers: ReelLayer[];
    endCard: boolean;
    /** Seconds the end card plays after the clip. */
    endCardSeconds: number;
    safeArea: SafeArea;
    watermark: boolean;
    /** Ready to post's "Let Poker Creator feature this hand"; unset until shown. */
    featureOk?: boolean;
    /** This reel's own end card ("just this reel" in the end card editor); unset ends on the brand's. */
    endCardDesign?: EndCardDesign;
    /** The names on the plates, by seat (Players tool); a blank one keeps "You", "Opponent" or "Player n". */
    players?: string[];
}

export type ReelStatus = 'uploading' | 'reading' | 'needs_check' | 'ready' | 'failed';

export interface PostState {
    status: 'sending' | 'sent' | 'posted' | 'failed';
    at: string;
    url?: string;
    error?: string;
}

export interface ReelDraft {
    id: string;
    title: string;
    status: ReelStatus;
    eventId: string | null;
    clipPath: string | null;
    clipDuration: number | null;
    clipWidth: number | null;
    clipHeight: number | null;
    read: ReadResult | null;
    readError: string | null;
    doc: ReelDoc;
    captions: Partial<Record<Platform, string>>;
    exportPath: string | null;
    exportedAt: string | null;
    posts: Partial<Record<Platform, PostState>>;
    createdAt: string;
    updatedAt: string;
}

/** A reel's place in the library: draft, exported but not posted, or posted. */
export function reelState(r: ReelDraft): 'draft' | 'exported' | 'posted' {
    if (Object.values(r.posts).some((p) => p?.status === 'posted' || p?.status === 'sent')) return 'posted';
    if (r.exportPath) return 'exported';
    return 'draft';
}
