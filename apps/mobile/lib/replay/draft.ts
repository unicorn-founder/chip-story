// lib/replay/draft.ts
//
// A table replay as a phone hand draft, so it opens in the same editor as
// every other reel (app/hand/editor.tsx): texts, stickers, GIFs, sounds,
// voice-overs with subtitles, the end card, Ask and the export all work on it
// as on a filmed hand. Where a clip would be, the draft carries the web's
// replay (HandDraft.replay, apps/web lib/reel/replay.ts): the editor's preview
// draws the table there with the web's own renderer (components/replay/
// reel-player.tsx), and the export has the backend render the table as the
// clip (tableDoc, /api/reel/render) before laying the reel over it.
//
// The clip is virtual: no file (uri ''), its length the replay's, so nothing
// downloads, uploads or samples it. The table's own sounds — each moment's
// chips, cards, check — are ordinary sound layers of the bundled effects (ids
// `replay-…`), laid out again from the replay whenever it changes, so the
// preview plays them and the export mixes them like any other sound. The hand
// the editor knows (players, board, when each street lands) follows the replay
// for Ask and the hook; the replay itself is what's drawn.

import { newDraft, type AudioLayer, type HandDraft, type HandPlayer, type ReelLayer } from '@/lib/hand/store';
import { soundEffect, sfxPath } from '@/lib/hand/sfx';
import { autoEditHook } from '@/lib/hand/autoedit';
import { getCreator } from '@/lib/hand/creator';
import { preferredStyle } from '@/lib/hand/style';
import { newReplay, retold } from '@/lib/replay/web/replay-doc';
import { heroIndex, replayHook, replayLength, replaySounds, timelineOf, type ReplayDoc, type ToldHand } from '@/lib/replay/web/replay';
import type { ReelDoc } from '@/lib/replay/web/types';

/** Ids of the table's own sound layers: laid out again from the replay, never edited one by one. */
export const TABLE_SOUND = 'replay-';
export const isTableSound = (l: ReelLayer) => l.kind === 'audio' && l.id.startsWith(TABLE_SOUND);

/** The table's sounds as the phone's sound layers: each cue's bundled effect at its moment and volume. */
export function tableSounds(replay: ReplayDoc): AudioLayer[] {
    return replaySounds(replay).flatMap((w): AudioLayer[] => {
        const s = w.sound;
        const fx = s?.src.match(/\/sfx\/([\w-]+)\.m4a$/)?.[1];
        const local = fx ? soundEffect(fx) : undefined;
        if (!s || !fx || !local) return [];
        return [{
            id: `${TABLE_SOUND}${w.id.replace(/^replay-/, '')}`, kind: 'audio', from: w.from, to: w.until,
            uri: sfxPath(fx), name: local.name, offset: s.offset ?? 0, length: local.length, volume: s.volume ?? 1, role: 'fx',
        }];
    });
}

/** The players and board the editor knows, from the replay's hand: you first, then whoever played against you. */
function handOf(replay: ReplayDoc): Pick<HandDraft, 'players' | 'board' | 'boardSure' | 'reveals' | 'farShownAt' | 'kind'> {
    const h = replay.hand;
    const tl = timelineOf(replay);
    const hero = h.seats[heroIndex(h)];
    const others = h.seats.filter((s) => s.involved && !s.hero);
    const seat = (s: typeof hero, me: boolean): HandPlayer => {
        const known = s.cards.every(Boolean);
        return { name: me ? 'You' : s.name, stack: s.stack, cards: [s.cards[0] ?? null, s.cards[1] ?? null], sure: [!!s.cards[0], !!s.cards[1]], unknown: !known, me };
    };
    const board = [0, 1, 2, 3, 4].map((i) => h.board[i] ?? null);
    const at = (i: number) => tl.board[i] ?? null;
    return {
        players: [seat(hero, true), ...others.map((s) => seat(s, false))],
        board,
        boardSure: board.map((c) => !!c),
        reveals: { flop: at(0), turn: at(3), river: at(4) },
        farShownAt: tl.showdown,
        kind: 'betting',
    };
}

/**
 * The draft with this replay on it: its length, the hand the editor knows and
 * the table's sounds follow; layers that ran to the old end run to the new one.
 */
export function withReplay(d: HandDraft, replay: ReplayDoc): HandDraft {
    const before = d.clip.duration;
    const duration = replayLength(replay);
    const layers = (d.layers ?? [])
        .filter((l) => !isTableSound(l))
        .map((l) => (Math.abs(l.to - before) < 0.05 ? { ...l, to: duration } : l.to > duration ? { ...l, to: duration } : l));
    return {
        ...d,
        ...handOf(replay),
        replay,
        clip: { ...d.clip, uri: '', duration },
        frames: null,
        layers: [...layers, ...tableSounds(replay)],
    };
}

/** The same replay, told differently (an assumption changed): played through again, on the draft. */
export const withTold = (d: HandDraft, told: ToldHand): HandDraft => (d.replay ? withReplay(d, retold(d.replay, told)) : d);

/** A new replay draft from a told hand: the hook over the table, the table's sounds. Throws when the hand can't be played through. */
export function replayDraft(id: string, told: ToldHand, event: HandDraft['event']): HandDraft {
    const replay = newReplay({ ...told, text: told.text.slice(0, 2000) });
    const base = newDraft(id, { uri: '', duration: replayLength(replay), createdAt: Date.now() });
    const style = preferredStyle();
    const hook = autoEditHook(replayHook(replay.hand), style, getCreator(), replayLength(replay), 0.158);
    const d: HandDraft = {
        ...base,
        read: { step: 'done' },
        readSeen: true,
        // Laid out here: auto edit's plates and runout would draw the table twice.
        autoEdited: true,
        hook: hook.text,
        event,
        title: hook.text,
        style,
        layers: [hook],
    };
    return withReplay(d, replay);
}

/** The table alone, as the player and the export draw it under the reel's own layers: no texts, sounds, badge, watermark or end card. */
export function tableDoc(replay: ReplayDoc): ReelDoc {
    return { v: 1, hookId: null, layers: [], endCard: false, endCardSeconds: 0, safeArea: 'off', watermark: false, replay } as ReelDoc;
}

