// GENERATED from apps/web/src/lib/reel/types.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/types.ts
//
// A hand reel on the web. The read is the backend's (apps/backend/src/app/lib/
// runout/read-runout.ts RunoutRead, plus the equity the route adds); the doc is
// the reel the editor builds on top of it. Stored in reel_drafts
// (supabase/app/migrations/20261110120000_web_studio.sql).

import type { Platform } from './web-types';
import type { EndCardDesign } from './end-card';
import type { Peer, PhoneBase } from './from-mobile';
import type { ReelStyle } from './style';
import type { ReplayDoc } from './replay';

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

export type LayerKind = 'text' | 'players' | 'runout' | 'stamp' | 'action' | 'image' | 'audio';

/** The moment of the hand an automatic sound marks (lib/reel/autosound.ts). */
export type AutoCue = 'hook' | 'shown' | 'flop' | 'turn' | 'river' | 'sweat' | 'swing' | 'result' | 'outro';
/** A style kit's sound slots (apps/backend lib/kits/types.ts). */
export type KitSoundSlot = 'pop' | 'whoosh' | 'card' | 'card-2' | 'impact' | 'riser' | 'win' | 'lose';
/** A piece of a style kit a layer draws (lib/reel/kit-layout.ts). */
export type KitPart = 'board' | 'nameplate' | 'check' | 'bet' | 'allin' | 'mascot' | 'cardBack' | 'cutaway' | 'sticker';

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
    /**
     * Runout layers: 'strip' is the phone's runout strip, the board and each hand with its
     * equity on one row (render.ts drawStrip); unset is the board alone, the hands on the plates.
     */
    variant?: 'strip';
    /** Image layers: the picture's URL, its width as a fraction of the frame's (a strip's too), and its height ÷ width. */
    src?: string;
    width?: number;
    aspect?: number;
    /**
     * How much the layer matters when the reel is made calmer (ReelDoc.density),
     * 0..1: it shows while priority ≥ 1 − density. Unset always shows (what the
     * creator added themselves). Layers a style kit or the auto layout made carry one.
     */
    priority?: number;
    /** A callout (a bubble, a sticker): a calmer reel shows it for a shorter part of its span. */
    callout?: boolean;
    /** Which kit piece the layer draws, when a style kit laid it out. */
    kitPart?: KitPart;
    /** Sticker layers from a kit: the sticker's name in the kit. */
    sticker?: string;
    /** Audio layers: the sound. `src` is a public URL or /audio/…; it plays from `offset` s into the file for until − from s. */
    sound?: {
        src: string;
        name: string;
        offset: number;
        /** The file's own length, seconds. */
        length: number;
        volume: number;
        /** Made by the auto sounds for this moment; re-laid out when the hand changes. */
        auto?: AutoCue;
        role?: 'fx' | 'voice' | 'music';
        /**
         * A voice-over's words as heard, seconds into the file (backend
         * app/lib/voice.ts): drawn as subtitles while the layer plays
         * (render.ts drawCaptions), at the layer's x and y. They move and trim
         * with the sound, since they're part of it.
         */
        words?: { text: string; from: number; to: number }[];
        /** Subtitles off for these words; unset or true shows them. */
        captions?: boolean;
    };
    /** Made from a phone layer (lib/reel/from-mobile.ts): which one, and this layer's fingerprint as made, to tell later whether it was edited. */
    peer?: Peer;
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
    /** How the reel looks (Style tool); unset is the default style (lib/reel/style.ts). */
    style?: ReelStyle;
    /** The style kit the reel is drawn in; null or unset draws it in `style`. */
    kitId?: string | null;
    /** How busy, 0 calm … 1 loud (lib/reel/density.ts); unset is the profile's, else 0.5. */
    density?: number;
    /** How many automatic sound effects play, 0 none … 1 all (lib/reel/autosound.ts); unset is the profile's, else 0.6. */
    sounds?: number;
    /** The clip's own sound, 0 muted … 1 as filmed; unset is 1. */
    clipVolume?: number;
    /** The clip's loudness in dB every 0.1 s, measured once in the editor; the auto sounds fit their volume to it. */
    loudness?: number[];
    /** Made from a phone draft (lib/reel/from-mobile.ts): what only the phone has, kept for the way back. */
    phone?: PhoneBase;
    /**
     * A still of the clip in chip-photos (a public URL): the reel's preview in the
     * library and on the phone. Made when the clip is uploaded (lib/reel/read-pipeline.ts),
     * or by the phone for a reel read there.
     */
    poster?: string;
    /** A copy of the sample hand (app/(studio)/sample-actions.ts): the editor shows its first-reel walkthrough on it. */
    sample?: boolean;
    /**
     * A table replay (lib/reel/replay.ts): the hand as the player told it, drawn
     * as a table instead of a clip. The reel then has no clip; its length is the
     * replay's, and render.ts draws the table where the video would be.
     */
    replay?: ReplayDoc;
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
    /** 'phone': made in the app and saved in its own model (lib/reel/from-mobile.ts); the web lists it but can't edit it yet. Unset, made here. */
    origin?: 'phone';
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
