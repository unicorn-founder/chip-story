// GENERATED from apps/web/src/lib/reel/end-card.ts by apps/mobile/scripts/sync-replay.mjs.
// Edit the web file and run `node scripts/sync-replay.mjs`; changes here are overwritten.
/* eslint-disable */

// src/lib/reel/end-card.ts
//
// The end card as a short reel of its own, edited in the end card editor
// (components/endcard/, Figma "Web app — Studio (draft)" → End card editor,
// 272:5058): how long it runs, how each of the card's parts comes in, goes and
// loops (the avatar, the @handle, the button, the line under the handle), where
// each sits, extra texts and pictures on top, the background (the clip's last
// frame, a drawn scene or a style kit's art, and how it moves), a music bed and
// sound effects. The layout, call to action, line and colours stay on the
// creator profile (lib/data/profile.ts); this is what moves and what's heard.
//
// Saved with the brand (creator_profiles.end_card_design) so every reel ends on
// it; a reel can carry its own copy (ReelDoc.endCardDesign, "just this reel").
// The shape is the phone's (apps/mobile/lib/hand/end-card-design.ts) so the two
// can share it, plus the web's `art` (a drawn background; the phone keeps that
// on its profile) and two music switches. Positions and motion are in the
// phone's 360×640 canvas pixels; the renderer draws at 3× (PX).
//
// Pure: no React, no DOM. lib/reel/render.ts draws with animState and bgMotion,
// the editor edits it, the export schedules its audio (cardAudio).

import type { CreatorProfile, EndCardLayout } from './web-types';

export type CardElement = 'avatar' | 'handle' | 'cta' | 'line';
export const CARD_ELEMENTS: CardElement[] = ['avatar', 'handle', 'cta', 'line'];
export const ELEMENT_NAME: Record<CardElement, string> = { avatar: 'Avatar', handle: 'Handle', cta: 'Button', line: 'Line' };

export type AnimIn = 'none' | 'fade' | 'pop' | 'slide' | 'bounce' | 'type';
export type AnimOut = 'none' | 'fade';
export type AnimLoop = 'none' | 'pulse' | 'float' | 'sway' | 'wiggle' | 'hop' | 'spin';
export const ANIM_INS: AnimIn[] = ['none', 'fade', 'pop', 'slide', 'bounce', 'type'];
export const ANIM_LOOPS: AnimLoop[] = ['none', 'pulse', 'float', 'sway', 'wiggle', 'hop', 'spin'];
export const ANIM_NAME: Record<AnimIn | AnimLoop | AnimOut, string> = {
    none: 'None', fade: 'Fade', pop: 'Pop', slide: 'Slide up', bounce: 'Bounce', type: 'Typewriter',
    pulse: 'Pulse', float: 'Float', sway: 'Sway', wiggle: 'Wiggle', hop: 'Hop', spin: 'Spin',
};

export interface Anim {
    in: AnimIn;
    out: AnimOut;
    loop: AnimLoop;
    /** When it starts coming in, and how long that takes, in seconds. */
    at: number;
    speed: number;
}

/** A text or picture on top of the card. */
export interface CardExtra {
    id: string;
    kind: 'text' | 'image';
    text?: string;
    /** image: a style kit's piece instead of an upload: the kit's id and the piece's name ("mascot"). */
    kitPiece?: { kitId: string; piece: string };
    /** image: its URL (the phone keeps a file path here), its width ÷ height, and what it shows. */
    uri?: string;
    aspect?: number;
    label?: string;
    /** Centre as fractions of the card, and a scale. */
    x: number;
    y: number;
    scale: number;
    color?: string;
    anim: Anim;
}

/** A built-in bed (MUSIC_BEDS) or a file of the creator's own. */
export interface CardMusic {
    id: string;
    name: string;
    uri?: string;
    volume: number;
    fadeOut: boolean;
    /** Web: the bed starts where its beat lands on the avatar coming in. */
    onBeat?: boolean;
    /** Web: the bed starts quietly before the card, under the clip's last seconds. */
    underClip?: boolean;
}

/** A sound effect (SOUND_EFFECTS) or a file, from `at` seconds into the card. */
export interface CardSound { id: string; fx?: string; uri?: string; name: string; at: number; volume: number }

/** How the art behind the card moves on its own. */
export type BgMove = 'none' | 'zoom-in' | 'zoom-out' | 'pan' | 'drift' | 'shake';
export const BG_MOVES: BgMove[] = ['none', 'zoom-in', 'zoom-out', 'pan', 'drift', 'shake'];
export const BG_MOVE_NAME: Record<BgMove, string> = { none: 'Still', 'zoom-in': 'Zoom in', 'zoom-out': 'Zoom out', pan: 'Pan', drift: 'Drift', shake: 'Shake' };
/** Effects drawn over the art: particles and light. */
export type BgFx = 'embers' | 'sparkles' | 'snow' | 'smoke' | 'rain' | 'glow';
export const BG_FX: BgFx[] = ['embers', 'sparkles', 'snow', 'smoke', 'rain', 'glow'];
export const BG_FX_NAME: Record<BgFx, string> = { embers: 'Embers', sparkles: 'Sparkles', snow: 'Snow', smoke: 'Smoke', rain: 'Rain', glow: 'Glow' };

export interface CardBg {
    move: BgMove;
    fx: BgFx[];
    /** 0–1: how far it moves, how many particles. */
    strength: number;
    /**
     * The art brought to life: a short looping clip in our storage made by the
     * backend's /api/hand/animate, how it moves, and the art it was made from
     * (`from`), so it only plays over that art.
     */
    video: { uri: string; motion: string; from?: string } | null;
}

/** One of the card's own parts moved or resized: canvas pixels off where the layout puts it, and a size. */
export interface CardPlace { dx: number; dy: number; scale: number }

export interface EndCardDesign {
    duration: number;
    /** The style kit the card is drawn in (its end card art); null draws the layout on its own. */
    kitId: string | null;
    anims: Record<CardElement, Anim>;
    extras: CardExtra[];
    music: CardMusic | null;
    sounds: CardSound[];
    /** How dark the layer over the art is, 0–1; null keeps the layout's own (OVERLAY). */
    overlay: number | null;
    places: Partial<Record<CardElement, CardPlace>>;
    /** Parts the creator deleted; they keep their room, so the rest stay put. */
    hidden: CardElement[];
    bg: CardBg;
    /** Web: a background drawn from a description (the brand chat's "art"), its public URL; null for none. */
    art?: string | null;
}

export const MIN_LENGTH = 2;
export const MAX_LENGTH = 6;
/** Web frame pixels per phone canvas pixel: 1080 / 360. */
export const PX = 3;

const fade = (at = 0): Anim => ({ in: 'fade', out: 'none', loop: 'none', at, speed: 0.35 });

/** What every end card did before the editor: each part fading in over 0.35 s, for 3 s, silent. */
export function defaultDesign(): EndCardDesign {
    return { duration: 3, kitId: null, anims: { avatar: fade(), handle: fade(0.1), cta: fade(0.2), line: fade(0.3) }, extras: [], music: null, sounds: [], overlay: null, places: {}, hidden: [], bg: { move: 'none', fx: [], strength: 0.6, video: null }, art: null };
}

/** A saved design with anything an older version left out filled in. */
export function normalizeDesign(d: Partial<EndCardDesign> | null | undefined): EndCardDesign {
    const base = defaultDesign();
    if (!d || typeof d !== 'object') return base;
    return {
        duration: clamp(typeof d.duration === 'number' ? d.duration : base.duration, MIN_LENGTH, MAX_LENGTH),
        kitId: d.kitId ?? null,
        anims: { ...base.anims, ...(d.anims ?? {}) },
        extras: Array.isArray(d.extras) ? d.extras : [],
        music: d.music ?? null,
        sounds: Array.isArray(d.sounds) ? d.sounds : [],
        overlay: typeof d.overlay === 'number' ? clamp(d.overlay, 0, 1) : null,
        places: d.places ?? {},
        hidden: Array.isArray(d.hidden) ? d.hidden : [],
        bg: { ...base.bg, ...(d.bg ?? {}) },
        art: typeof d.art === 'string' ? d.art : null,
    };
}

/** The design a reel ends on: its own copy when it has one, else the brand's. */
export function designFor(profile: Pick<CreatorProfile, 'endCardDesign'>, own?: EndCardDesign | null): EndCardDesign {
    return normalizeDesign(own ?? profile.endCardDesign);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;
const easeOutBack = (p: number) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
function easeOutBounce(p: number): number {
    const n = 7.5625, d = 2.75;
    if (p < 1 / d) return n * p * p;
    if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
    if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
    return n * (p -= 2.625 / d) * p + 0.984375;
}
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/**
 * How a part looks at `t`: fully there when `t` is undefined (a still). Moves
 * are in phone canvas pixels, rotation in degrees; `chars` is how much of a
 * text a typewriter shows.
 */
export interface AnimState { opacity: number; translateY: number; scale: number; chars: number | null; translateX: number; rotate: number }

const SHOWN: AnimState = { opacity: 1, translateY: 0, scale: 1, chars: null, translateX: 0, rotate: 0 };

export function animState(a: Anim, t: number | undefined, duration: number, length = 0): AnimState {
    if (t === undefined) return SHOWN;
    let s: AnimState = { ...SHOWN };
    if (a.in !== 'none') {
        const p = clamp((t - a.at) / Math.max(0.05, a.speed), 0, 1);
        switch (a.in) {
            case 'fade': s.opacity = p; break;
            case 'pop': s = { ...s, opacity: clamp(p * 3, 0, 1), scale: p === 0 ? 0 : 0.4 + 0.6 * easeOutBack(p) }; break;
            case 'slide': s = { ...s, opacity: p, translateY: 40 * (1 - easeOutCubic(p)) }; break;
            case 'bounce': s = { ...s, opacity: clamp(p * 4, 0, 1), translateY: -70 * (1 - easeOutBounce(p)) }; break;
            case 'type': s = length ? { ...s, chars: Math.round(p * length), opacity: p > 0 ? 1 : 0 } : { ...s, opacity: p }; break;
        }
    } else if (t < a.at) {
        s.opacity = 0;
    }
    // Idle loops once it has come in, from rest, so nothing jumps when one starts.
    const u = t - a.at - (a.in !== 'none' ? a.speed : 0);
    if (u > 0) {
        const w = (period: number) => Math.sin((u / period) * Math.PI * 2);
        switch (a.loop) {
            case 'pulse': s.scale *= 1 + 0.045 * w(1.1); break;
            case 'float': s.translateY += -10 * w(2.4); break;
            case 'sway': s.rotate += 6 * w(2); break;
            case 'wiggle': s.rotate += 7 * Math.sin(u * 22) * (0.5 + 0.5 * w(1.4)); break;
            case 'hop': s.translateY += -26 * Math.abs(w(1.6)); s.scale *= 1 + 0.03 * Math.abs(w(1.6)); break;
            case 'spin': s.rotate += (u * 120) % 360; break;
        }
    }
    if (a.out === 'fade') s.opacity *= clamp((duration - t) / Math.max(0.05, a.speed), 0, 1);
    return s;
}

/** Whether the art moves or has effects for the whole card. */
export const bgAlive = (d: EndCardDesign) => d.bg.move !== 'none' || d.bg.fx.length > 0;

/** Where a background's camera move is at `t`: a scale and a shift in phone canvas pixels. */
export function bgMotion(bg: CardBg, t: number, duration: number): { scale: number; x: number; y: number } {
    const k = bg.strength;
    const p = clamp(t / duration, 0, 1);
    switch (bg.move) {
        case 'zoom-in': return { scale: 1 + 0.16 * k * easeInOut(p), x: 0, y: 0 };
        case 'zoom-out': return { scale: 1 + 0.16 * k * (1 - easeInOut(p)), x: 0, y: 0 };
        case 'pan': return { scale: 1 + 0.14 * k, x: 46 * k * (easeInOut(p) * 2 - 1), y: 0 };
        case 'drift': return { scale: 1 + 0.12 * k, x: Math.sin(t * 0.9) * 22 * k, y: Math.cos(t * 0.7) * 16 * k };
        case 'shake': return { scale: 1 + 0.06 * k, x: (Math.sin(t * 37) + Math.sin(t * 23)) * 3.5 * k, y: (Math.cos(t * 31) + Math.sin(t * 19)) * 3.5 * k };
        default: return { scale: 1, x: 0, y: 0 };
    }
}

/** "Animate everything in one go": each part comes in the way it does now, 0.15 s after the one before, in reading order. */
export function staggered(d: EndCardDesign, how: AnimIn = 'pop'): EndCardDesign {
    const order: CardElement[] = ['avatar', 'handle', 'cta', 'line'];
    const anims = { ...d.anims };
    order.forEach((k, i) => { anims[k] = { ...anims[k], in: anims[k].in === 'none' || anims[k].in === 'fade' ? how : anims[k].in, at: Math.round(i * 0.15 * 100) / 100 }; });
    return { ...d, anims };
}

// ── Layouts ───────────────────────────────────────────────────────────

/** Each layout's own layer over what's behind it. Lower and Split cover nothing. */
export const OVERLAY: Partial<Record<EndCardLayout, number>> = { spotlight: 0.5, black: 0.55, brand: 0.55, gradient: 0.55, card: 0.35, poster: 0.62, neon: 0.55 };
/** Layouts over the clip's last frame blurred; the rest cover it or frame it sharp. */
export const BLURRED: EndCardLayout[] = ['spotlight', 'card', 'poster'];

/** The layer the card draws: the design's when set, else the layout's own; null for a layout without one. */
export function overlayOf(layout: EndCardLayout, d: EndCardDesign): number | null {
    const own = OVERLAY[layout];
    return own === undefined ? null : d.overlay ?? own;
}

// ── Music and sounds ──────────────────────────────────────────────────

export interface MusicBed { id: string; name: string; mood: string; length: number; src: string }

/** The phone's built-in beds (apps/mobile/lib/hand/end-card-music.ts), served from public/audio/music. */
export const MUSIC_BEDS: MusicBed[] = [
    { id: 'neon-nights', name: 'Neon Nights', mood: 'Synthwave · driving', length: 10, src: '/audio/music/neon-nights.m4a' },
    { id: 'high-roller', name: 'High Roller', mood: 'Trap · swagger', length: 10, src: '/audio/music/high-roller.m4a' },
    { id: 'felt-smoke', name: 'Felt & Smoke', mood: 'Lo-fi · calm', length: 9.89, src: '/audio/music/felt-smoke.m4a' },
    { id: 'jackpot', name: 'Jackpot', mood: 'Funk · celebration', length: 8.73, src: '/audio/music/jackpot.m4a' },
    { id: 'big-stage', name: 'Big Stage', mood: 'Cinematic · epic', length: 7.55, src: '/audio/music/big-stage.m4a' },
];
export const musicBed = (id: string | undefined) => MUSIC_BEDS.find((m) => m.id === id);

export type SoundGroup = 'cards' | 'moves' | 'hits' | 'tension' | 'result' | 'crowd';
export const SOUND_GROUPS: { key: SoundGroup; label: string }[] = [
    { key: 'cards', label: 'Cards and chips' }, { key: 'moves', label: 'Pops and transitions' }, { key: 'hits', label: 'Hits' },
    { key: 'tension', label: 'Tension' }, { key: 'result', label: 'Win and lose' }, { key: 'crowd', label: 'Crowd and memes' },
];

export interface SoundEffect { id: string; name: string; length: number; group: SoundGroup; src: string; variant?: true }

const FX: [id: string, name: string, length: number, group: SoundGroup, variant?: true][] = [
    ['card-flip', 'Card flip', 0.2, 'cards'], ['card-flip-2', 'Card slap', 0.18, 'cards'], ['card-flip-3', 'Flop', 0.47, 'cards'], ['card-peel', 'Card squeeze', 1.19, 'cards'],
    ['card-shuffle', 'Shuffle', 1, 'cards'], ['chips', 'Chips all in', 1.2, 'cards'], ['chip-riffle', 'Chip riffle', 1.12, 'cards'], ['chip-splash', 'Chips in the pot', 0.9, 'cards'],
    ['table-knock', 'Knock', 0.43, 'cards'], ['pop', 'Pop', 0.2, 'moves'], ['pop-2', 'Blip', 0.48, 'moves', true], ['pop-3', 'Tock', 0.08, 'moves', true],
    ['whoosh', 'Whoosh', 0.39, 'moves'], ['whoosh-2', 'Swish', 0.45, 'moves', true], ['whoosh-3', 'Rush', 0.95, 'moves', true], ['zoom-whoosh', 'Zoom', 1, 'moves'],
    ['glitch', 'Glitch', 0.8, 'moves'], ['tape-stop', 'Tape stop', 1.16, 'moves'], ['record-scratch', 'Record scratch', 0.8, 'moves'], ['shutter', 'Camera', 0.17, 'moves'],
    ['boom', 'Boom', 1.6, 'hits'], ['impact-2', 'Hit', 1.36, 'hits', true], ['impact-3', 'Slam', 1.6, 'hits', true], ['braam', 'Braam', 2.4, 'hits'],
    ['punch', 'Punch', 0.6, 'hits'], ['meme-boom', 'Meme boom', 1.1, 'hits'], ['bass-drop', 'Bass drop', 2, 'hits'], ['thunder', 'Thunder', 2.32, 'hits'],
    ['clang', 'Clang', 0.29, 'hits'], ['riser', 'Riser', 1.75, 'tension'], ['riser-2', 'Strings riser', 1.72, 'tension'], ['reverse-swell', 'Reverse swell', 1.26, 'tension'],
    ['heartbeat', 'Heartbeat', 2.78, 'tension'], ['tick-tock', 'Tick tock', 2.82, 'tension'], ['tension-strings', 'Tense strings', 2.19, 'tension'], ['suspense', 'Suspense', 3.35, 'tension'],
    ['drum-roll', 'Drum roll', 2.56, 'tension'], ['dramatic-sting', 'Dun dun dun', 1.12, 'tension'], ['win-jingle', 'Win jingle', 1.6, 'result'], ['fanfare', 'Fanfare', 2.2, 'result'],
    ['level-up', 'Level up', 1.36, 'result'], ['ding', 'Ding', 1.2, 'result'], ['cha-ching', 'Cha-ching', 0.57, 'result'], ['coins', 'Coins', 1.6, 'result'],
    ['jackpot', 'Jackpot', 2.4, 'result'], ['sad-trombone', 'Sad trombone', 2.4, 'result'], ['sad-violin', 'Sad violin', 2.56, 'result'], ['fail', 'Game over', 1.36, 'result'],
    ['buzzer', 'Buzzer', 1, 'result'], ['crowd-cheer', 'Cheer', 2, 'crowd'], ['applause', 'Applause', 2.4, 'crowd'], ['crowd-ooh', 'Ooh', 1.38, 'crowd'],
    ['crowd-aww', 'Aww', 1.44, 'crowd'], ['gasp', 'Gasp', 0.71, 'crowd'], ['laugh', 'Laugh', 1.82, 'crowd'], ['crickets', 'Crickets', 2.36, 'crowd'], ['airhorn', 'Airhorn', 1.36, 'crowd'],
];

/** The phone's sound effects (apps/mobile/lib/hand/sfx.ts), served from public/audio/sfx. Variants aren't offered on their own. */
export const SOUND_EFFECTS: SoundEffect[] = FX.map(([id, name, length, group, variant]) => ({ id, name, length, group, src: `/audio/sfx/${id}.m4a`, ...(variant ? { variant } : {}) }));
export const soundEffect = (id: string | undefined) => SOUND_EFFECTS.find((s) => s.id === id);

/** Where a music or sound layer plays from: its own file, or the built-in one. */
export function audioSrc(x: { id: string; fx?: string; uri?: string }): string | null {
    if (x.uri) return x.uri;
    if (x.fx) return soundEffect(x.fx)?.src ?? null;
    return musicBed(x.id)?.src ?? null;
}

/** Seconds the bed starts before the card when it runs under the clip too. */
export const UNDER_CLIP = 4;

/**
 * Everything the card plays, in seconds from the card's start: the music bed
 * (which may start before it, under the clip) and each sound. What the editor
 * previews and the export mixes.
 */
export function cardAudio(d: EndCardDesign): { src: string; at: number; volume: number; fadeOut: number | null; until: number }[] {
    const out: { src: string; at: number; volume: number; fadeOut: number | null; until: number }[] = [];
    if (d.music) {
        const src = audioSrc(d.music);
        if (src) out.push({ src, at: d.music.underClip ? -UNDER_CLIP : 0, volume: d.music.volume, fadeOut: d.music.fadeOut ? 1 : null, until: d.duration });
    }
    for (const s of d.sounds) {
        const src = audioSrc(s);
        if (src) out.push({ src, at: s.at, volume: s.volume, fadeOut: null, until: d.duration });
    }
    return out;
}

let seq = 0;
export const cardId = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;
