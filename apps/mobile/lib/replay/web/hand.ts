// GENERATED from apps/web/src/lib/reel/hand.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/hand.ts
//
// Turning a read into things people see: card faces, who is who, equity per
// street, the reel's first layout, hook ideas and captions. Pure functions,
// shared by the server pages and the editor.

import type { Platform } from './web-types';
import type { ActionMove, CardCode, ReadResult, ReelDoc, ReelDraft, ReelLayer, Street } from './types';

const SUIT: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RANK_WORD: Record<string, string> = { A: 'ace', K: 'king', Q: 'queen', J: 'jack', T: 'ten', '9': 'nine', '8': 'eight', '7': 'seven', '6': 'six', '5': 'five', '4': 'four', '3': 'three', '2': 'two' };

/** "As" → "A♠"; null stays null. */
export function face(code: CardCode | null | undefined): string | null {
    if (!code || code.length < 2) return null;
    return code[0].toUpperCase() + (SUIT[code[1].toLowerCase()] ?? code[1]);
}

/** "A♠" → "As". */
export function code(faceCard: string): CardCode {
    const suit = Object.entries(SUIT).find(([, s]) => s === faceCard.slice(-1))?.[0] ?? faceCard.slice(-1).toLowerCase();
    return faceCard.slice(0, -1).replace('10', 'T') + suit;
}

export const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];

export function streetLabel(s: Street): string {
    return s[0].toUpperCase() + s.slice(1);
}

/**
 * The seats as the reel shows them: the filmer's hand is "You" when the read
 * says one is theirs. `names` (ReelDoc.players, the Players tool) renames
 * seats; a blank name keeps the default.
 */
export function seats(read: ReadResult, names?: string[]): { label: string; fallback: string; cards: (string | null)[]; sure: boolean[]; key: 'near' | 'far' | 'other' }[] {
    const out = [
        { fallback: read.hero ? 'You' : 'Player 1', cards: read.near.map(face), sure: read.sure.near, key: 'near' as const },
        { fallback: read.hero ? 'Opponent' : 'Player 2', cards: read.far.map(face), sure: read.sure.far, key: 'far' as const },
        ...read.others.map((o, i) => ({ fallback: `Player ${i + 3}`, cards: o.cards.map(face), sure: o.sure, key: 'other' as const })),
    ];
    return out.map((s, i) => ({ ...s, label: names?.[i]?.trim() || s.fallback }));
}

const MOVE_WORDS: Record<ActionMove, [you: string, they: string]> = {
    check: ['check', 'checks'], bet: ['bet', 'bets'], call: ['call', 'calls'], raise: ['raise to', 'raises to'], 'all-in': ['go all in', 'is all in'], fold: ['fold', 'folds'],
};

/** An action layer as the reel says it: "You bet 1,600", "Opponent calls", "Player 3 folds". */
export function actionLabel(l: Pick<ReelLayer, 'seat' | 'move' | 'amount'>, names: string[]): string {
    const who = names[l.seat ?? 0] ?? `Player ${(l.seat ?? 0) + 1}`;
    const [you, they] = MOVE_WORDS[l.move ?? 'bet'];
    const amount = l.move === 'check' || l.move === 'fold' ? '' : (l.amount ?? '').trim();
    return `${who} ${who === 'You' ? you : they}${amount ? ` ${amount}` : ''}`;
}

/** Cards the read wasn't sure of, for the "check this card" prompts. */
export function unsure(read: ReadResult): { where: 'near' | 'far' | 'board'; index: number; guess: string | null }[] {
    const out: { where: 'near' | 'far' | 'board'; index: number; guess: string | null }[] = [];
    (['near', 'far', 'board'] as const).forEach((where) => read.sure[where].forEach((ok, index) => { if (!ok) out.push({ where, index, guess: face(read[where][index]) }); }));
    return out;
}

/** Board cards out by `street`. */
export function boardAt(read: ReadResult, street: Street): (string | null)[] {
    const n = street === 'preflop' ? 0 : street === 'flop' ? 3 : street === 'turn' ? 4 : 5;
    return read.board.slice(0, 5).map((c, i) => (i < n ? face(c) : null));
}

/** The street showing at second `t` of the clip. */
export function streetAt(read: ReadResult, t: number): Street {
    let s: Street = read.startStreet === 'preflop' ? 'preflop' : read.startStreet;
    for (const st of ['flop', 'turn', 'river'] as const) {
        const r = read.reveals[st];
        if (r && t >= r.t) s = st;
    }
    return s;
}

export function equityAt(read: ReadResult, street: Street): { near: number; far: number } | null {
    const e = read.equity?.streets.find((x) => x.street === street);
    return e ? { near: e.near, far: e.far } : null;
}

/** The street where the filmer's equity swung most, for the hook. */
function swing(read: ReadResult): { street: Street; before: number } | null {
    const streets = read.equity?.streets ?? [];
    let best: { street: Street; before: number } | null = null;
    let biggest = 0;
    for (let i = 1; i < streets.length; i++) {
        const d = Math.abs(streets[i].near - streets[i - 1].near);
        if (d > biggest) { biggest = d; best = { street: streets[i].street, before: streets[i - 1].near }; }
    }
    return best;
}

/** A few hook lines from the hand; the first becomes the reel's opening text. */
export function hookIdeas(read: ReadResult | null): string[] {
    if (!read) return ['Would you call here?', 'Watch the river.'];
    const s = swing(read);
    const near = read.near.filter(Boolean) as CardCode[];
    const far = read.far.filter(Boolean) as CardCode[];
    const handName = (cs: CardCode[]) => (cs.length === 2 ? (cs[0][0] === cs[1][0] ? `pocket ${RANK_WORD[cs[0][0]]}s` : `${RANK_WORD[cs[0][0]]}-${RANK_WORD[cs[1][0]]}${cs[0][1] === cs[1][1] ? ' suited' : ''}`) : 'my hand');
    const ideas: string[] = [];
    if (s) ideas.push(`${Math.round(s.before)}% … and then the ${s.street}`);
    if (near.length === 2 && far.length === 2) ideas.push(`${handName(near)} against ${handName(far)}. Do you call?`);
    if (read.equity?.winner === 'near' && s && s.before < 50) ideas.push(`One card to come. ${Math.round(s.before)}%.`);
    if (read.equity?.winner === 'far') ideas.push(`${Math.round(read.equity.streets.at(-2)?.near ?? 80)}% and I lost`);
    ideas.push('Would you call here?');
    return [...new Set(ideas)].slice(0, 4);
}

let seq = 0;
export const layerId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * The reel the editor opens with once a read is in, and what Auto lays out
 * again: plates and runout the whole clip, the hook up front, and when the
 * filmer wins a line for the river and a WIN stamp (the phone's auto edit,
 * apps/mobile/lib/hand/autoedit.ts).
 */
export function firstDoc(read: ReadResult | null, duration: number): ReelDoc {
    const end = Math.max(1, duration);
    const hook: ReelLayer = { id: layerId(), kind: 'text', text: hookIdeas(read)[0], from: 0, until: Math.min(2.4, end), y: 0.42, animation: 'pop' };
    const layers: ReelLayer[] = [
        hook,
        { id: layerId(), kind: 'players', from: 0, until: end },
        { id: layerId(), kind: 'runout', from: 0, until: end },
    ];
    const river = read?.reveals.river;
    if (river && read?.equity?.winner === 'near') layers.push({ id: layerId(), kind: 'text', text: 'And then the river…', from: river.t, until: Math.min(end, river.t + 2.5), y: 0.42, animation: 'pop' });
    if (read?.equity?.winner === 'near') {
        const from = Math.round(Math.min(Math.max(0, end - 1), (river?.t ?? end * 0.75) + 0.6) * 10) / 10;
        layers.push({ id: layerId(), kind: 'stamp', text: 'WIN', from, until: end, y: 0.56, animation: 'pop' });
    }
    return { v: 1, hookId: hook.id, layers, endCard: true, endCardSeconds: 3, safeArea: 'tiktok', watermark: true };
}

export function hookOf(doc: ReelDoc): string | null {
    return doc.layers.find((l) => l.id === doc.hookId)?.text ?? null;
}

const LIMIT: Record<Platform, number> = { tiktok: 2200, youtube: 100, instagram: 2200 };
export const captionLimit = (p: Platform) => LIMIT[p];

/** A caption per platform, written from the hook and the hand. Users edit them on Ready to post. */
export function captionsFor(draft: Pick<ReelDraft, 'read' | 'doc' | 'title'>): Record<Platform, string> {
    const hook = hookOf(draft.doc) ?? draft.title;
    const near = draft.read ? draft.read.near.map(face).filter(Boolean).join(' ') : '';
    const far = draft.read ? draft.read.far.map(face).filter(Boolean).join(' ') : '';
    const vs = near && far ? `${near} vs ${far}. ` : '';
    return {
        tiktok: `${hook} ${vs}Would you have called? #poker #pokertok #allin`.replace(/\s+/g, ' ').trim(),
        youtube: `${draft.title}: ${hook} #shorts #poker`.slice(0, LIMIT.youtube),
        instagram: `${vs}${hook} #poker #pokerlife #tournamentpoker`.replace(/\s+/g, ' ').trim(),
    };
}

/** "0:24" from seconds. */
export function clock(seconds: number | null | undefined): string {
    const s = Math.max(0, Math.round(seconds ?? 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "0:07.4" from seconds, for the editor. */
export function clockTenths(seconds: number): string {
    const s = Math.max(0, seconds);
    return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}
