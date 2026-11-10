// src/components/endcard/chat.ts
//
// Ask on the end card (Figma 276:5833): the phone's end card chat protocol
// (apps/mobile/lib/hand/end-card-chat.ts) on the web. endCardNow() tells the
// backend's /api/brand/chat what the card is now, with the music, sounds and
// kits it can pick from; applyChange() applies the change that comes back —
// the phone's applyDesign() plus the brand's layout, button, line and
// colours — and returns a row per thing it did, each with its own undo, the
// way the phone's endCardRows() lists them. A drawn background (`art`) is
// drawn by /api/hand/image (drawArt) and brought to life by /api/hand/animate
// (animateArt); each lands as a row of its own when it's done. What the web
// can't do yet comes back as `skipped`, to say so.

import type { EndCardLayout, Kit } from '@/lib/data/profile';
import { callBackend } from '@/lib/backend';
import { clock } from '@/lib/reel/hand';
import {
    ANIM_NAME, BG_FX, BG_FX_NAME, BG_MOVES, BG_MOVE_NAME, CARD_ELEMENTS, ELEMENT_NAME, MAX_LENGTH, MIN_LENGTH, MUSIC_BEDS, SOUND_EFFECTS,
    cardId, musicBed, overlayOf, soundEffect,
    type AnimIn, type AnimLoop, type AnimOut, type BgFx, type BgMove, type CardElement, type CardExtra, type EndCardDesign,
} from '@/lib/reel/end-card';
import { LAYOUTS, POSITIONS, layoutName, newPicture, pickKit, type CardLook, type CardState } from './model';

/** One change to the end card, as the server sends it: only the fields that change. */
export interface EndCardChange {
    template?: string;
    cta?: string;
    line?: string;
    primary?: string;
    secondary?: string;
    art?: string;
    noArt?: boolean;
    handle?: string;
    duration?: number;
    anims?: { element: CardElement | 'all'; in?: AnimIn; out?: AnimOut; loop?: AnimLoop; at?: number; speed?: number }[];
    music?: string;
    musicVolume?: number;
    sounds?: { fx: string; at: number }[];
    clearSounds?: boolean;
    texts?: { text: string; position: 'top' | 'middle' | 'bottom'; anim?: AnimIn; at?: number }[];
    clearTexts?: boolean;
    kit?: string;
    kitPieces?: string[];
    overlay?: number | 'default';
    bgMove?: BgMove;
    bgFx?: BgFx[];
    bgStrength?: number;
    bgAnimate?: string;
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string }

/** A thing a change did, and how to put just that back. */
export interface ChangeRow { title: string; detail: string; undo: (s: CardState) => CardState }

/** The pieces a kit offers as layers: everything but its end card art. */
export const kitPieces = (k: Kit) => Object.keys(k.pieces).filter((n) => n !== 'endcard');

/** The card as the server is told about it (the phone's endCardNow). */
export function endCardNow(s: CardState, handle: string | null, kits: Kit[]) {
    const d = s.design;
    return {
        handle, template: s.look.endCard, cta: s.look.cta, line: s.look.platforms, primary: s.look.primary, secondary: s.look.secondary, art: !!d.art,
        design: {
            duration: d.duration,
            anims: Object.fromEntries(CARD_ELEMENTS.map((k) => [k, d.anims[k]])),
            music: d.music?.name ?? null,
            sounds: d.sounds.map((x) => ({ name: x.name, at: x.at })),
            texts: d.extras.flatMap((x) => (x.text ? [x.text] : [])),
            kit: d.kitId ? kits.find((k) => k.id === d.kitId)?.name ?? null : null,
            overlay: overlayOf(s.look.endCard, d),
            bg: { move: d.bg.move, fx: d.bg.fx, strength: d.bg.strength, animated: d.bg.video?.motion ?? null },
        },
        catalog: {
            music: MUSIC_BEDS.map((m) => ({ id: m.id, name: m.name, mood: m.mood })),
            sounds: SOUND_EFFECTS.filter((fx) => !fx.variant).map((fx) => ({ id: fx.id, name: fx.name })),
            kits: kits.map((k) => ({ id: k.id, name: k.name, stickers: kitPieces(k).filter((n) => n !== 'mascot') })),
        },
    };
}

export async function sendCardChat(s: CardState, handle: string | null, kits: Kit[], turns: ChatTurn[]): Promise<{ change: EndCardChange; reply: string; suggestions: string[] }> {
    const res = await callBackend<{ change?: EndCardChange; reply?: string; suggestions?: string[] }>('brand/chat', { card: endCardNow(s, handle, kits), turns, lang: 'en' });
    return { change: res.change ?? {}, reply: res.reply ?? '', suggestions: res.suggestions ?? [] };
}

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const VERB: Record<AnimIn, string> = { none: 'just appears', fade: 'fades in', pop: 'pops in', slide: 'slides up', bounce: 'bounces in', type: 'types on' };

/** Puts back the parts of the look a row changed. */
const backLook = (before: CardState, keys: (keyof CardLook)[]) => (x: CardState): CardState => ({ ...x, look: { ...x.look, ...Object.fromEntries(keys.map((k) => [k, before.look[k]])) } });
const backDesign = <K extends keyof EndCardDesign>(before: CardState, key: K) => (x: CardState): CardState => ({ ...x, design: { ...x.design, [key]: before.design[key] } });
const dropExtra = (id: string) => (x: CardState): CardState => ({ ...x, design: { ...x.design, extras: x.design.extras.filter((e) => e.id !== id) } });
const dropSound = (id: string) => (x: CardState): CardState => ({ ...x, design: { ...x.design, sounds: x.design.sounds.filter((e) => e.id !== id) } });
/** Puts back extras the change took away, keeping whatever came since. */
const restoreExtras = (gone: CardExtra[]) => (x: CardState): CardState => ({ ...x, design: { ...x.design, extras: [...x.design.extras, ...gone.filter((g) => !x.design.extras.some((e) => e.id === g.id))] } });

/**
 * The change applied to the card as it is: the next state, a row per thing it
 * did (each undoes just that), and what the web left out. `aspects` holds the
 * kit pieces' widths ÷ heights as the browser measured them; `handle` names
 * the handle in the rows ("@felix pops in").
 */
export function applyChange(s0: CardState, ch: EndCardChange, kits: Kit[], aspects: Record<string, number>, handle: string): { next: CardState; rows: ChangeRow[]; skipped: string[] } {
    let s = s0;
    const rows: ChangeRow[] = [];
    const skipped: string[] = [];
    const design = (fn: (d: EndCardDesign) => EndCardDesign) => { s = { ...s, design: fn(s.design) }; };

    if (ch.template && LAYOUTS.some((l) => l.id === ch.template) && ch.template !== s.look.endCard) {
        const before = s;
        s = { ...s, look: { ...s.look, endCard: ch.template as EndCardLayout } };
        rows.push({ title: 'Layout', detail: layoutName(ch.template as EndCardLayout), undo: backLook(before, ['endCard']) });
    }
    if (typeof ch.cta === 'string' && ch.cta.slice(0, 60) !== s.look.cta) {
        const before = s;
        s = { ...s, look: { ...s.look, cta: ch.cta.slice(0, 60) } };
        rows.push({ title: 'Button', detail: ch.cta ? `“${ch.cta}”` : 'Off', undo: backLook(before, ['cta']) });
    }
    if (typeof ch.line === 'string' && ch.line.slice(0, 60) !== s.look.platforms) {
        const before = s;
        s = { ...s, look: { ...s.look, platforms: ch.line.slice(0, 60) } };
        rows.push({ title: 'Line under the handle', detail: ch.line || 'Off', undo: backLook(before, ['platforms']) });
    }
    const primary = ch.primary && HEX.test(ch.primary) ? ch.primary.toUpperCase() : null;
    const secondary = ch.secondary && HEX.test(ch.secondary) ? ch.secondary.toUpperCase() : null;
    if ((primary && primary !== s.look.primary) || (secondary && secondary !== s.look.secondary)) {
        const before = s;
        s = { ...s, look: { ...s.look, ...(primary ? { primary } : {}), ...(secondary ? { secondary } : {}) } };
        rows.push({ title: 'Colours', detail: [primary, secondary].filter(Boolean).join(' · '), undo: backLook(before, ['primary', 'secondary']) });
    }
    if (ch.noArt && s.design.art) {
        const before = s;
        design((d) => ({ ...d, art: null, bg: { ...d.bg, video: null } }));
        rows.push({ title: 'Background', detail: 'Drawn background off', undo: (x) => ({ ...x, design: { ...x.design, art: before.design.art, bg: { ...x.design.bg, video: x.design.bg.video ?? before.design.bg.video } } }) });
    }
    if (typeof ch.duration === 'number') {
        const v = clamp(Math.round(ch.duration * 2) / 2, MIN_LENGTH, MAX_LENGTH);
        if (v !== s.design.duration) {
            const before = s;
            design((d) => ({ ...d, duration: v }));
            rows.push({ title: 'Length', detail: `${v} s`, undo: backDesign(before, 'duration') });
        }
    }
    if (ch.overlay !== undefined) {
        const before = s;
        design((d) => ({ ...d, overlay: ch.overlay === 'default' ? null : clamp(Number(ch.overlay) || 0, 0, 1) }));
        rows.push({ title: 'Darkness', detail: ch.overlay === 'default' ? 'The layout’s own' : `${Math.round(Number(ch.overlay) * 100)}%`, undo: backDesign(before, 'overlay') });
    }
    if (ch.bgMove || ch.bgFx || typeof ch.bgStrength === 'number') {
        const before = s;
        const parts: string[] = [];
        if (ch.bgMove && BG_MOVES.includes(ch.bgMove)) { design((d) => ({ ...d, bg: { ...d.bg, move: ch.bgMove! } })); parts.push(BG_MOVE_NAME[ch.bgMove]); }
        if (ch.bgFx) {
            const fx = ch.bgFx.filter((f) => BG_FX.includes(f));
            design((d) => ({ ...d, bg: { ...d.bg, fx } }));
            parts.push(fx.map((f) => BG_FX_NAME[f]).join(', ') || 'No effects');
        }
        if (typeof ch.bgStrength === 'number') { design((d) => ({ ...d, bg: { ...d.bg, strength: clamp(ch.bgStrength!, 0.1, 1) } })); parts.push(`${Math.round(clamp(ch.bgStrength, 0.1, 1) * 100)}% strong`); }
        if (parts.length) rows.push({ title: 'Background motion', detail: parts.join(' · '), undo: backDesign(before, 'bg') });
    }
    // Bringing it to life takes a minute or two: the ask panel does that after (animateArt).
    if (ch.bgAnimate === 'none' && s.design.bg.video) {
        const before = s;
        design((d) => ({ ...d, bg: { ...d.bg, video: null } }));
        rows.push({ title: 'Background', detail: 'No longer animated', undo: backDesign(before, 'bg') });
    }
    for (const a of ch.anims ?? []) {
        const keys = a.element === 'all' ? CARD_ELEMENTS : CARD_ELEMENTS.includes(a.element) ? [a.element] : [];
        if (!keys.length) continue;
        const before = s;
        const patch = Object.fromEntries(Object.entries({ in: a.in, out: a.out, loop: a.loop, at: a.at, speed: a.speed }).filter(([, v]) => v !== undefined));
        design((d) => ({ ...d, anims: { ...d.anims, ...Object.fromEntries(keys.map((k) => [k, { ...d.anims[k], ...patch }])) } }));
        const what = a.element === 'all' ? 'Everything' : a.element === 'handle' ? `@${handle}` : ELEMENT_NAME[a.element];
        const how = [a.in ? VERB[a.in] : null, a.loop && a.loop !== 'none' ? ANIM_NAME[a.loop].toLowerCase() : null, a.out === 'fade' ? 'fades out' : null, a.at !== undefined ? `at ${a.at} s` : null].filter(Boolean).join(' · ');
        rows.push({
            title: 'Animation', detail: `${what} ${how || 'changes'}`,
            undo: (x) => ({ ...x, design: { ...x.design, anims: { ...x.design.anims, ...Object.fromEntries(keys.map((k) => [k, before.design.anims[k]])) } } }),
        });
    }
    if (ch.music) {
        const before = s;
        const bed = ch.music === 'none' ? null : musicBed(ch.music);
        if (ch.music === 'none' && s.design.music) {
            design((d) => ({ ...d, music: null }));
            rows.push({ title: 'Music', detail: 'Off', undo: backDesign(before, 'music') });
        } else if (bed) {
            design((d) => ({ ...d, music: { id: bed.id, name: bed.name, volume: d.music?.volume ?? 0.8, fadeOut: d.music?.fadeOut ?? true, onBeat: d.music?.onBeat, underClip: d.music?.underClip } }));
            rows.push({ title: 'Music', detail: `${bed.name}${s.design.music?.fadeOut ? ' · fades out' : ''}`, undo: backDesign(before, 'music') });
        }
    }
    if (typeof ch.musicVolume === 'number' && s.design.music) {
        const before = s;
        design((d) => (d.music ? { ...d, music: { ...d.music, volume: clamp(ch.musicVolume!, 0, 1) } } : d));
        rows.push({ title: 'Music volume', detail: `${Math.round(clamp(ch.musicVolume, 0, 1) * 100)}%`, undo: backDesign(before, 'music') });
    }
    if (ch.clearSounds && s.design.sounds.length) {
        const gone = s.design.sounds;
        design((d) => ({ ...d, sounds: [] }));
        rows.push({ title: 'Sounds', detail: 'All taken off', undo: (x) => ({ ...x, design: { ...x.design, sounds: [...gone, ...x.design.sounds] } }) });
    }
    for (const sd of ch.sounds ?? []) {
        const fx = soundEffect(sd.fx);
        if (!fx) continue;
        const id = cardId();
        const at = Math.round(clamp(sd.at, 0, s.design.duration - 0.1) * 100) / 100;
        design((d) => ({ ...d, sounds: [...d.sounds, { id, fx: fx.id, name: fx.name, at, volume: 1 }] }));
        rows.push({ title: 'Sound', detail: `${fx.name} at ${clock(at)}`, undo: dropSound(id) });
    }
    if (ch.kit) {
        const kit = ch.kit === 'none' ? null : kits.find((k) => k.id === ch.kit);
        if (ch.kit === 'none' || kit) {
            const before = s;
            const gone = s.design.extras.filter((x) => x.kitPiece && x.kitPiece.kitId !== (kit?.id ?? null));
            design(pickKit(kit?.id ?? null));
            rows.push({ title: 'Style kit', detail: kit ? kit.name : 'None', undo: (x) => restoreExtras(gone)(backDesign(before, 'kitId')(x)) });
        }
    }
    const kit = s.design.kitId ? kits.find((k) => k.id === s.design.kitId) : undefined;
    for (const name of ch.kitPieces ?? []) {
        const url = kit?.pieces[name];
        if (!kit || !url || name === 'endcard') continue;
        const n = s.design.extras.filter((x) => x.kitPiece).length;
        const x = newPicture(url, aspects[url] ?? 1, name === 'mascot' ? 'Mascot' : name, 0.4 + n * 0.15, { kitId: kit.id, piece: name }, n);
        design((d) => ({ ...d, extras: [...d.extras, x] }));
        rows.push({ title: name === 'mascot' ? 'Mascot' : 'Sticker', detail: name === 'mascot' ? `${kit.name}’s mascot` : name, undo: dropExtra(x.id) });
    }
    if (ch.clearTexts && s.design.extras.some((x) => x.kind === 'text')) {
        const gone = s.design.extras.filter((x) => x.kind === 'text');
        design((d) => ({ ...d, extras: d.extras.filter((x) => x.kind !== 'text') }));
        rows.push({ title: 'Texts', detail: 'All taken off', undo: restoreExtras(gone) });
    }
    for (const tx of ch.texts ?? []) {
        if (!tx.text?.trim()) continue;
        const x: CardExtra = {
            id: cardId(), kind: 'text', text: tx.text.trim().slice(0, 80), x: 0.5, y: POSITIONS[tx.position] ?? POSITIONS.top, scale: 1, color: '#FFFFFF',
            anim: { in: tx.anim ?? 'pop', out: 'none', loop: 'none', at: tx.at ?? 0.3, speed: 0.4 },
        };
        design((d) => ({ ...d, extras: [...d.extras, x] }));
        rows.push({ title: 'Text', detail: `“${x.text}”`, undo: dropExtra(x.id) });
    }
    if (ch.handle) skipped.push('Your handle comes from Brand kit, so I left it as it is.');
    return { next: s, rows, skipped };
}

/** Our own public storage: the only place a background may come from (lib/reel/end-card-check.ts). */
export function isOurs(url: string): boolean {
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
    return !!base && url.startsWith(`${base}/storage/v1/object/public/`);
}

/**
 * Draws the background a change asks for, as the phone's drawEndCardArt does:
 * /api/hand/image with look 'background' (9:16, about fifteen seconds, one of
 * the month's drawings). The backend stores it in chip-photos and answers with
 * its public URL; anything else isn't used.
 */
export async function drawArt(description: string): Promise<string> {
    const res = await callBackend<{ url?: string }>('hand/image', { description: description.slice(0, 300), look: 'background' });
    if (!res.url) throw new Error('Drawing the background failed. Try once more.');
    if (!isOurs(res.url)) throw new Error('That background came back from somewhere we can’t use, so it isn’t on the card.');
    return res.url;
}

/** The still behind the card: its drawn art, else its style kit's end card art. */
export function artSource(s: CardState, kits: Kit[]): string | null {
    if (s.design.art) return s.design.art;
    return s.design.kitId ? kits.find((k) => k.id === s.design.kitId)?.pieces.endcard ?? null : null;
}

/** The art as a JPEG 720 wide, the size the phone sends (the clip comes back at it), base64. */
async function artJpeg(src: string): Promise<string> {
    const img = new Image();
    // Our storage answers with CORS headers; without this the canvas can't be read back.
    img.crossOrigin = 'anonymous';
    img.src = src;
    await img.decode().catch(() => { throw new Error('The background couldn’t be loaded. Try once more.'); });
    const w = Math.min(720, img.naturalWidth), h = Math.round((img.naturalHeight * w) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
}

/**
 * Brings the background to life, as the phone's animateEndCardArt does: the
 * art and how it should move go to /api/hand/animate, an image-to-video model
 * (one to two minutes, one of the month's drawings). The backend stores the
 * five-second loop in chip-photos and answers with its public URL.
 */
export async function animateArt(src: string, motion: string): Promise<string> {
    const res = await callBackend<{ url?: string }>('hand/animate', { image: await artJpeg(src), motion: motion.slice(0, 300) });
    if (!res.url) throw new Error('Bringing the background to life failed. Try once more.');
    if (!isOurs(res.url)) throw new Error('That clip came back from somewhere we can’t use, so it isn’t on the card.');
    return res.url;
}

/** "two", "three" … for "Undo all four". */
export function countWord(n: number): string {
    return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
}
