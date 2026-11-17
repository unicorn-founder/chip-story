// src/lib/reel/from-mobile.ts
//
// A hand reel made on the phone, as the web shows it. The phone saves its
// drafts to reel_drafts in its own model (doc_format 'mobile-1': apps/mobile
// lib/hand/store.ts HandDraft, pushed by lib/sync/reels.ts): the hand as the
// creator corrected it (players, board, reveal times) and layers placed the
// phone's way. The web can't edit that model yet, so it lists the reel from
// the corrected hand (the cards on the card, the hook, the names) and its
// editor shows a notice instead (app/(editor)/reels/[id]/edit). Converting the
// layers both ways comes next.
//
// Pure: no React, no DOM.

import { firstDoc } from './hand';
import type { CardCode, ReadResult, ReelDoc } from './types';

/** The parts of the phone's draft the web reads. */
interface PhoneDraft {
    players?: { name: string; cards: (CardCode | null)[]; sure?: boolean[]; unknown?: boolean; me?: boolean }[];
    board?: (CardCode | null)[];
    boardSure?: boolean[];
    reveals?: { flop: number | null; turn: number | null; river: number | null };
    farShownAt?: number | null;
    clipStartsOnFlop?: boolean;
    hook?: string | null;
    layers?: { kind: string; text?: string }[];
}

/** The names a phone draft starts its seats with; anything else the creator typed. */
const DEFAULT_NAME = /^(You|Opponent|Player \d+)$/;

/** The phone's corrected hand as a read, with the backend's equity when there was one. */
export function phoneRead(doc: PhoneDraft, read: Partial<ReadResult> | null): ReadResult {
    const players = doc.players ?? [];
    const cards = (i: number) => (players[i] && !players[i].unknown ? players[i].cards.slice(0, 2) : [null, null]);
    const sure = (i: number) => players[i]?.sure?.slice(0, 2) ?? [true, true];
    const seen = (t: number | null | undefined) => (t == null ? null : { frame: 0, t });
    const board = (doc.board ?? []).concat([null, null, null, null, null]).slice(0, 5);
    return {
        near: cards(0),
        far: cards(1),
        board,
        sure: { near: sure(0), far: sure(1), board: board.map((c, i) => doc.boardSure?.[i] ?? !!c) },
        reveals: { flop: seen(doc.reveals?.flop), turn: seen(doc.reveals?.turn), river: seen(doc.reveals?.river) },
        startStreet: doc.clipStartsOnFlop ? 'flop' : 'preflop',
        shown: { near: seen(0), far: seen(doc.farShownAt) },
        others: players.slice(2).map((_, i) => ({ cards: cards(i + 2), sure: sure(i + 2), shown: null })),
        hero: !!players[0]?.me,
        flags: [],
        equity: read?.equity ?? null,
    };
}

/** A web doc to list the phone's reel with: the first layout over its hand, its hook and its players' names. */
export function phoneDoc(doc: PhoneDraft, read: ReadResult, duration: number): ReelDoc {
    const base = firstDoc(read, duration);
    const hook = doc.layers?.find((l) => l.kind === 'text')?.text ?? doc.hook ?? null;
    return {
        ...base,
        layers: hook ? base.layers.map((l) => (l.id === base.hookId ? { ...l, text: hook } : l)) : base.layers,
        players: (doc.players ?? []).map((p) => (DEFAULT_NAME.test(p.name) ? '' : p.name)),
    };
}
