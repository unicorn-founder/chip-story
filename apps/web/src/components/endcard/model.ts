// src/components/endcard/model.ts
//
// What the end card editor edits, and the small rules every part of it
// shares: the card as one state — the design (lib/reel/end-card.ts: how it
// moves and sounds) and the brand's look (layout, button, line, colours, which
// live on the creator profile) — so one undo covers both; what's selected; the
// parts on show and their names; where the playhead rests; the nine layouts by
// their Figma names; and the edits the panels, inspector, stage and timeline
// all make. Pure: no React.

import type { CreatorProfile, EndCardLayout, Kit } from '@/lib/data/profile';
import {
    ANIM_NAME, BG_MOVE_NAME, CARD_ELEMENTS, ELEMENT_NAME, MAX_LENGTH, MIN_LENGTH, PX, cardId, musicBed, soundEffect,
    type Anim, type CardElement, type CardExtra, type CardPlace, type EndCardDesign,
} from '@/lib/reel/end-card';
import type { RenderProfile } from '@/lib/reel/render';

export type CardLook = Pick<CreatorProfile, 'endCard' | 'cta' | 'platforms' | 'primary' | 'secondary'>;

/** The card being edited: what undo steps through and Save keeps. */
export interface CardState { design: EndCardDesign; look: CardLook }

/**
 * What's selected: one of the card's parts ('avatar', 'handle', 'cta', 'line'),
 * an extra ('extra:<id>', as the renderer's CardBox ids), the music, a sound
 * ('sound:<id>'), the background, or nothing (the whole card).
 */
export type Selection = CardElement | `extra:${string}` | 'music' | `sound:${string}` | 'bg' | null;

export type Scope = 'every' | 'reel';

/** The nine layouts in the brand kit's order, named as Figma names them. */
export const LAYOUTS: { id: EndCardLayout; name: string }[] = [
    { id: 'spotlight', name: 'Spotlight' }, { id: 'black', name: 'Black' }, { id: 'brand', name: 'Brand' },
    { id: 'gradient', name: 'Gradient' }, { id: 'card', name: 'Card' }, { id: 'lower', name: 'Lower third' },
    { id: 'poster', name: 'Poster' }, { id: 'split', name: 'Split' }, { id: 'neon', name: 'Neon' },
];
export const layoutName = (id: EndCardLayout) => LAYOUTS.find((l) => l.id === id)?.name ?? id;

/** Where an added text goes: the phone's spots (apps/mobile/app/end-card.tsx POSITIONS). */
export const POSITIONS = { top: 0.17, middle: 0.5, bottom: 0.8 } as const;
export type Position = keyof typeof POSITIONS;

/** A text's colours (the phone's TEXT_COLOURS). */
export const TEXT_COLOURS = ['#FFFFFF', '#000000', '#FFD54A', '#F26B1D', '#FF4D8D', '#7C5CFF', '#2F80ED', '#22C55E'];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const round2 = (v: number) => Math.round(v * 100) / 100;
export const secs = (v: number) => `${(Math.round(v * 10) / 10).toFixed(1)} s`;
export const pct = (v: number) => `${Math.round(v * 100)}%`;

export const isExtra = (s: Selection): s is `extra:${string}` => !!s && s.startsWith('extra:');
export const isSound = (s: Selection): s is `sound:${string}` => !!s && s.startsWith('sound:');
export const isPart = (s: Selection): s is CardElement => !!s && (CARD_ELEMENTS as string[]).includes(s);
export const extraOf = (d: EndCardDesign, s: Selection) => (isExtra(s) ? d.extras.find((x) => x.id === s.slice(6)) : undefined);
export const soundOf = (d: EndCardDesign, s: Selection) => (isSound(s) ? d.sounds.find((x) => x.id === s.slice(6)) : undefined);

/** The card's parts on show: a button or line without words isn't drawn, and a deleted one is gone. */
export function shownParts(s: CardState): CardElement[] {
    return CARD_ELEMENTS.filter((k) => !s.design.hidden.includes(k) && (k === 'cta' ? !!s.look.cta.trim() : k === 'line' ? !!s.look.platforms.trim() : true));
}

/** "@felix", "Follow for more poker", "Twitch · YouTube", "Avatar". */
export function partLabel(el: CardElement, look: CardLook, handle: string): string {
    if (el === 'handle') return `@${handle}`;
    if (el === 'cta') return look.cta.trim() || ELEMENT_NAME.cta;
    if (el === 'line') return look.platforms.trim() || ELEMENT_NAME.line;
    return ELEMENT_NAME[el];
}

export const extraLabel = (x: CardExtra) => (x.kind === 'text' ? x.text?.trim() || 'Text' : x.label?.trim() || 'Picture');

/** "Avatar · Pop": a lane's or row's name with how it comes in. */
export const withAnim = (label: string, a: Anim) => (a.in === 'none' ? label : `${label} · ${ANIM_NAME[a.in]}`);

/** Where the playhead waits when the editor opens: once everything has come in. */
export function restTime(s: CardState): number {
    const d = s.design;
    const ins = [...shownParts(s).map((k) => d.anims[k]), ...d.extras.map((x) => x.anim)].map((a) => a.at + (a.in === 'none' ? 0 : a.speed));
    return round2(Math.min(d.duration - 0.05, Math.max(0, ...ins) + 0.25));
}

/** The renderer's profile for this state: the brand's handle and photo, the look being edited, the design, and its kit. */
export function renderProfileOf(s: CardState, brand: { handle: string; avatarUrl: string | null }, kits: Kit[]): RenderProfile {
    const kit = s.design.kitId ? kits.find((k) => k.id === s.design.kitId) : undefined;
    return {
        handle: brand.handle, platforms: s.look.platforms, cta: s.look.cta, primary: s.look.primary, secondary: s.look.secondary,
        endCard: s.look.endCard, badgeOn: false, avatarUrl: brand.avatarUrl, endCardDesign: s.design,
        kit: kit ? { id: kit.id, pieces: kit.pieces } : null,
    };
}

/** "Background · drawn · Drift": the background's lane. */
export function backgroundLabel(s: CardState, kits: Kit[], hasClip: boolean): string {
    const d = s.design;
    const kit = d.kitId ? kits.find((k) => k.id === d.kitId) : undefined;
    const source = d.art ? 'drawn' : kit ? kit.name : hasClip && ['spotlight', 'card', 'poster', 'lower', 'split'].includes(s.look.endCard) ? 'the clip' : layoutName(s.look.endCard);
    return ['Background', source, d.bg.move !== 'none' ? BG_MOVE_NAME[d.bg.move] : null].filter(Boolean).join(' · ');
}

export const musicLabel = (d: EndCardDesign) => (d.music ? `${d.music.name}${d.music.fadeOut ? ' · fades out at the end' : ''}` : '');

/** How long a sound runs on the timeline: the effect's own length, or a second for a file. */
export const soundLength = (s: { fx?: string }) => soundEffect(s.fx)?.length ?? 1;

// ── Edits ─────────────────────────────────────────────────────────────

type DesignFn = (d: EndCardDesign) => EndCardDesign;

/** The selected part's or extra's animation changed. */
export function setAnim(sel: Selection, patch: Partial<Anim>): DesignFn {
    return (d) => {
        if (isPart(sel)) return { ...d, anims: { ...d.anims, [sel]: { ...d.anims[sel], ...patch } } };
        if (isExtra(sel)) return { ...d, extras: d.extras.map((x) => (x.id === sel.slice(6) ? { ...x, anim: { ...x.anim, ...patch } } : x)) };
        return d;
    };
}

export const animOf = (d: EndCardDesign, sel: Selection): Anim | null => (isPart(sel) ? d.anims[sel] : extraOf(d, sel)?.anim ?? null);

export function setExtra(id: string, patch: Partial<CardExtra>): DesignFn {
    return (d) => ({ ...d, extras: d.extras.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
}

export function setPlace(el: CardElement, patch: Partial<CardPlace>): DesignFn {
    return (d) => {
        const p = { dx: 0, dy: 0, scale: 1, ...d.places[el], ...patch };
        return { ...d, places: { ...d.places, [el]: { dx: Math.round(p.dx), dy: Math.round(p.dy), scale: round2(p.scale) } } };
    };
}

/** A new length, with every start still inside it. */
export function setLength(v: number): DesignFn {
    return (d) => {
        const duration = clamp(Math.round(v * 2) / 2, MIN_LENGTH, MAX_LENGTH);
        const fit = (a: Anim) => ({ ...a, at: Math.min(a.at, round2(duration - 0.3)) });
        return {
            ...d, duration,
            anims: Object.fromEntries(CARD_ELEMENTS.map((k) => [k, fit(d.anims[k])])) as EndCardDesign['anims'],
            extras: d.extras.map((x) => ({ ...x, anim: fit(x.anim) })),
            sounds: d.sounds.map((s) => ({ ...s, at: Math.min(s.at, round2(duration - 0.1)) })),
        };
    };
}

/** Deletes what's selected: a part is hidden (it keeps its room), anything else goes. */
export function remove(sel: Selection): DesignFn {
    return (d) => {
        if (isPart(sel)) return { ...d, hidden: [...d.hidden.filter((k) => k !== sel), sel] };
        if (isExtra(sel)) return { ...d, extras: d.extras.filter((x) => x.id !== sel.slice(6)) };
        if (isSound(sel)) return { ...d, sounds: d.sounds.filter((x) => x.id !== sel.slice(6)) };
        if (sel === 'music') return { ...d, music: null };
        return d;
    };
}

/** A copy of an extra or a sound, a little apart from the original; the new selection with it. */
export function duplicate(d: EndCardDesign, sel: Selection): { design: EndCardDesign; selected: Selection } | null {
    const x = extraOf(d, sel);
    if (x) {
        const copy: CardExtra = { ...x, id: cardId(), x: clamp(x.x + 0.05, 0.05, 0.95), y: clamp(x.y + 0.04, 0.05, 0.95) };
        return { design: { ...d, extras: [...d.extras, copy] }, selected: `extra:${copy.id}` };
    }
    const s = soundOf(d, sel);
    if (s) {
        const copy = { ...s, id: cardId(), at: round2(Math.min(d.duration - 0.1, s.at + 0.5)) };
        return { design: { ...d, sounds: [...d.sounds, copy] }, selected: `sound:${copy.id}` };
    }
    return null;
}

/** Where something added now starts: the playhead, or 0.3 s in when it sits at the end. */
export const startAt = (t: number, d: EndCardDesign) => (t >= d.duration - 0.05 ? 0.3 : round2(Math.min(t, d.duration - 0.3)));

export function newText(text: string, where: Position, at: number): CardExtra {
    return { id: cardId(), kind: 'text', text: text.slice(0, 80), x: 0.5, y: POSITIONS[where], scale: 1, color: '#FFFFFF', anim: { in: 'pop', out: 'none', loop: 'none', at, speed: 0.4 } };
}

/** A picture on the card: an upload, or a style kit's piece. `aspect` is width ÷ height. */
export function newPicture(uri: string, aspect: number, label: string, at: number, kitPiece?: CardExtra['kitPiece'], n = 0): CardExtra {
    return {
        id: cardId(), kind: 'image', uri, aspect: Math.round(aspect * 1000) / 1000, label: label.slice(0, 80), ...(kitPiece ? { kitPiece } : {}),
        // Kit pieces low on the card and off to the sides, clear of the avatar and handle, as the phone places them.
        x: kitPiece ? (n % 2 ? 0.73 : 0.27) : 0.5, y: kitPiece ? 0.78 : 0.72, scale: kitPiece ? 0.7 : 1,
        anim: { in: 'pop', out: 'none', loop: 'none', at, speed: 0.4 },
    };
}

/** A kit picked (or none): its pieces from another kit go with the old one, as on the phone. */
export function pickKit(kitId: string | null): DesignFn {
    return (d) => ({ ...d, kitId, extras: d.extras.filter((x) => !x.kitPiece || x.kitPiece.kitId === kitId) });
}

/** A drag on the stage, in fractions of the frame, as a part's offset in phone canvas pixels. */
export function placeFromDrag(start: CardPlace | undefined, dx: number, dy: number): CardPlace {
    const p = start ?? { dx: 0, dy: 0, scale: 1 };
    return { dx: Math.round(p.dx + (dx * 1080) / PX), dy: Math.round(p.dy + (dy * 1920) / PX), scale: p.scale };
}

export const bedName = (id: string | undefined) => musicBed(id)?.name;
