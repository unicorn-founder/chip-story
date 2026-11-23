// GENERATED from apps/web/src/lib/reel/kit.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/kit.ts
//
// A style kit as the backend stores it (`reel_kits.pieces`, apps/backend
// lib/kits/types.ts; the phone's KitDef in apps/mobile/lib/hand/kits.ts): PNG
// art drawn by the backend with boxes inside each piece — where the renderer
// puts cards, names, the equity bar and words on top — plus stickers, the end
// card art and, on newer kits, a sound per moment of a hand. Every box is a
// fraction of its piece's width and height.

import type { KitSoundSlot } from './types';

export interface Box { x: number; y: number; w: number; h: number }
export interface KitPiece { url: string; w: number; h: number }
export type KitSticker = KitPiece & { name: string; role?: 'win' | 'lose' };
export interface KitSound { url: string; length: number }

export interface KitPieces {
    mascot: KitPiece;
    board: KitPiece & { slots: Box[] };
    nameplate: KitPiece & { slots: Box[]; name: Box; bar: Box };
    check: KitPiece & { text: Box };
    bet: KitPiece & { text: Box };
    allin: KitPiece & { text: Box };
    cardBack: KitPiece;
    cutaway: KitPiece & { title: Box; art: Box; body: Box };
    stickers: KitSticker[];
    endcard: KitPiece;
    sounds?: Partial<Record<KitSoundSlot, KitSound>>;
}

/** What the reel renderer and the sound layout read of a kit; any piece may still be missing while it draws. */
export interface KitDef {
    id: string;
    name: string;
    palette: string[];
    pieces: Partial<KitPieces>;
}

const isPiece = (v: unknown): v is KitPiece => !!v && typeof v === 'object' && typeof (v as KitPiece).url === 'string' && !!(v as KitPiece).url;

/** `reel_kits.pieces` as stored, kept to the pieces that are drawn; anything malformed is left out. */
export function readPieces(raw: unknown): Partial<KitPieces> {
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (k === 'stickers') out.stickers = Array.isArray(v) ? v.filter(isPiece) : [];
        else if (k === 'sounds') out.sounds = v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, s]) => isPiece({ ...(s as object), w: 0, h: 0 }))) : undefined;
        else if (isPiece(v)) out[k] = v;
    }
    return out as Partial<KitPieces>;
}
