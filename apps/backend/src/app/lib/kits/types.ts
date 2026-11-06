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
}

export type PieceId = Exclude<keyof KitPieces, 'stickers'> | 'stickers';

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
