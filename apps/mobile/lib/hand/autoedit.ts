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
//   sounds    — a sound effect on each of those moments (lib/hand/autosound.ts)
//
// Everything is placed inside the area that Instagram Reels, Stories and
// TikTok all leave clear (lib/hand/platforms SAFE) — left of their button
// columns, between their top and bottom bars — and nothing depends on seeing a
// face. Every piece is an ordinary layer the user can move, restyle,
// retime or delete. Its texts are written in the app's language (lib/hand/words,
// lib/i18n/poker), the language the reel goes out in. Pure: the draft and its
// overlay states in, layers out.

import { BOX, DEFAULT_LAYOUT, MEDIA_W, centredInSafe, fitSafe, newLayerId, type BadgeLayer, type HandDraft, type ReelLayer, type StampKind, type TextLayer, type TextLook } from '@/lib/hand/store';
import { formatChips } from '@/lib/hand/hand';
import { KIT_W, PLATE_GAP, boardHeight, bubbleHeight, kitSounds, platesHeight, type BubbleKind, type Kit } from '@/lib/hand/kits';
import { hookSuggestions, madeHand, resultTime, type OverlayState } from '@/lib/hand/timeline';
import { autoSounds, withSounds } from '@/lib/hand/autosound';
import { cardId, handName, type CardCode } from '@/lib/hand/equity';
import { PHRASES, madeWord, rankWord, reelLang, type ReelLang } from '@/lib/hand/words';
import { onColor, type ReelStyle } from '@/lib/hand/style';
import { brandOf, endsOnCard, signsWithBadge, type CreatorProfile } from '@/lib/hand/creator';
import { SAFE } from '@/lib/hand/platforms';
import { poker } from '@/lib/i18n/poker';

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
/** The strip's extra height when the hands get their own row (three or more players): an xs card row and the gap above it. */
export const STRIP_HANDS_ROW = 28;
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
export function textHeight(text: string, scale: number): number {
    const lines = Math.min(3, Math.max(1, Math.ceil(text.length / CHARS_PER_LINE)));
    return (lines * LINE_H + BOX_PAD) * scale;
}

export interface AutoEditOptions {
    style: ReelStyle;
    /** The creator profile; without one the reel gets no badge. */
    creator: CreatorProfile | null;
    lang?: ReelLang;
    /** The style kit the reel is drawn in: laid out as kitLayout does instead. */
    kit?: Kit | null;
}

export interface AutoEdit {
    layers: ReelLayer[];
    stamp: StampKind;
    /** The hook's text, kept on the draft. */
    hook: string | null;
}

export function autoEdit(d: HandDraft, states: OverlayState[], { style, creator, lang = reelLang(), kit }: AutoEditOptions): AutoEdit {
    if (kit) return kitLayout(d, states, kit, { style, creator, lang });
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
    // A multiway strip puts the hands on a second row (reel-overlay's Strip): raised by that row, so it still ends on the edge.
    const base = DEFAULT_LAYOUT.strip;
    const strip = d.players.length > 2 ? { ...base, y: base.y - (STRIP_HANDS_ROW * base.scale) / CANVAS_H } : base;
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

    if (signsWithBadge(creator ?? null)) layers.push(badgeLayer(creator!, dur));

    const won = finalEquity(states) === 100;
    return { layers, stamp: d.stamp === 'none' && won ? 'win' : d.stamp, hook };
}

// ── In a style kit ────────────────────────────────────────────────────
//
// The same reel drawn in a kit's art (Figma "Reel styles", Spec · How busy):
// the players' plates stacked together at the top, under the badge, from when
// both hands are face up; the board centred on the safe area's lower edge
// (where the strip goes), card backs until the flop; the hook, the all-in and
// the key moment in the kit's bubbles, in the space between; a winner's and a
// loser's sticker by their plates once it's decided. Each piece has a priority
// for How busy (lib/hand/density.ts) and grows from the point it's anchored at.

const CW = 360;
/** Room the badge takes at the top of the safe area before the plates start. */
const BADGE_ROOM = 54;
/** A sticker's width on the canvas at scale 1 (photos are MEDIA_W wide before scaling). */
const STICKER_W = 54;
/** The watermark line under a kit's board (kit-overlay's brand), canvas points. */
const BRAND_H = 14;
/** The size plates and board are at Balanced (lib/hand/density): bubbles are fitted between them there. */
const BUBBLE_FIT_SIZE = 0.8;

const PRIORITY = { board: 1, plates: 0.95, hook: 0.9, moment: 0.7, winSticker: 0.55, boardBacks: 0.4, allin: 0.35, loseSticker: 0.3 } as const;

export function kitLayout(d: HandDraft, states: OverlayState[], kit: Kit, { style, creator, lang = reelLang() }: Omit<AutoEditOptions, 'kit'>): AutoEdit {
    const dur = d.clip.duration > 0 ? d.clip.duration : 1;
    const layers: ReelLayer[] = [];
    const left = SAFE.left * CW, right = SAFE.right * CW, top = SAFE.top * CANVAS_H, bottom = SAFE.bottom * CANVAS_H;
    const mid = (left + right) / 2;
    const place = (x: number, y: number, scale = 1) => ({ x: x / CW, y: y / CANVAS_H, scale });

    // When both hands are face up, and the street times.
    const shown = d.farShownAt ?? d.reveals.flop ?? 0;
    const from = shown < 0.5 ? 0 : Math.min(shown, dur - 1);
    const flop = d.reveals.flop;
    const result = d.reveals.river ?? d.reveals.turn ?? flop;

    // Plates at the top, under the badge.
    const rows = Math.max(1, states[states.length - 1]?.rows.length ?? d.players.length);
    const pw = KIT_W.plate, ph = platesHeight(kit, rows);
    const platesY = top + (creator?.handle ? BADGE_ROOM : 0);
    layers.push({
        id: newLayerId(), kind: 'players', kitPart: 'plates', place: place(mid - pw / 2, platesY), from, to: dur, fadeIn: fadeInAt(from, 0.35),
        priority: PRIORITY.plates, grow: { w: pw, h: ph, ax: 0.5, ay: 0 },
    });

    // The board on the safe area's lower edge: card backs until the flop, then the streets.
    const bw = KIT_W.board, bh = boardHeight(kit);
    // The PokerCreator.ai line under the board stays inside the safe area too.
    const boardPlace = place(mid - bw / 2, bottom - bh - (d.watermark ? BRAND_H : 0));
    const grow = { w: bw, h: bh, ax: 0.5, ay: 1 };
    const streets = flop !== null && flop > from + 0.5 ? flop : from;
    if (streets > from) {
        layers.push({ id: newLayerId(), kind: 'runout', variant: 'board', kitPart: 'board-backs', place: boardPlace, from, to: streets, fadeIn: fadeInAt(from, 0.35), priority: PRIORITY.boardBacks, grow });
    }
    layers.push({ id: newLayerId(), kind: 'runout', variant: 'board', kitPart: 'board', place: boardPlace, from: streets, to: dur, fadeIn: streets > from ? undefined : fadeInAt(from, 0.35), priority: PRIORITY.board, grow });

    // Bubbles fit the space between the plates and the board as it is at Balanced (both
    // shrink towards their edges as the reel gets calmer), and don't shrink themselves.
    const s = BUBBLE_FIT_SIZE;
    const roomTop = platesY + ph * s + 8, roomBottom = boardPlace.y * CANVAS_H + bh * (1 - s) - 8;
    const bubble = (kind: BubbleKind, text: string, span: { from: number; to: number }, priority: number, kitPart: string, box: { top: number; bottom: number }, callout = true): TextLayer => {
        const bhgt = bubbleHeight(kit, kind);
        const scale = Math.min(1, (box.bottom - box.top) / bhgt);
        const y = (box.top + box.bottom) / 2 - (bhgt * scale) / 2;
        return {
            id: newLayerId(), kind: 'text', text, bubble: kind, kitPart, look: { ...style.hook, caps: true }, place: place(mid - (KIT_W.bubble * scale) / 2, y, scale),
            ...span, fadeIn: fadeInAt(span.from, 0.2), fadeOut: 0.25, priority, callout,
        };
    };

    // The hook, at the top before the plates come.
    const hook = hookSuggestions(d, states, madeHand(d), lang)[0] ?? null;
    const hookEnd = Math.min(dur, flop !== null && flop > 0 ? Math.max(HOOK_MIN, Math.min(HOOK_MAX, flop - 0.2)) : HOOK_MAX, from >= HOOK_MIN ? from - 0.05 : HOOK_MAX);
    if (hook) {
        // Where the plates go, unless they're already up by then: the space under them.
        const box = from >= hookEnd - 0.05 ? { top: platesY, bottom: platesY + bubbleHeight(kit, 'check') } : { top: roomTop, bottom: roomBottom };
        layers.push({ ...bubble('check', hook, { from: 0, to: hookEnd }, PRIORITY.hook, 'hook', box, false), fadeIn: undefined });
    }

    // All in, before the hands are shown.
    if (d.kind === 'allin' && from >= 1.5) {
        const at = Math.min(1.2, from * 0.4);
        const me = d.players.find((p) => p.me);
        const text = me?.stack ? `${poker.allIn} ${formatChips(me.stack)}` : poker.allIn;
        // Before the hands are shown there are no plates or board yet: the space under the hook.
        layers.push(bubble('allin', text, { from: at, to: from - 0.05 }, PRIORITY.allin, 'allin', { top: platesY + bubbleHeight(kit, 'check') + 8, bottom: bottom - 8 }));
    }

    // The key moment.
    const key = keyMoment(d, states, lang);
    if (key) {
        const at = Math.min(key.at + 0.3, dur - 1);
        layers.push(bubble('check', key.text, { from: at, to: Math.min(dur, at + 3) }, PRIORITY.moment, 'moment', { top: roomTop, bottom: roomBottom }));
    }

    // Stickers by the winner's and the loser's plates, once it's decided.
    const last = states[states.length - 1];
    if (last && result !== null && result < dur - 0.5) {
        const plateH = platesHeight(kit, 1);
        const sticker = (role: 'win' | 'lose', seat: number, priority: number) => {
            const s = kit.pieces.stickers.find((x) => x.role === role);
            const row = last.rows.findIndex((r) => r.seat === seat);
            if (!s || row < 0) return;
            const scale = STICKER_W / MEDIA_W, h = (STICKER_W * s.h) / s.w;
            const x = Math.min(right - STICKER_W, mid + pw / 2 - 8);
            const y = platesY + row * (plateH + PLATE_GAP) + plateH / 2 - h / 2;
            layers.push({
                id: newLayerId(), kind: 'image', uri: '', sticker: s.name, aspect: s.w / s.h, kitPart: `${role}-sticker`, place: { ...place(x, y, scale), rotation: role === 'win' ? -6 : -10 },
                from: result + 0.2, to: dur, fadeIn: 0.2, priority, grow: { w: MEDIA_W, h: MEDIA_W / (s.w / s.h), ax: 0, ay: 0.5 },
            });
        };
        const winner = last.rows.find((r) => r.equity === 100);
        const loser = last.rows.find((r) => r.equity === 0);
        if (winner) sticker('win', winner.seat, PRIORITY.winSticker);
        if (loser) sticker('lose', loser.seat, PRIORITY.loseSticker);
    }

    if (signsWithBadge(creator ?? null)) layers.push(badgeLayer(creator!, dur));

    const won = finalEquity(states) === 100;
    return { layers, stamp: d.stamp === 'none' && won ? 'win' : d.stamp, hook };
}

/** One piece of a kit the user adds by hand from the Style drawer. */
export type KitPieceChoice = { kind: 'board' } | { kind: 'plates' } | { kind: 'bubble'; bubble: BubbleKind } | { kind: 'sticker'; name: string };

/**
 * A kit piece as its own layer, where the kit's layout would put it: plates at
 * the top, the board on the safe area's lower edge, a callout or sticker in the
 * middle. Board and plates run from `at` to the end, a callout or sticker for
 * three seconds. Added by the user, so auto edit keeps it out of How busy. No
 * fade in: it starts at the playhead, where a fade would leave it invisible.
 */
export function kitPieceLayer(d: HandDraft, kit: Kit, piece: KitPieceChoice, at: number, creator: CreatorProfile | null, style: ReelStyle): ReelLayer {
    const dur = d.clip.duration > 0 ? d.clip.duration : 1;
    const from = Math.max(0, Math.min(at, dur - 0.5));
    const left = SAFE.left * CW, right = SAFE.right * CW, top = SAFE.top * CANVAS_H, bottom = SAFE.bottom * CANVAS_H;
    const mid = (left + right) / 2;
    const place = (x: number, y: number, scale = 1) => ({ x: x / CW, y: y / CANVAS_H, scale });
    const brief = { from, to: Math.min(dur, from + 3), fadeOut: 0.25 };
    switch (piece.kind) {
        case 'plates':
            return { id: newLayerId(), kind: 'players', place: place(mid - KIT_W.plate / 2, top + (creator?.handle ? BADGE_ROOM : 0)), from, to: dur };
        case 'board': {
            const bh = boardHeight(kit);
            return { id: newLayerId(), kind: 'runout', variant: 'board', place: place(mid - KIT_W.board / 2, bottom - bh - (d.watermark ? BRAND_H : 0)), from, to: dur };
        }
        case 'bubble': {
            const text = piece.bubble === 'allin' ? poker.allIn : piece.bubble === 'bet' ? poker.bet : poker.check;
            const y = CANVAS_H * 0.42 - bubbleHeight(kit, piece.bubble) / 2;
            return { id: newLayerId(), kind: 'text', text, bubble: piece.bubble, look: { ...style.hook, caps: true }, place: place(mid - KIT_W.bubble / 2, y), ...brief };
        }
        case 'sticker': {
            const st = kit.pieces.stickers.find((x) => x.name === piece.name);
            const aspect = st ? st.w / st.h : 1;
            const w = STICKER_W * 1.6;
            return { id: newLayerId(), kind: 'image', uri: '', sticker: piece.name, aspect, place: { ...place(mid - w / 2, CANVAS_H * 0.36, w / MEDIA_W), rotation: -6 }, ...brief };
        }
    }
}

/** Where the badge goes: top left, just inside the safe area. */
export const BADGE_PLACE = { x: SAFE.left, y: SAFE.top, scale: 1 } as const;

/**
 * The hook as auto edit makes it, in the creator's brand, centred at `y` (a
 * fraction of the canvas) for the whole of `dur`: a table replay's, over its
 * table (lib/replay/draft.ts), where auto edit itself never runs.
 */
export function autoEditHook(text: string, style: ReelStyle, creator: CreatorProfile | null, dur: number, y = HOOK_Y): TextLayer {
    const look: TextLook | undefined = creator?.primary ? { ...style.hook, color: onColor(creator.primary), bg: creator.primary, bgOpacity: 1 } : undefined;
    return { id: newLayerId(), kind: 'text', text, look, place: centred(y, 1), from: 0, to: dur };
}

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
    // A kit's stickers are its layout, not the user's: they're laid out again.
    const kept = (d.layers ?? []).filter((l) => (l.kind === 'image' || l.kind === 'gif' || l.kind === 'audio') && !l.kitPart);
    return withAutoSounds({ ...d, layers: [...layers, ...kept], stamp, hook: hook ?? d.hook, autoEdited: true }, states, options);
}

/**
 * The draft with its auto sounds laid out again from the hand as it is now
 * (lib/hand/autosound.ts): the hook, the streets, the key moment, the result
 * and the end card, in the style kit's own sounds where it has them. Sounds the
 * user added stay.
 */
export function withAutoSounds(d: HandDraft, states: OverlayState[], { creator, lang = reelLang(), kit }: Pick<AutoEditOptions, 'creator' | 'lang' | 'kit'>): HandDraft {
    const dur = d.clip.duration > 0 ? d.clip.duration : 1;
    const key = keyMoment(d, states, lang);
    const resultAt = d.stampSpan?.from ?? resultTime(d) ?? states[states.length - 1]?.t0 ?? dur * 0.8;
    const hook = (d.layers ?? []).some((l) => l.kind === 'text' && l.from < 0.1 && !!d.hook && l.text === d.hook);
    const sounds = autoSounds(d, states, {
        hook, key: key && { at: key.at, kind: key.kind }, stamp: d.stamp, resultAt, endCard: !!creator && endsOnCard(d.outro, creator),
        kit: kitSounds(kit ?? null),
    });
    return withSounds(d, sounds);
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
export function keyMoment(d: HandDraft, states: OverlayState[], lang: ReelLang): { text: string; at: number; kind: 'hit' | 'hold' | 'beat' } | null {
    const w = PHRASES[lang];
    const me = d.players.find((p) => p.me);
    // The opponent whose cards a losing caption names: in a multiway pot, the one who won it.
    const winner = states[states.length - 1]?.rows.find((r) => !r.me && r.equity === 100)?.seat;
    const opp = (winner != null ? d.players[winner] : null) ?? d.players.find((p) => !p.me && !p.unknown);
    if (!me || !opp || me.cards.some((c) => !c) || opp.cards.some((c) => !c)) return null;
    const eq = myEquity(states);
    const last = eq[eq.length - 1];
    if (!last || last.street !== 'river' || (last.eq !== 100 && last.eq !== 0)) return null;
    const steps = eq.slice(1).map((x, i) => ({ street: x.street as Board, delta: x.eq - eq[i].eq, before: eq[i].eq }));
    const at = (street: Board) => d.reveals[street];

    if (last.eq === 100) {
        const swing = steps.filter((s) => s.delta >= 30 && at(s.street) !== null).sort((a, b) => b.delta - a.delta)[0];
        if (swing) return { text: hitText(me.cards as CardCode[], d.board, swing.street, lang, 'hit'), at: at(swing.street)!, kind: 'hit' };
        const river = at('river') ?? at('turn') ?? at('flop');
        if (eq[0].eq >= 55 && river !== null) return { text: w.hold(me.cards as CardCode[]), at: river, kind: 'hold' };
        return null;
    }
    // Lost: the street it went away on, after having been 70% or more.
    const peak = eq.findIndex((x) => x.eq >= 70);
    if (peak < 0) return null;
    const fall = steps.slice(peak).filter((s) => s.delta < 0 && at(s.street) !== null).sort((a, b) => a.delta - b.delta)[0];
    if (!fall) return null;
    return { text: hitText(opp.cards as CardCode[], d.board, fall.street, lang, 'beat'), at: at(fall.street)!, kind: 'beat' };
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
