// lib/hand/autoedit.ts
//
// Auto edit: the layer set a hand reel starts with once its cards are known,
// laid out the way creators already cut these reels (Felix's "jenzoouu" reels
// are the reference), so the user only tweaks:
//
//   hook      — the first hook suggestion, centred, until just before the flop;
//               on from the first frame (no fade in), which is the default cover
//   event     — the event's name right under the hook, in the brand's
//               secondary colour (orange without one); the hook takes the primary
//   strip     — the runout strip at the bottom, from when both hands are face
//               up to the end, never moved per scene
//   caption   — one key moment in caps, from the equity street by street:
//               "Ace on the flop!", "Tens hold!", "Ace on the river…"
//   badge     — the creator's avatar and @handle, top left, the whole clip
//   stamp     — WIN when I win, unless the user picked a stamp
//
// Everything is placed inside the area that Instagram Reels, Stories and
// TikTok all leave clear (lib/hand/platforms SAFE) — left of their button
// columns, between their top and bottom bars — and nothing depends on seeing a
// face. Every piece is an ordinary layer the user can move, restyle,
// retime or delete. Pure: the draft and its overlay states in, layers out.

import { BOX, DEFAULT_LAYOUT, centredInSafe, fitSafe, newLayerId, type BadgeLayer, type HandDraft, type ReelLayer, type StampKind, type TextLayer, type TextLook } from '@/lib/hand/store';
import { hookSuggestions, madeHand, type OverlayState } from '@/lib/hand/timeline';
import { cardId, handName, type CardCode } from '@/lib/hand/equity';
import { PHRASES, madeWord, rankWord, reelLang, type ReelLang } from '@/lib/hand/words';
import { onColor, type ReelStyle } from '@/lib/hand/style';
import { brandOf, type CreatorProfile } from '@/lib/hand/creator';
import { SAFE } from '@/lib/hand/platforms';

/** Fades for any text the user adds, and the hook's. */
export const TEXT_FADES = { fadeIn: 0.25, fadeOut: 0.3 } as const;

const CANVAS_H = 640;
/** The hook's box: 28 pt on a 32 pt line inside 6 pt of padding, at scale 1 (reel-overlay's hook style). */
const LINE_H = 32;
const BOX_PAD = 12;
/** Roughly how many characters of the hook font fit on one line of the box. */
const CHARS_PER_LINE = 17;

const HOOK_Y = 0.37;
/** How far the stamp reaches above the strip it sits on, canvas points before scaling (with its tilt). */
const STAMP_ABOVE = 28;
const HOOK_MAX = 4;
const HOOK_MIN = 1.5;

/**
 * A fade in, unless the layer starts with the clip: the first frame is the
 * reel's default cover, and it should show the hook, not a blank.
 */
const fadeInAt = (from: number, seconds: number) => (from > 0.05 ? seconds : undefined);

/** A text centred across the safe area at `scale`, or smaller if that's too wide for it. */
const centred = (y: number, scale: number) => centredInSafe(BOX.hook, y, fitSafe(BOX.hook, scale));

/** The hook's box height in canvas points, guessed from its length (it wraps at three lines). */
function textHeight(text: string, scale: number): number {
    const lines = Math.min(3, Math.max(1, Math.ceil(text.length / CHARS_PER_LINE)));
    return (lines * LINE_H + BOX_PAD) * scale;
}

export interface AutoEditOptions {
    style: ReelStyle;
    /** The creator profile; without one the reel gets no badge. */
    creator: CreatorProfile | null;
    lang?: ReelLang;
}

export interface AutoEdit {
    layers: ReelLayer[];
    stamp: StampKind;
    /** The hook's text, kept on the draft. */
    hook: string | null;
}

export function autoEdit(d: HandDraft, states: OverlayState[], { style, creator, lang = reelLang() }: AutoEditOptions): AutoEdit {
    const dur = d.clip.duration > 0 ? d.clip.duration : 1;
    const layers: ReelLayer[] = [];
    // The creator's brand: the hook in the primary colour (else as the reel's style has it),
    // the event and the key moment in the secondary.
    const { secondary } = brandOf(creator, style);
    const hookLook: TextLook | undefined = creator?.primary ? { ...style.hook, color: onColor(creator.primary), bg: creator.primary, bgOpacity: 1 } : undefined;
    const moment = { ...style.hook, color: onColor(secondary), bg: secondary, bgOpacity: 1 } satisfies TextLook;

    // Hook: until just before the flop lands, and never past four seconds.
    const hook = hookSuggestions(d, states, madeHand(d), lang)[0] ?? null;
    const flop = d.reveals.flop;
    const hookEnd = Math.min(dur, flop !== null && flop > 0 ? Math.max(HOOK_MIN, Math.min(HOOK_MAX, flop - 0.2)) : HOOK_MAX);
    if (hook) {
        layers.push({ id: newLayerId(), kind: 'text', text: hook, look: hookLook, place: centred(HOOK_Y, 1), from: 0, to: hookEnd, fadeOut: TEXT_FADES.fadeOut });
        // The event right under it, smaller, for as long.
        const event = d.event?.name.trim();
        if (event) {
            const y = HOOK_Y + (textHeight(hook, fitSafe(BOX.hook)) + 8) / CANVAS_H;
            layers.push({ id: newLayerId(), kind: 'text', text: event, look: moment, place: centred(y, 0.66), from: 0, to: hookEnd, fadeOut: TEXT_FADES.fadeOut });
        }
    }

    // The strip: from the moment both hands are face up (from the start, if they were) to the end,
    // on the safe area's lower edge.
    const shown = d.farShownAt ?? d.reveals.flop ?? 0;
    const stripFrom = shown < 0.5 ? 0 : Math.min(shown, dur - 1);
    const strip = DEFAULT_LAYOUT.strip;
    layers.push({ id: newLayerId(), kind: 'runout', variant: 'strip', place: strip, from: stripFrom, to: dur, fadeIn: fadeInAt(stripFrom, 0.35) });

    const key = keyMoment(d, states, lang);
    if (key) {
        const from = Math.min(key.at + 0.3, dur - 1);
        // Right above the strip and the stamp on it.
        const scale = fitSafe(BOX.hook, 0.9);
        const y = strip.y - (STAMP_ABOVE * strip.scale + 6 + textHeight(key.text, scale)) / CANVAS_H;
        layers.push({
            id: newLayerId(), kind: 'text', text: key.text, look: { ...moment, caps: true }, place: centred(y, scale),
            from, to: Math.min(dur, from + 3), fadeIn: 0.2, fadeOut: 0.25,
        } satisfies TextLayer);
    }

    if (creator?.handle) layers.push(badgeLayer(creator, dur));

    const won = finalEquity(states) === 100;
    return { layers, stamp: d.stamp === 'none' && won ? 'win' : d.stamp, hook };
}

/** Where the badge goes: top left, just inside the safe area. */
export const BADGE_PLACE = { x: SAFE.left, y: SAFE.top, scale: 1 } as const;

/** The creator's badge over the whole clip, fading out as the end card comes. */
export function badgeLayer(creator: CreatorProfile, dur: number): BadgeLayer {
    return {
        id: newLayerId(), kind: 'badge', handle: creator.handle, avatar: creator.avatar, platforms: creator.platforms,
        accent: creator.secondary ?? undefined, place: BADGE_PLACE, from: 0, to: dur, fadeOut: 0.3,
    };
}

/**
 * The draft laid out by auto edit. Photos, GIFs and sounds the user added stay,
 * on top; the texts, overlays and badge are replaced. Marks the draft so auto
 * edit never runs over it by itself again.
 */
export function withAutoEdit(d: HandDraft, states: OverlayState[], options: AutoEditOptions): HandDraft {
    const { layers, stamp, hook } = autoEdit(d, states, options);
    const kept = (d.layers ?? []).filter((l) => l.kind === 'image' || l.kind === 'gif' || l.kind === 'audio');
    return { ...d, layers: [...layers, ...kept], stamp, hook: hook ?? d.hook, autoEdited: true };
}

// ── The key moment ────────────────────────────────────────────────────

type Board = 'flop' | 'turn' | 'river';
const STREETS = ['preflop', 'flop', 'turn', 'river'] as const;

/** My equity on each street the reel shows, in street order. */
function myEquity(states: OverlayState[]): { street: (typeof STREETS)[number]; eq: number }[] {
    const out: { street: (typeof STREETS)[number]; eq: number }[] = [];
    for (const street of STREETS) {
        const s = states.find((x) => x.street === street);
        const eq = s?.rows.find((r) => r.me)?.equity;
        if (eq != null) out.push({ street, eq });
    }
    return out;
}

function finalEquity(states: OverlayState[]): number | null {
    const river = myEquity(states).find((x) => x.street === 'river');
    return river?.eq ?? null;
}

/**
 * One caption per reel, from how my equity moved street by street:
 *   - won, and one street swung it 30 points or more: that street's card
 *     ("Ace on the flop!"); on the flop, the card that made the hand
 *   - won from ahead (55% or more at the start) without such a swing: the hand
 *     held ("Tens hold!"), at the river
 *   - lost after being 70% or more: the card that took it ("Ace on the river…")
 *   - lost while behind all the way, or split: nothing
 */
export function keyMoment(d: HandDraft, states: OverlayState[], lang: ReelLang): { text: string; at: number } | null {
    const w = PHRASES[lang];
    const me = d.players.find((p) => p.me);
    const opp = d.players.find((p) => !p.me && !p.unknown);
    if (!me || !opp || me.cards.some((c) => !c) || opp.cards.some((c) => !c)) return null;
    const eq = myEquity(states);
    const last = eq[eq.length - 1];
    if (!last || last.street !== 'river' || (last.eq !== 100 && last.eq !== 0)) return null;
    const steps = eq.slice(1).map((x, i) => ({ street: x.street as Board, delta: x.eq - eq[i].eq, before: eq[i].eq }));
    const at = (street: Board) => d.reveals[street];

    if (last.eq === 100) {
        const swing = steps.filter((s) => s.delta >= 30 && at(s.street) !== null).sort((a, b) => b.delta - a.delta)[0];
        if (swing) return { text: hitText(me.cards as CardCode[], d.board, swing.street, lang, 'hit'), at: at(swing.street)! };
        const river = at('river') ?? at('turn') ?? at('flop');
        if (eq[0].eq >= 55 && river !== null) return { text: w.hold(me.cards as CardCode[]), at: river };
        return null;
    }
    // Lost: the street it went away on, after having been 70% or more.
    const peak = eq.findIndex((x) => x.eq >= 70);
    if (peak < 0) return null;
    const fall = steps.slice(peak).filter((s) => s.delta < 0 && at(s.street) !== null).sort((a, b) => a.delta - b.delta)[0];
    if (!fall) return null;
    return { text: hitText(opp.cards as CardCode[], d.board, fall.street, lang, 'beat'), at: at(fall.street)! };
}

/** "Ace on the flop!" / "Ace on the river…": the card a street brought for `hole`. */
function hitText(hole: CardCode[], board: (CardCode | null)[], street: Board, lang: ReelLang, kind: 'hit' | 'beat'): string {
    const say = PHRASES[lang][kind];
    if (street === 'turn' && board[3]) return say(rankWord(board[3], lang), 'turn');
    if (street === 'river' && board[4]) return say(rankWord(board[4], lang), 'river');
    const flop = board.slice(0, 3).filter((c): c is CardCode => !!c);
    const card = flopCard(hole, flop, lang);
    if (card) return say(card, 'flop');
    return kind === 'hit' ? PHRASES[lang].whatAFlop : PHRASES[lang].thatFlop;
}

const ORDER = '23456789TJQKA';
const BIG = new Set(['Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush']);

/**
 * What on the flop made the hand: a card pairing a hole card (the highest), else
 * a straight or better it completed, else null.
 */
function flopCard(hole: CardCode[], flop: CardCode[], lang: ReelLang): string | null {
    const paired = flop.filter((c) => hole.some((h) => h[0] === c[0])).sort((a, b) => ORDER.indexOf(b[0]) - ORDER.indexOf(a[0]))[0];
    if (paired) return rankWord(paired, lang);
    if (flop.length !== 3) return null;
    const name = handName([...hole, ...flop].map(cardId));
    return BIG.has(name) ? madeWord(name, lang) : null;
}
