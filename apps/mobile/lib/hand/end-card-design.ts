// lib/hand/end-card-design.ts
//
// The end card as a short reel of its own, edited in the end card editor
// (app/end-card.tsx) and saved with the creator profile (lib/hand/creator):
// how long it runs, how each of the card's elements comes in and goes (the
// avatar, the @handle, the button, the line under the handle), extra texts and
// images on top, a music bed and sound effects. The layout, colours, call to
// action and drawn background stay on the profile itself; this is what moves
// and what's heard. With a style kit (lib/hand/kits) the card is drawn on the
// kit's own end card art, in its colours, and its mascot and stickers can go on
// it as layers.
//
// Times are seconds from the start of the end card. animState says how an
// element looks at a moment; components/hand/end-card draws with it, the editor
// previews with it and the export captures frames of it (endCardFrames).

export type CardElement = 'avatar' | 'handle' | 'cta' | 'line';
export const CARD_ELEMENTS: CardElement[] = ['avatar', 'handle', 'cta', 'line'];

export type AnimIn = 'none' | 'fade' | 'pop' | 'slide' | 'bounce' | 'type';
export type AnimOut = 'none' | 'fade';
export type AnimLoop = 'none' | 'pulse';
export const ANIM_INS: AnimIn[] = ['none', 'fade', 'pop', 'slide', 'bounce', 'type'];

export interface Anim {
    in: AnimIn;
    out: AnimOut;
    loop: AnimLoop;
    /** When it starts coming in, and how long that takes. */
    at: number;
    speed: number;
}

/** A text or image on top of the card, placed on the 360×640 canvas. */
export interface CardExtra {
    id: string;
    kind: 'text' | 'image';
    text?: string;
    /** image: a style kit's piece instead of a file — its mascot, or a sticker by name. */
    kitPiece?: { kitId: string; piece: 'mascot' } | { kitId: string; sticker: string };
    /** image: a file on the phone, its width ÷ height, and what it shows (for the chat). */
    uri?: string;
    aspect?: number;
    label?: string;
    /** Centre as fractions of the canvas, and a scale. */
    x: number;
    y: number;
    scale: number;
    color?: string;
    anim: Anim;
}

/** A built-in bed (lib/hand/end-card-music) or a file of the creator's own. */
export interface CardMusic { id: string; name: string; uri?: string; volume: number; fadeOut: boolean }
/** A sound effect (lib/hand/sfx) or a file, from `at` seconds. */
export interface CardSound { id: string; fx?: string; uri?: string; name: string; at: number; volume: number }

/** One of the card's own elements moved or resized in the editor: canvas pixels off where the layout puts it, and a size. */
export interface CardPlace { dx: number; dy: number; scale: number }

export interface EndCardDesign {
    duration: number;
    /** The style kit the card is drawn in: its end card art and colours; null draws the layout on its own. */
    kitId: string | null;
    anims: Record<CardElement, Anim>;
    extras: CardExtra[];
    music: CardMusic | null;
    sounds: CardSound[];
    /** How dark the layer over the art behind the card is, 0–1; null keeps the layout's own (components/hand/end-card OVERLAY). */
    overlay: number | null;
    /** The card's own elements as the creator moved and sized them; absent sit where the layout puts them. */
    places: Partial<Record<CardElement, CardPlace>>;
    /** The card's own elements the creator deleted; they keep their room, so the rest stay put. */
    hidden: CardElement[];
}

export const MIN_LENGTH = 2;
export const MAX_LENGTH = 6;

const fade = (at = 0): Anim => ({ in: 'fade', out: 'none', loop: 'none', at, speed: 0.35 });

/** What every end card did before the editor: the whole card fading in over 0.35 s, for 3 s, silent. */
export function defaultDesign(): EndCardDesign {
    return { duration: 3, kitId: null, anims: { avatar: fade(), handle: fade(), cta: fade(), line: fade() }, extras: [], music: null, sounds: [], overlay: null, places: {}, hidden: [] };
}

/** A saved design with anything an older version left out filled in. */
export function normalizeDesign(d: Partial<EndCardDesign> | null | undefined): EndCardDesign {
    const base = defaultDesign();
    if (!d) return base;
    return {
        duration: clamp(d.duration ?? base.duration, MIN_LENGTH, MAX_LENGTH),
        kitId: d.kitId ?? null,
        anims: { ...base.anims, ...(d.anims ?? {}) },
        extras: d.extras ?? [],
        music: d.music ?? null,
        sounds: d.sounds ?? [],
        overlay: typeof d.overlay === 'number' ? clamp(d.overlay, 0, 1) : null,
        places: d.places ?? {},
        hidden: d.hidden ?? [],
    };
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

/** How an element looks at `t`: fully there when `t` is undefined (a still preview). `chars` is how much of a text a typewriter shows. */
export interface AnimState { opacity: number; translateY: number; scale: number; chars: number | null }

const SHOWN: AnimState = { opacity: 1, translateY: 0, scale: 1, chars: null };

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
    if (a.loop === 'pulse' && t > a.at + a.speed) s.scale *= 1 + 0.045 * Math.sin(((t - a.at - a.speed) / 1.1) * Math.PI * 2);
    if (a.out === 'fade') s.opacity *= clamp((duration - t) / Math.max(0.05, a.speed), 0, 1);
    return s;
}

/** When anything moves: the stretches an export has to capture frame by frame. */
function moving(d: EndCardDesign): [number, number][] {
    const all = [...CARD_ELEMENTS.map((k) => d.anims[k]), ...d.extras.map((x) => x.anim)];
    return all.flatMap((a) => [
        ...(a.in !== 'none' ? [[a.at, a.at + a.speed] as [number, number]] : []),
        ...(a.out === 'fade' ? [[d.duration - a.speed, d.duration] as [number, number]] : []),
        ...(a.loop === 'pulse' ? [[a.at + a.speed, d.duration] as [number, number]] : []),
    ]);
}

/** Frames per second the export captures moving stretches at. */
export const CAPTURE_FPS = 15;

/**
 * The moments the export captures the card at, each shown until the next: every
 * 1/CAPTURE_FPS s while something moves, once for each stretch where nothing does.
 */
export function endCardFrames(d: EndCardDesign): { t: number; from: number; to: number }[] {
    const ts = new Set<number>([0]);
    for (const [a, b] of moving(d)) {
        const lo = clamp(a, 0, d.duration), hi = clamp(b, 0, d.duration);
        for (let x = lo; x < hi; x += 1 / CAPTURE_FPS) ts.add(Math.round(x * 1000) / 1000);
        ts.add(Math.round(hi * 1000) / 1000);
    }
    const sorted = [...ts].filter((x) => x < d.duration - 0.01).sort((a, b) => a - b);
    return sorted.map((t, i) => ({ t, from: t, to: sorted[i + 1] ?? d.duration }));
}
