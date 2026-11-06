// app/lib/kits/types.ts
//
// A style kit as stored in `reel_kits.pieces` and read by the app — the same
// shape as apps/mobile/lib/hand/kits.ts (KitDef). Every box is a fraction of
// its piece's width and height: where the app draws cards, names, the equity
// bar and words on top of the art.

export interface Box { x: number; y: number; w: number; h: number }

export interface KitPiece { url: string; w: number; h: number }
export type KitSticker = KitPiece & { name: string; role?: 'win' | 'lose' };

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
    /** The kit's own sound effects, one per moment of a hand (sounds.ts); unset on kits drawn before sound packs. */
    sounds?: Partial<Record<SoundSlot, KitSound>>;
}

export type SoundSlot = 'pop' | 'whoosh' | 'card' | 'card-2' | 'impact' | 'riser' | 'win' | 'lose';
/** A WAV in storage and how long it plays, in seconds. */
export interface KitSound { url: string; length: number }

export type PieceId = Exclude<keyof KitPieces, 'stickers' | 'sounds'> | 'stickers';

export interface KitRow {
    id: string;
    user_id: string;
    name: string;
    prompt: string;
    status: 'drawing' | 'ready' | 'failed';
    progress: { done: number; total: number };
    /** Every piece drawn so far; complete once `status` is ready. */
    pieces: Partial<KitPieces>;
    palette: string[];
    error: string | null;
    cost_usd: number;
}
